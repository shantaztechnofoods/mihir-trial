#!/usr/bin/env node
// 300-user load test against a LOCAL Supabase-like Postgres (tests/load/setup-db.sh).
//
//   tests/load/setup-db.sh                       # once: empty DB + all migrations + synthetic seed
//   node tests/load/run.mjs                      # 300 users, 60 s, PostgREST-sized pool of 15
//   node tests/load/run.mjs --users 50 --duration 20 --pool 10 --json out.json
//
// What one "request" is: exactly what PostgREST does for a supabase-js
// `.from(t).select("*").order(…).range(…)` — one pooled connection, one
// transaction: SET LOCAL ROLE authenticated + the caller's JWT claims, the
// SELECT wrapped in json_agg, COMMIT. So every row goes through the same RLS
// policies a real tablet hits. Queries mirror src/stores/*.js (same tables,
// filters, ORDER BY, 1000-row pages like src/utils/fetchAll.js).
//
// Phases:
//   1. boot   — every user logs in (ramped over --ramp s) and loads every list
//               the app shell loads at mount (profile, roles, org settings,
//               items, BOMs, machines, hand-overs, pending jobs, …).
//   2. storms — every --event-interval s a write happens somewhere in the
//               factory; realtime tells ALL users and each one refetches the
//               affected tables after the client-side coalescer
//               (src/realtime/useRealtimeTables.js: 300 ms debounce, ≤1.5 s).
//               This refetch storm is the real 300-user hot path.
//   3. EXPLAIN — the heaviest statement of each list, as a scoped dept_staff
//               user and as an admin; flags seq scans, per-row RLS functions,
//               sorts without an index.
//
// 2026-12-17 (owner 16:45 / 18:22, scale to 200 users, phase 1) — the CLIENT side is now
// modelled with the app's own code, so a client change shows in the numbers:
//   --client legacy   the client before phase 1: one coalescer per TABLE (300 ms / ≤ 1.5 s),
//                     catch-up 400 ms after every wake (every callback, duplicates included,
//                     the 768 KB settings row every time), account re-check on focus every
//                     ≥ 30 s with ALL roles + ALL users each time.
//   --client phase1   (default) src/realtime/coalesce.js per REFETCH with 1–2 s jittered window,
//                     src/realtime/scale.js catch-up scheduler (0–5 s jitter, ≥ 60 s apart),
//                     settings updated_at probe (super admin) / direct read (others, RLS),
//                     src/auth/sessionDecisions.js focus throttle (5 min) + roles/users (5 min).
//   A write event is a BURST of row events (a BOM issue writes dozens of rows), coalesced per
//   user exactly as the browser does; wakes: every --wake-interval s, --wake-share of the users
//   bring the tab back to the front (phone unlocked / app switched).
//   Reported: requestsPerLogin, requestsPerWriteEvent (all users), requestsPerWake (per user).
//
// Needs the `pg` driver (not an app dependency):  npm i --no-save pg
//   or PG_MODULE_DIR=/path/containing/node_modules/pg
// Exit code: 0 = pass criteria met, 1 = failed, 2 = setup problem.

import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { makeCoalescer } from "../../src/realtime/coalesce.js";
import { makeCatchUpScheduler } from "../../src/realtime/scale.js";
import { accountCheckDue, rolesUsersReloadDue } from "../../src/auth/sessionDecisions.js";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");

// ── options ────────────────────────────────────────────────────────────────
const argv = process.argv.slice(2);
const opt = (name, def) => {
  const i = argv.indexOf(`--${name}`);
  if (i >= 0 && argv[i + 1] !== undefined) return argv[i + 1];
  return process.env[`LOAD_${name.toUpperCase().replace(/-/g, "_")}`] ?? def;
};
const USERS = Number(opt("users", 300));
const DURATION_S = Number(opt("duration", 60));          // storm phase length
const RAMP_S = Number(opt("ramp", 20));                  // boot spread (people do not all log in in the same second)
const POOL = Number(opt("pool", 15));                    // PostgREST db-pool on a small Supabase compute
const EVENT_INTERVAL_S = Number(opt("event-interval", 10));
// PostgREST's db-pool-acquisition-timeout (default 10 s): a request that cannot
// get a connection in time fails with HTTP 504 — counted as an error here.
const ACQUIRE_MS = Number(opt("acquire-timeout-ms", 10000));
const DB_URL = opt("db", "postgres://authenticator:authenticator@127.0.0.1:5432/erp_load");
const JSON_OUT = opt("json", "");
// Pass criteria (override with --p95-ms etc.)
const P95_MS = Number(opt("p95-ms", 1500));             // per request (= one HTTP call from a tablet)
const MAX_ERR_RATE = Number(opt("max-error-rate", 0.001));
const BOOT_P95_MS = Number(opt("boot-p95-ms", 15000));   // whole first load, per user
const STORM_P95_MS = Number(opt("storm-p95-ms", 5000));  // event → every list refreshed, per user
const CLIENT = String(opt("client", "phase1"));          // legacy | phase1 (see header)
if (!["legacy", "phase1"].includes(CLIENT)) { console.error("--client must be legacy or phase1"); process.exit(2); }
const WAKE_INTERVAL_S = Number(opt("wake-interval", 10));
const WAKE_SHARE = Number(opt("wake-share", 0.25));

function loadPg() {
  const tries = [process.env.PG_MODULE_DIR, ROOT, process.cwd()].filter(Boolean);
  for (const base of tries) {
    try { return createRequire(resolve(base, "package.json"))("pg"); } catch {}
    try { return createRequire(resolve(base, "node_modules", "x.js"))("pg"); } catch {}
  }
  console.error("tests/load/run.mjs needs the `pg` driver: run `npm i --no-save pg` (or set PG_MODULE_DIR).");
  process.exit(2);
}
const pg = loadPg();

// ── the app's read paths (mirrors src/stores/*.js) ─────────────────────────
// name → { from, where?, order, paged }  (paged = fetchAllRows: 1000-row pages until a short page)
const Q = {
  profile:        { sql: (u) => `SELECT * FROM public.users WHERE id = '${u}'`, single: true },        // authStore fetch own profile
  roles:          { from: "roles", order: "key" },
  org_settings:   { sql: () => `SELECT public.get_org_settings() AS v`, single: true },                 // rpc("get_org_settings")
  items:          { from: "items", where: "is_active = true", order: "code, id", paged: true },
  boms:           { from: "bom_definitions", order: "key", paged: true },
  machines:       { from: "machine_log", order: "created_at DESC, id DESC", paged: true },
  pending:        { from: "pending_log", order: "created_at DESC, id DESC", paged: true },
  handovers:      { from: "handover_events", order: "created_at DESC, id DESC", paged: true },
  pending_items:  { from: "pending_handover_items", order: "raised_at DESC, id DESC", paged: true },
  receipts:       { from: "pending_item_receipts", order: "received_at, id", paged: true },
  ck_templates:   { from: "checklist_templates", order: "department, name, id", paged: true },
  ck_responses:   { from: "checklist_responses", order: "submitted_at DESC, id DESC", paged: true },
  ratings:        { from: "department_ratings", order: "created_at DESC, id DESC", paged: true },
  attachments:    { from: "machine_attachments", order: "uploaded_at DESC, id DESC", paged: true },
  pos:            { from: "purchase_orders", order: "created_at DESC, id DESC", paged: true },
  inward:         { from: "inward_log", order: "created_at DESC, id DESC", paged: true },
  outward:        { from: "outward_log", order: "id", paged: true },
  vendors:        { from: "vendors", order: "name, id", paged: true },
  followups:      { from: "follow_ups", order: "next_follow_up, id", paged: true },
  // 2026-12-17 — read on a wake / focus only (not at boot):
  settings_stamp: { sql: () => `SELECT updated_at FROM public.settings WHERE key = 'org'`, single: true, wakeOnly: true },  // phase 1 probe
  users_all:      { from: "users", order: "created_at", wakeOnly: true },                                                  // fetchAllUsers
};
const BOOT = Object.keys(Q).filter((k) => !Q[k].wakeOnly).concat(["users_all"]);   // login loads profile + roles + users
// realtime event → lists every open screen refetches (REALTIME_TABLE_CALLBACKS)
// table → the App callback it runs (src/app/App.jsx useRealtimeTables call) → the lists that callback reads.
const CALLBACK_OF = {
  items: "rtItems", stock_movements: "rtItems", outward_log: "rtOutward", pending_log: "rtPending", machine_log: "rtMach",
  handover_events: "rtHandoversAndJobs", pending_handover_items: "rtPendingItems", pending_item_receipts: "rtPendingItems",
  checklist_responses: "rtResponses", purchase_orders: "rtPos", inward_log: "rtInward", follow_ups: "rtFollowUps",
};
const LISTS_OF = {
  rtItems: ["items"], rtOutward: ["outward"], rtPending: ["pending"], rtMach: ["machines"],
  rtHandoversAndJobs: ["handovers", "pending_items", "receipts"], rtPendingItems: ["pending_items", "receipts"],
  rtResponses: ["ck_responses"], rtPos: ["pos"], rtInward: ["inward"], rtFollowUps: ["followups"],
  rtBoms: ["boms"], rtTemplates: ["ck_templates"], rtRatings: ["ratings"], rtAttachments: ["attachments"], rtVendors: ["vendors"],
};
// Each write = a burst of row events: [table, rows] spread over `ms`.
const STORMS = [
  { name: "machine stage / hand-over", weight: 70, ms: 1500, rows: [["machine_log", 2], ["handover_events", 2], ["pending_handover_items", 3], ["checklist_responses", 4]] },
  { name: "BOM issue (stock out)",     weight: 15, ms: 2500, rows: [["items", 12], ["stock_movements", 12], ["outward_log", 12], ["pending_log", 2], ["machine_log", 1]] },
  { name: "PO / inward",               weight: 15, ms: 1500, rows: [["purchase_orders", 1], ["inward_log", 5], ["items", 5], ["stock_movements", 5], ["follow_ups", 1]] },
];
// The catch-up runs every callback passed to useRealtimeTables (17 entries; legacy ran duplicates).
const CATCHUP_ENTRIES = ["rtItems", "rtItems", "rtPos", "rtInward", "rtOutward", "rtMach", "rtPending", "rtHandoversAndJobs", "rtPendingItems",
  "rtResponses", "rtRatings", "rtAttachments", "rtBoms", "rtTemplates", "rtSettings", "rtVendors", "rtFollowUps"];

// Plan one user's refetches for one burst with the app's own coalescer (fake clock): [{ at, cb }].
function planBurst(storm) {
  let clock = 0; const timers = []; const out = [];
  const setT = (fn, ms) => { const t = { fn, at: clock + ms, live: true }; timers.push(t); return t; };
  const clearT = (t) => { if (t) t.live = false; };
  const now = () => clock;
  const runs = new Map();
  const runFor = (table) => {
    const cb = CALLBACK_OF[table];
    const key = CLIENT === "legacy" ? table : cb;            // legacy: one coalescer per table
    if (!runs.has(key)) runs.set(key, makeCoalescer(() => out.push({ at: clock, cb }), CLIENT === "legacy"
      ? { wait: 300, maxWait: 1500, setT, clearT, now }
      : { wait: 1000, maxWait: 1500, jitter: 500, setT, clearT, now }));
    return runs.get(key);
  };
  const events = [];
  for (const [table, n] of storm.rows) for (let i = 0; i < n; i++) events.push({ at: Math.round(Math.random() * storm.ms), table });
  events.sort((a, b) => a.at - b.at);
  const step = (until) => {
    for (;;) {
      const due = timers.filter((t) => t.live && t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      due.live = false; clock = due.at; due.fn();
    }
    clock = until;
  };
  for (const e of events) { step(e.at); runFor(e.table)(e); }
  step(storm.ms + 10000);
  return out;
}

const PAGE = 1000;
const pageSql = (q, offset) =>
  `SELECT coalesce(json_agg(_t), '[]')::text AS body FROM (SELECT * FROM public.${q.from}` +
  (q.where ? ` WHERE ${q.where}` : "") + ` ORDER BY ${q.order} LIMIT ${PAGE} OFFSET ${offset}) _t`;
const wrap = (uid, sql) =>
  `BEGIN; SET LOCAL ROLE authenticated; ` +
  `SELECT set_config('request.jwt.claim.sub', '${uid}', true), set_config('request.jwt.claim.role', 'authenticated', true); ` +
  `${sql}; COMMIT;`;

// ── metrics ────────────────────────────────────────────────────────────────
const lat = {};          // list name → [ms per request]
const errors = [];
const attempts = {};    // list name → requests sent (ok + failed)
let inUse = 0, peakInUse = 0, waiting = 0, peakWaiting = 0, requests = 0;
const bootMs = [], stormMs = [];
const rec = (k, ms) => (lat[k] ??= []).push(ms);
const bucketReq = { boot: 0, storm: 0, wake: 0 };
let currentBucket = "boot";
const pct = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)]; };

const pool = new pg.Pool({ connectionString: DB_URL, max: POOL, connectionTimeoutMillis: ACQUIRE_MS, idleTimeoutMillis: 0 });
pool.on("error", (e) => errors.push({ list: "pool", msg: e.message }));

async function request(uid, list, sql, bucket = currentBucket) {
  attempts[list] = (attempts[list] || 0) + 1;
  bucketReq[bucket] = (bucketReq[bucket] || 0) + 1;
  const t0 = performance.now();
  waiting++; peakWaiting = Math.max(peakWaiting, waiting);
  let client;
  try {
    client = await pool.connect();
  } catch (e) {
    waiting--; errors.push({ list, msg: `pool: ${e.message}` }); return null;
  }
  waiting--; inUse++; peakInUse = Math.max(peakInUse, inUse);
  try {
    const res = await client.query(wrap(uid, sql));
    requests++;
    const out = Array.isArray(res) ? res[res.length - 2] : res;   // [BEGIN, SET, set_config, SELECT, COMMIT]
    rec(list, performance.now() - t0);
    return out;
  } catch (e) {
    errors.push({ list, msg: e.message });
    try { await client.query("ROLLBACK"); } catch {}
    return null;
  } finally {
    inUse--; client.release();
  }
}

async function fetchList(uid, name, bucket = currentBucket) {
  const q = Q[name];
  if (!q.paged) return request(uid, name, q.sql ? q.sql(uid) : pageSql(q, 0).replace(/ LIMIT \d+ OFFSET \d+/, ""), bucket);
  for (let page = 0; page < 200; page++) {
    const res = await request(uid, name, pageSql(q, page * PAGE), bucket);
    if (!res) return;
    const n = JSON.parse(res.rows[0].body).length;
    if (n < PAGE) return;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const uidFor = (n) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, "0")}`;

async function main() {
  // sanity: DB reachable + seeded
  let users;
  try {
    const r = await pool.query(wrap(uidFor(1), "SELECT count(*)::int AS n FROM public.users WHERE status = 'active'"));
    users = r[r.length - 2].rows[0].n;
  } catch (e) {
    console.error(`cannot reach ${DB_URL.replace(/:[^:@/]+@/, ":***@")}: ${e.message}\nRun tests/load/setup-db.sh first.`);
    process.exit(2);
  }
  if (users < USERS) { console.error(`DB has ${users} users, need ${USERS} — run tests/load/setup-db.sh`); process.exit(2); }

  // connection sampler (what Postgres itself sees)
  const sampler = new pg.Client({ connectionString: DB_URL }); await sampler.connect();
  let peakBackends = 0, peakActive = 0, sampling = true;
  (async () => {
    while (sampling) {
      try {
        const r = await sampler.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE state = 'active')::int AS a FROM pg_stat_activity WHERE datname = current_database() AND backend_type = 'client backend'`);
        peakBackends = Math.max(peakBackends, r.rows[0].n - 1);
        peakActive = Math.max(peakActive, r.rows[0].a - 1);
      } catch {}
      await sleep(250);
    }
  })();

  console.log(`load: ${USERS} users · pool ${POOL} · ramp ${RAMP_S}s · storms every ${EVENT_INTERVAL_S}s for ${DURATION_S}s`);
  const t0 = performance.now();

  // phase 1 — boot (user n = 1..USERS; the seed maps n → role)
  const boots = [];
  for (let n = 1; n <= USERS; n++) {
    boots.push((async () => {
      await sleep(Math.random() * RAMP_S * 1000);
      const uid = uidFor(n);
      const b0 = performance.now();
      await fetchList(uid, "profile");                        // auth first, then the shell loads in parallel
      await Promise.all(BOOT.filter((k) => k !== "profile").map((k) => fetchList(uid, k)));
      bootMs.push(performance.now() - b0);
    })());
  }
  await Promise.all(boots);
  const bootWall = performance.now() - t0;
  const bootAttempts = Object.values(attempts).reduce((a, b) => a + b, 0);
  // requests one user needs to refresh each list (pages incl. the final short page)
  const perUserPages = Object.fromEntries(Object.entries(attempts).map(([k, n]) => [k, +(n / USERS).toFixed(1)]));
  console.log(`boot done in ${(bootWall / 1000).toFixed(1)}s`);

  // phase 2 — realtime refetch storms + wakes (both modelled with the app's own client code)
  currentBucket = "storm";
  const stormRuns = [];
  const stormCount = { };
  const end = performance.now() + DURATION_S * 1000;
  let seq = 0, writeEvents = 0, wakes = 0;
  const userIds = Array.from({ length: USERS }, (_, i) => i + 1);
  // per-user client state for wakes
  const bootAt = performance.now();
  const st = userIds.map((n) => ({
    lastCheck: CLIENT === "legacy" ? 0 : bootAt, lastRoles: bootAt, settingsStamp: null, stampHidden: false,
    sched: null,
  }));
  const runCatchUp = async (n) => {
    const uid = uidFor(n); const s0 = st[n - 1];
    const entries = CLIENT === "legacy" ? CATCHUP_ENTRIES : [...new Set(CATCHUP_ENTRIES)];
    const jobs = [];
    for (const cb of entries) {
      if (cb === "rtSettings") {
        if (CLIENT === "legacy" || s0.stampHidden) { jobs.push(fetchList(uid, "org_settings", "wake")); continue; }
        jobs.push((async () => {
          const r = await fetchList(uid, "settings_stamp", "wake");
          const row = r && r.rows && r.rows[0];
          if (!row) { s0.stampHidden = true; return fetchList(uid, "org_settings", "wake"); }   // RLS: not readable
          const stamp = String(row.updated_at);
          if (stamp === s0.settingsStamp) return null;                                         // unchanged → skip 768 KB
          s0.settingsStamp = stamp; return fetchList(uid, "org_settings", "wake");
        })());
        continue;
      }
      for (const k of LISTS_OF[cb] || []) jobs.push(fetchList(uid, k, "wake"));
    }
    await Promise.all(jobs);
  };
  const wake = async (n) => {
    wakes++;
    const uid = uidFor(n); const s0 = st[n - 1]; const now = performance.now();
    // account re-check on focus
    if (CLIENT === "legacy" ? now - s0.lastCheck >= 30000 : accountCheckDue({ now, lastCheck: s0.lastCheck, trigger: "focus" })) {
      s0.lastCheck = now;
      await fetchList(uid, "profile", "wake");
      if (CLIENT === "legacy" || rolesUsersReloadDue({ now: performance.now(), lastReload: s0.lastRoles })) {
        s0.lastRoles = performance.now();
        await Promise.all([fetchList(uid, "roles", "wake"), fetchList(uid, "users_all", "wake")]);
      }
    }
    // catch-up refetch
    if (CLIENT === "legacy") { await sleep(400); await runCatchUp(n); return; }
    if (!s0.sched) s0.sched = makeCatchUpScheduler(() => { stormRuns.push(runCatchUp(n)); }, { lastRunAt: bootAt });
    s0.sched.request("visible");
  };
  let nextWake = performance.now() + WAKE_INTERVAL_S * 1000 / 2;
  while (performance.now() < end) {
    const r = Math.random() * 100;
    let acc = 0; const storm = STORMS.find((s) => (acc += s.weight) >= r) || STORMS[0];
    stormCount[storm.name] = (stormCount[storm.name] || 0) + 1;
    seq++; writeEvents++;
    for (const n of userIds) {
      const plan = planBurst(storm);
      stormRuns.push((async () => {
        const s0 = performance.now();
        await Promise.all(plan.map(async ({ at, cb }) => {
          await sleep(at + Math.random() * 200);              // + network spread
          await Promise.all((LISTS_OF[cb] || []).map((k) => fetchList(uidFor(n), k, "storm")));
        }));
        stormMs.push(performance.now() - s0);
      })());
    }
    const tickEnd = performance.now() + EVENT_INTERVAL_S * 1000;
    while (performance.now() < tickEnd) {
      if (performance.now() >= nextWake) {
        nextWake += WAKE_INTERVAL_S * 1000;
        for (const n of userIds) if (Math.random() < WAKE_SHARE) stormRuns.push(wake(n));
      }
      await sleep(Math.min(250, Math.max(0, tickEnd - performance.now())));
    }
  }
  await Promise.all(stormRuns);
  // A catch-up still planned for after the window (60 s gap) is dropped, like a legacy wake
  // that would happen after the window: only work inside the window is counted.
  let catchUpsDeferredPastWindow = 0;
  for (const s0 of st) if (s0.sched && s0.sched.pending()) { catchUpsDeferredPastWindow++; s0.sched.cancel(); }
  const wall = performance.now() - t0;
  sampling = false;

  // phase 3 — EXPLAIN the heaviest lists
  const explain = [];
  const who = { "dept_staff (scoped)": uidFor(200), "admin (unscoped)": uidFor(2) };
  const ex = await pool.connect();
  try {
    for (const name of ["machines", "handovers", "pending_items", "receipts", "ck_responses", "ratings", "attachments", "items", "pos"]) {
      for (const [label, uid] of Object.entries(who)) {
        const res = await ex.query(wrap(uid, `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${pageSql(Q[name], 0)}`));
        const plan = res[res.length - 2].rows[0]["QUERY PLAN"][0];
        const flags = [];
        const walk = (node) => {
          const t = node["Node Type"];
          const rel = node["Relation Name"];
          const ms = node["Actual Total Time"] || 0;
          // A Filter that calls a function, on a node that costs real time, is RLS
          // evaluated once per row (not hoisted into an InitPlan).
          const filt = node["Filter"] || "";
          if (rel && ms > 100 && /\b\w+\(/.test(filt.replace(/current_setting\(|NULLIF\(/g, "")))
            flags.push(`per-row RLS function on ${rel} (${ms.toFixed(0)} ms): ${filt.slice(0, 140)}`);
          if (t === "Seq Scan" && rel && (node["Actual Rows"] || 0) + (node["Rows Removed by Filter"] || 0) > 20000)
            flags.push(`seq scan ${rel} (${(node["Actual Rows"] || 0) + (node["Rows Removed by Filter"] || 0)} rows) — index candidate`);
          if (t === "Sort" && (node["Sort Space Type"] === "Disk")) flags.push(`sort spills to disk: ${node["Sort Key"]?.join(", ")}`);
          for (const c of node.Plans || []) walk(c);
        };
        walk(plan.Plan);
        explain.push({ list: name, table: Q[name].from, as: label, ms: +plan["Execution Time"].toFixed(1), buffers: plan.Plan["Shared Hit Blocks"] + (plan.Plan["Shared Read Blocks"] || 0), flags });
      }
    }
  } finally { ex.release(); }
  await sampler.end();
  await pool.end();

  // ── report ───────────────────────────────────────────────────────────────
  const all = Object.values(lat).flat();
  const rows = Object.entries(lat).map(([k, a]) => ({ list: k, n: a.length, p50: pct(a, 50), p95: pct(a, 95), p99: pct(a, 99), max: Math.max(...a) }))
    .sort((a, b) => b.p95 - a.p95);
  const f = (x) => x.toFixed(0).padStart(7);
  console.log("\nper request (pool wait + query), ms");
  console.log("list".padEnd(15) + "      n" + "    p50" + "    p95" + "    p99" + "    max");
  for (const r of rows) console.log(r.list.padEnd(15) + String(r.n).padStart(7) + f(r.p50) + f(r.p95) + f(r.p99) + f(r.max));
  const errRate = errors.length / Math.max(1, requests + errors.length);
  const summary = {
    users: USERS, pool: POOL, durationS: +(wall / 1000).toFixed(1), bootWallS: +(bootWall / 1000).toFixed(1),
    requests, errors: errors.length, errorRate: +errRate.toFixed(5), rps: +(requests / (wall / 1000)).toFixed(1),
    requestP50: +pct(all, 50).toFixed(0), requestP95: +pct(all, 95).toFixed(0), requestP99: +pct(all, 99).toFixed(0),
    bootP95: +pct(bootMs, 95).toFixed(0), stormP95: +pct(stormMs, 95).toFixed(0), storms: stormCount,
    requestsPerBoot: +(bootAttempts / USERS).toFixed(1),
    client: CLIENT,
    requestsPerLogin: +(bucketReq.boot / USERS).toFixed(1),
    writeEvents, requestsPerWriteEvent: +(bucketReq.storm / Math.max(1, writeEvents)).toFixed(1),
    requestsPerWriteEventPerUser: +(bucketReq.storm / Math.max(1, writeEvents) / USERS).toFixed(2),
    wakes, requestsPerWake: +(bucketReq.wake / Math.max(1, wakes)).toFixed(2), catchUpsDeferredPastWindow,
    requestsByPhase: { ...bucketReq },
    requestsPerStormPerUser: Object.fromEntries(STORMS.map((s) => [s.name, [...new Set(s.rows.flatMap(([t]) => LISTS_OF[CALLBACK_OF[t]] || []))].reduce((n, k) => n + (perUserPages[k] || 0), 0)])),   // one refetch of each list the burst touches
    connections: { poolMax: POOL, peakInUse, peakWaiting, peakBackends, peakActive },
  };
  console.log("\nsummary", JSON.stringify(summary, null, 2));
  if (errors.length) console.log("first errors:", errors.slice(0, 5));
  console.log("\nEXPLAIN (first page, 1000 rows)");
  for (const e of explain) console.log(`${e.list.padEnd(14)} ${e.as.padEnd(20)} ${String(e.ms).padStart(8)} ms  ${e.flags.join("; ") || "ok"}`);

  const checks = [
    [`error rate <= ${MAX_ERR_RATE}`, errRate <= MAX_ERR_RATE, `${errors.length}/${requests + errors.length}`],
    [`request p95 <= ${P95_MS} ms`, summary.requestP95 <= P95_MS, `${summary.requestP95} ms`],
    [`boot p95 <= ${BOOT_P95_MS} ms`, summary.bootP95 <= BOOT_P95_MS, `${summary.bootP95} ms`],
    [`realtime storm p95 <= ${STORM_P95_MS} ms`, summary.stormP95 <= STORM_P95_MS, `${summary.stormP95} ms`],
    [`connections stay within pool (${POOL})`, peakBackends <= POOL + 1, `${peakBackends} backends`],
  ];
  console.log("\nCHECK".padEnd(44) + "RESULT  VALUE");
  for (const [n, ok, v] of checks) console.log(n.padEnd(43) + (ok ? "PASS  " : "FAIL  ") + "  " + v);
  if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ summary, lists: rows, explain, checks, errors: errors.slice(0, 50) }, null, 2));
  process.exit(checks.every((c) => c[1]) ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(2); });

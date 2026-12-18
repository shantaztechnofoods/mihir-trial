// 2026-12-17 (owner 16:45 / 18:22) — "the ERP must not stall with 200 people online at once".
// Phase 1 (client side only) NEVER-AGAIN guards. Every test here fails on the code before
// this change (the modules / exports / wiring did not exist).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  realtimeReconnectDelay, RECONNECT_STEPS_MS,
  makeCatchUpScheduler, CATCHUP_JITTER_MS, CATCHUP_MIN_GAP_MS,
  makeHiddenTabPauser, HIDDEN_UNSUBSCRIBE_MS,
  pullRefreshCatchUp, isExpectedRealtimeRejoin, setExpectedRealtimeRejoin,
} from "../src/realtime/scale.js";
import { registerRefresher, requestRefresh } from "../src/realtime/liveStatus.js";
import { makeLatest } from "../src/utils/inFlight.js";
import { makeCoalescer } from "../src/realtime/coalesce.js";
import { REALTIME_DEBOUNCE_MS, REALTIME_MAX_WAIT_MS, REALTIME_JITTER_MS } from "../src/realtime/useRealtimeTables.js";
import { decideSettingsReread, settingsCatchUp } from "../src/utils/settingsStamp.js";
import {
  accountCheckDue, rolesUsersReloadDue, ACCOUNT_FOCUS_RECHECK_GAP_MS, ROLES_USERS_RELOAD_GAP_MS, ACCOUNT_RECHECK_MS,
} from "../src/auth/sessionDecisions.js";
import { scheduleCacheWrite, flushCacheWrite, flushCacheWrites, dropCacheWrite, cacheWritePending } from "../src/utils/idleCache.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");

// Fake clock: setT/clearT/now + advance(ms) running due timers in order.
function fakeClock() {
  let clock = 1_000_000; const timers = new Map(); let seq = 0;
  const setT = (fn, ms) => { const id = ++seq; timers.set(id, { fn, at: clock + ms }); return id; };
  const clearT = (id) => timers.delete(id);
  const advance = (ms) => {
    const end = clock + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      clock = due[1].at; timers.delete(due[0]); due[1].fn();
    }
    clock = end;
  };
  return { setT, clearT, advance, now: () => clock, pending: () => timers.size };
}

// ── 1. reconnect jitter ────────────────────────────────────────────────────
test("reconnect delay: jitter stays within 0.5–1.5 × the step, steps grow, capped", () => {
  for (let tries = 1; tries <= 12; tries++) {
    const step = RECONNECT_STEPS_MS[Math.min(tries, RECONNECT_STEPS_MS.length) - 1];
    assert.equal(realtimeReconnectDelay(tries, () => 0), Math.round(step * 0.5), `tries ${tries} low`);
    assert.equal(realtimeReconnectDelay(tries, () => 1), Math.round(step * 1.5), `tries ${tries} high`);
    for (let i = 0; i < 50; i++) {
      const d = realtimeReconnectDelay(tries);
      assert.ok(d >= step * 0.5 && d <= step * 1.5, `tries ${tries}: ${d}`);
    }
  }
  assert.ok(realtimeReconnectDelay(99, () => 1) <= 45000);
  // Not the same number on every device (the whole point).
  const seen = new Set(Array.from({ length: 40 }, () => realtimeReconnectDelay(3)));
  assert.ok(seen.size > 5, "random spread");
  assert.equal(realtimeReconnectDelay(0, () => 0.5), 1000, "bad input → first step");
});

test("supabase client passes the jittered reconnectAfterMs to realtime", () => {
  const c = read("src/supabase/client.js");
  assert.match(c, /realtime: \{ reconnectAfterMs: \(tries\) => realtimeReconnectDelay\(tries\) \}/);
});

// ── 2. catch-up refetch ────────────────────────────────────────────────────
test("catch-up: 0–5 s jitter, at most once per 60 s, a request inside the gap runs when it ends", () => {
  assert.equal(CATCHUP_JITTER_MS, 5000);
  assert.equal(CATCHUP_MIN_GAP_MS, 60000);
  const k = fakeClock(); const runs = [];
  const s = makeCatchUpScheduler((why) => runs.push({ why, at: k.now() }), { ...k, random: () => 0.6 });
  const t0 = k.now();
  assert.equal(s.request("visible"), "scheduled");
  assert.equal(s.request("online"), "queued", "two events together → one run");
  k.advance(2999); assert.equal(runs.length, 0, "waits its jitter");
  k.advance(1); assert.equal(runs.length, 1); assert.equal(runs[0].at - t0, 3000); assert.match(runs[0].why, /visible\+online/);
  // 10 s later: inside the 60 s gap → deferred, not dropped.
  k.advance(10000);
  assert.equal(s.request("visible"), "deferred");
  k.advance(49999); assert.equal(runs.length, 1, "never within 60 s");
  k.advance(3001); assert.equal(runs.length, 2, "runs once the gap ends (+ jitter)");
  assert.ok(runs[1].at - runs[0].at >= 60000);
  // Many wake-ups in a row → still one run per 60 s.
  for (let i = 0; i < 30; i++) { s.request("visible"); k.advance(1000); }
  assert.ok(runs.length <= 3, `got ${runs.length}`);
  for (let i = 1; i < runs.length; i++) assert.ok(runs[i].at - runs[i - 1].at >= 60000);
});

test("catch-up: jitter bounds over many draws; an explicit user refresh is immediate", () => {
  for (const r of [0, 0.25, 0.999999, 1]) {
    const k = fakeClock(); let ran = 0;
    const s = makeCatchUpScheduler(() => ran++, { ...k, random: () => r });
    s.request("x"); k.advance(CATCHUP_JITTER_MS); assert.equal(ran, 1, `random ${r} ran within 5 s`);
  }
  const k = fakeClock(); const runs = [];
  const s = makeCatchUpScheduler((w) => runs.push(w), { ...k, random: () => 0.9, lastRunAt: k.now() });
  assert.equal(s.request("user-refresh", { immediate: true }), "now");
  assert.deepEqual(runs, ["user-refresh"], "no gap, no jitter for a user's refresh");
  s.request("visible"); k.advance(1000); assert.equal(runs.length, 1);
  s.request("pull", { immediate: true }); assert.equal(runs.length, 2, "immediate also cancels a planned run");
  k.advance(70000); assert.equal(runs.length, 2);
  // The login hydration counts as a run (lastRunAt) → a wake right after login waits for the gap.
  const k2 = fakeClock(); let n = 0;
  const s2 = makeCatchUpScheduler(() => n++, { ...k2, random: () => 0, lastRunAt: k2.now() });
  assert.equal(s2.request("visible"), "deferred");
  k2.advance(59999); assert.equal(n, 0); k2.advance(1); assert.equal(n, 1);
  s2.cancel();
});

test("hook: catch-up uses the scheduler, skips while the channel is paused, one run per refetch", () => {
  const rt = read("src/realtime/useRealtimeTables.js");
  assert.match(rt, /const sched = makeCatchUpScheduler\(/);
  assert.match(rt, /\{ lastRunAt: Date\.now\(\) \}/);
  assert.match(rt, /if \(typeof cb !== "function" \|\| seen\.has\(cb\)\) continue;/);
  assert.match(rt, /document\.visibilityState === "visible" && !pausedRef\.current\) catchUp\("visible"\)/);
  assert.match(rt, /const onOnline = \(\) => \{ if \(!pausedRef\.current\) catchUp\("online"\); \};/);
  assert.doesNotMatch(rt, /\}, 400\);/, "old fixed 400 ms catch-up debounce is gone");
});

// ── coalescing ─────────────────────────────────────────────────────────────
test("coalescing: N events of one burst → 1 fetch, within 1–2 s, with per-burst jitter", () => {
  assert.equal(REALTIME_DEBOUNCE_MS, 1000);
  assert.equal(REALTIME_MAX_WAIT_MS, 1500);
  assert.equal(REALTIME_JITTER_MS, 500);
  for (const r of [0, 0.5, 0.999]) {
    const k = fakeClock(); const got = [];
    const run = makeCoalescer((p) => got.push({ p, at: k.now() }), { wait: REALTIME_DEBOUNCE_MS, maxWait: REALTIME_MAX_WAIT_MS, jitter: REALTIME_JITTER_MS, random: () => r, ...k });
    const t0 = k.now();
    // A BOM issue: 12 rows written 350 ms apart (old 300 ms debounce gave one fetch per row).
    for (let i = 0; i < 4; i++) { run(i); k.advance(350); }
    k.advance(3000);
    assert.equal(got.length, 1, `random ${r}: ${got.length} fetches`);
    assert.equal(got[0].p, 3, "latest payload");
    const lag = got[0].at - t0;
    assert.ok(lag >= 1000 && lag <= 2000, `fires 1–2 s after the first event (${lag})`);
  }
  // A non-stop stream still refreshes, never later than first + maxWait + jitter.
  const k = fakeClock(); const got = [];
  const run = makeCoalescer(() => got.push(k.now()), { wait: 1000, maxWait: 1500, jitter: 500, random: () => 1, ...k });
  const t0 = k.now();
  for (let i = 0; i < 60; i++) { run(i); k.advance(100); }
  assert.ok(got.length >= 2, `periodic flushes (${got.length})`);
  assert.ok(got[0] - t0 <= 2000, `bounded (${got[0] - t0})`);
});

test("coalescing: jitter 0 keeps the old timing exactly", () => {
  const k = fakeClock(); const got = [];
  const run = makeCoalescer(() => got.push(k.now()), { wait: 300, maxWait: 1500, ...k });
  const t0 = k.now(); run(1); k.advance(299); assert.equal(got.length, 0); k.advance(1); assert.deepEqual(got, [t0 + 300]);
});

test("hook: one coalescer per refetch — items + stock_movements share one reload", () => {
  const rt = read("src/realtime/useRealtimeTables.js");
  assert.match(rt, /let run = runs\.get\(cb\);/);
  assert.match(rt, /runs\.set\(cb, run\);/);
  assert.match(rt, /jitter: REALTIME_JITTER_MS/);
  // Simulate the hook's wiring: two tables, same callback → 1 fetch for a mixed burst.
  const k = fakeClock(); let fetches = 0;
  const reload = () => fetches++;
  const runs = new Map();
  const wire = (cb) => { let r = runs.get(cb); if (!r) { r = makeCoalescer(cb, { wait: 1000, maxWait: 1500, jitter: 500, random: () => 0.2, ...k }); runs.set(cb, r); } return r; };
  const items = wire(reload), moves = wire(reload);
  for (let i = 0; i < 10; i++) { (i % 2 ? items : moves)(i); k.advance(50); }
  k.advance(3000);
  assert.equal(fetches, 1);
});

// ── 3. hidden tab ──────────────────────────────────────────────────────────
test("hidden tab: leaves after 2 min, rejoins once on visible, short hides do nothing", () => {
  assert.equal(HIDDEN_UNSUBSCRIBE_MS, 120000);
  const k = fakeClock(); const log = [];
  const p = makeHiddenTabPauser({ onPause: () => log.push("leave"), onResume: () => log.push("join"), setT: k.setT, clearT: k.clearT });
  assert.equal(p.state(), "live");
  p.hidden(); k.advance(119999); assert.deepEqual(log, [], "still subscribed before 2 min");
  assert.equal(p.visible(), "live"); assert.deepEqual(log, [], "a short hide never rejoins");
  k.advance(500000); assert.deepEqual(log, [], "timer cleared");
  p.hidden(); p.hidden(); p.hidden();
  k.advance(120000); assert.deepEqual(log, ["leave"], "left once (repeated hidden events do not stack)");
  assert.equal(p.state(), "paused");
  p.hidden(); k.advance(999999); assert.deepEqual(log, ["leave"], "no second leave while paused");
  p.visible(); assert.deepEqual(log, ["leave", "join"]);
  p.visible(); p.visible(); assert.deepEqual(log, ["leave", "join"], "no duplicate join");
  p.hidden(); k.advance(120000); p.visible();
  assert.deepEqual(log, ["leave", "join", "leave", "join"], "every cycle balanced");
  p.hidden(); p.dispose(); k.advance(999999); assert.equal(log.length, 4, "dispose stops the timer");
  // A throwing callback never breaks the state machine.
  const q = makeHiddenTabPauser({ hideAfterMs: 10, onPause: () => { throw new Error("x"); }, onResume: () => {}, setT: k.setT, clearT: k.clearT });
  const err = console.error; console.error = () => {};
  q.hidden(); k.advance(10); console.error = err;
  assert.equal(q.state(), "paused"); assert.equal(q.visible(), "live");
});

test("hook: hidden-tab pause removes the channel, rejoins on a NEW topic, catches up after SUBSCRIBED", () => {
  const rt = read("src/realtime/useRealtimeTables.js");
  assert.equal([...rt.matchAll(/\.channel\(/g)].length, 1, "one channel call site");
  assert.match(rt, /c\.channel\(my === 1 \? "erp-realtime" : `erp-realtime-\$\{my\}`\)/);
  assert.match(rt, /if \(my !== gen \|\| disposed\) return;/, "old-channel events ignored");
  assert.match(rt, /gen\+\+;   \/\/ anything still arriving on the old channel is ignored/);
  assert.match(rt, /c\.removeChannel\(old\)/);
  assert.match(rt, /onPause: \(\) => \{ pausedRef\.current = true; setExpectedRealtimeRejoin\(true\); leave\(\);/);
  assert.match(rt, /if \(rejoining\) \{[\s\S]{0,400}catchUpRef\.current\?\.\("rejoined"\)/);
  assert.match(rt, /hideAfterMs: hiddenUnsubscribeMs\(\)/);
  // local (offline-dev) mode follows the same rule for its storage-event stand-in
  const app = read("src/app/App.jsx");
  assert.match(app, /const pauser = makeHiddenTabPauser\(\{\s*hideAfterMs: hiddenUnsubscribeMs\(\),/);
});

// ── 4. idle cache writes ───────────────────────────────────────────────────
test("big cache writes wait for idle; reads flush first; a direct write wins", () => {
  const store = new Map();
  const prevLS = globalThis.localStorage, prevW = globalThis.window;
  let stringified = 0;
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => { stringified++; store.set(k, String(v)); }, removeItem: (k) => store.delete(k) };
  const idleQ = [];
  globalThis.window = { requestIdleCallback: (fn) => { idleQ.push(fn); return idleQ.length; }, cancelIdleCallback: () => {}, addEventListener: () => {} };
  try {
    scheduleCacheWrite("erp_machines", [{ id: 1 }]);
    scheduleCacheWrite("erp_machines", [{ id: 2 }]);
    assert.equal(stringified, 0, "nothing written in the fetch task");
    assert.ok(cacheWritePending("erp_machines"));
    idleQ.shift()({ didTimeout: false, timeRemaining: () => 50 });
    assert.equal(store.get("erp_machines"), JSON.stringify([{ id: 2 }]), "newest value, same key, same JSON");
    assert.equal(stringified, 1, "one write for two refetches");
    // a read flushes a pending write
    scheduleCacheWrite("erp_items", { A: [1] });
    flushCacheWrite("erp_items");
    assert.equal(store.get("erp_items"), JSON.stringify({ A: [1] }));
    // a direct (newer) write drops the older pending one
    scheduleCacheWrite("erp_pos", [{ id: "old" }]);
    dropCacheWrite("erp_pos"); store.set("erp_pos", JSON.stringify([{ id: "new" }]));
    flushCacheWrites();
    assert.equal(store.get("erp_pos"), JSON.stringify([{ id: "new" }]));
    // any other write of the key after scheduling (another tab / a direct setItem) is newer: kept
    scheduleCacheWrite("erp_handovers", [{ id: "fetched" }]);
    store.set("erp_handovers", JSON.stringify([{ id: "other-tab" }]));
    flushCacheWrite("erp_handovers");
    assert.equal(store.get("erp_handovers"), JSON.stringify([{ id: "other-tab" }]));
  } finally {
    if (prevLS === undefined) delete globalThis.localStorage; else globalThis.localStorage = prevLS;
    if (prevW === undefined) delete globalThis.window; else globalThis.window = prevW;
  }
});

test("stores: the big tables cache through the idle writer; cache reads flush first", () => {
  for (const f of ["machinesStore", "handoverStore", "outwardStore", "inwardStore", "posStore", "pendingStore", "pendingItemsStore", "attachmentsStore", "bomsStore"]) {
    const s = read(`src/stores/${f}.js`);
    assert.match(s, /scheduleCacheWrite\(LOCAL_KEY, out\);/, f);
    assert.match(s, /setLocal = \(a\) => \{ dropCacheWrite\(LOCAL_KEY\);|function setLocal\([ao]\) \{ dropCacheWrite\(LOCAL_KEY\);/, f);
  }
  assert.match(read("src/stores/checklistsStore.js"), /scheduleCacheWrite\(R_LOCAL, out\);/);
  assert.match(read("src/stores/itemsStore.js"), /scheduleCacheWrite\(LOCAL_KEY, grouped\);/);
  assert.match(read("src/stores/settingsStore.js"), /if \(value\) \{ scheduleCacheWrite\(LOCAL_KEY, value\);/);
  assert.match(read("src/utils/fetchAll.js"), /export function readLocalJson\(key, fallback\) \{\n  flushCacheWrite\(key\);/);
});

// ── 5. settings updated_at short-circuit ───────────────────────────────────
test("settings re-read only when updated_at changed", () => {
  const p = (t) => ({ data: { updated_at: t }, error: null });
  assert.deepEqual(decideSettingsReread(null, p("T1")), { action: "load", stamp: "T1", hidden: false }, "never read → load");
  assert.deepEqual(decideSettingsReread("T1", p("T1")), { action: "skip", stamp: "T1", hidden: false }, "unchanged → skip the 768 KB row");
  assert.deepEqual(decideSettingsReread("T1", p("T2")), { action: "load", stamp: "T2", hidden: false }, "changed → load");
  assert.deepEqual(decideSettingsReread("T1", { data: null, error: { code: "500" } }), { action: "load", stamp: null, hidden: false }, "error → load (as before)");
  assert.deepEqual(decideSettingsReread("T1", { data: null, error: null }), { action: "load", stamp: null, hidden: true }, "not readable (RLS) → load, stop asking");
  assert.equal(decideSettingsReread("T1", undefined).action, "load");
});

test("settings store + App: catch-up asks updated_at first, realtime events read the row", () => {
  const s = read("src/stores/settingsStore.js");
  const fn = s.slice(s.indexOf("export async function loadSettingsIfChanged"), s.indexOf("function isMissingFunctionError"));
  assert.match(fn, /c\.from\("settings"\)\.select\("updated_at"\)\.eq\("key", "org"\)\.maybeSingle\(\)/);
  assert.match(fn, /settingsCatchUp\(\{/, "updated_at first, then the row only through read()");
  assert.match(fn, /if \(r\.result === "unchanged"\) \{[^}]*return null; \}/);
  assert.match(fn, /if \(r\.result === "probe-failed"\) \{[^}]*return null; \}/, "a failed probe keeps the live settings");
  const app = read("src/app/App.jsx");
  // Watcher round 1 (finding 3): the probe is NOT passed to latestRef; only the full read is.
  assert.doesNotMatch(app, /latestRef\.current\.settings\(loadSettingsIfChanged\(\)/);
  assert.match(app, /const rtSettingsCatchUp = useCallback\(\(\) => \{ loadSettingsIfChanged\(\{ read: \(\) => latestRef\.current\.settings\(loadSettings\(\),/);
  assert.match(app, /payload\?\.eventType === "CATCH_UP" \? rtSettingsCatchUp\(\) : rtSettings\(\)/);
  assert.match(app, /onSettingsChange:\s+rtSettingsLive,/);
});

// ── 6. auth focus checks ───────────────────────────────────────────────────
test("auth: focus re-check at most once per 5 min; refused write still 30 s; roles+users every 5 min", () => {
  assert.equal(ACCOUNT_FOCUS_RECHECK_GAP_MS, 5 * 60 * 1000);
  assert.equal(ROLES_USERS_RELOAD_GAP_MS, 5 * 60 * 1000);
  const now = 10_000_000;
  assert.equal(accountCheckDue({ now, lastCheck: now - 31_000, trigger: "focus" }), false, "old code re-checked after 30 s");
  assert.equal(accountCheckDue({ now, lastCheck: now - 299_999, trigger: "focus" }), false);
  assert.equal(accountCheckDue({ now, lastCheck: now - 300_000, trigger: "focus" }), true);
  assert.equal(accountCheckDue({ now, lastCheck: 0, trigger: "focus" }), true, "never checked → check");
  assert.equal(accountCheckDue({ now, lastCheck: now - 31_000, trigger: "denied" }), true, "a refused write re-checks soon");
  assert.equal(accountCheckDue({ now, lastCheck: now - 10_000, trigger: "denied" }), false);
  assert.equal(accountCheckDue({ now, lastCheck: now - ACCOUNT_RECHECK_MS + 1000, trigger: "timer" }), true, "timer keeps its 5 min beat");
  // Watcher round 1 (BLOCKER): the timer is never skipped (b2ae998 skipped it within 4m55s of a login / focus check).
  assert.equal(accountCheckDue({ now, lastCheck: now - 60_000, trigger: "timer" }), true, "every timer tick checks");
  assert.equal(accountCheckDue({ now, lastCheck: now - 60_000, trigger: "focus", missedTick: true }), true, "focus after a hidden (missed) tick checks at once");
  assert.equal(rolesUsersReloadDue({ now, lastReload: now - 60_000 }), false);
  assert.equal(rolesUsersReloadDue({ now, lastReload: now - 300_000 }), true);
  const auth = read("src/auth/AuthContext.jsx");
  assert.match(auth, /if \(!accountCheckDue\(\{ now, lastCheck: Math\.max\(lastAccountCheck, accountFreshAt\.current\.check\), trigger, missedTick \}\)\) return;\n\s*missedTick = false;/);
  assert.match(auth, /if \(isVisible\(\)\) checkAccount\(\{ trigger: "timer" \}\); else missedTick = true;/);
  assert.match(auth, /accountCheckRef\.current\?\.\(\{ trigger: "denied" \}\)/);
  assert.equal([...auth.matchAll(/accountFreshAt\.current = \{ check: Date\.now\(\), roles: Date\.now\(\) \};/g)].length, 2, "login + session load count as fresh");
  // the deactivated-user safety check is still there
  assert.match(auth, /decideAccountCheck\(\{ loadedUserId: uid, failed, authError, authUserId, profile, profileError \}\)/);
});

// ── Watcher round 1 on #705 ────────────────────────────────────────────────
// BLOCKER — a deactivated user is signed out within 5 minutes in EVERY scenario.
// Second-by-second model of AuthContext.jsx's account checks: the 5-min interval starts
// at APP OPEN (t=0), runs only while visible (hidden → missedTick), focus / visible run a
// "focus" check, login / session load mark the account fresh; every call goes through the
// real accountCheckDue with the same arguments AuthContext passes. Fails on b2ae998
// (login at t=1 min, deactivated at 1m01s → first check at 10 min = 8m59s late).
function simulateDeactivation({ loginAt, deactivatedAt, hidden = [], focusAt = [], horizon = 40 * 60 }) {
  const S = 1000;
  const isHidden = (t) => hidden.some(([a, b]) => t >= a && t < b);
  let lastAccountCheck = 0, freshCheck = 0, missedTick = false, loggedIn = false, detectedAt = null;
  const check = (t, trigger) => {
    if (!loggedIn || detectedAt != null) return;
    const now = t * S;
    if (!accountCheckDue({ now, lastCheck: Math.max(lastAccountCheck, freshCheck), trigger, missedTick })) return;
    missedTick = false;
    lastAccountCheck = now;
    if (t >= deactivatedAt) detectedAt = t;   // the server says "inactive" → signed out
  };
  const violations = [];
  for (let t = 0; t <= horizon; t++) {
    if (t === loginAt) { loggedIn = true; freshCheck = t * S; }
    const h = isHidden(t);
    if (t > 0 && !h && isHidden(t - 1)) check(t, "focus");            // visibilitychange → visible
    if (focusAt.includes(t) && !h) check(t, "focus");                 // window focus
    if (t > 0 && t % (ACCOUNT_RECHECK_MS / S) === 0) { if (!h) check(t, "timer"); else missedTick = true; }
    // Invariant: while the tab is in use (visible), never more than 5 min after deactivation.
    if (loggedIn && !h && detectedAt == null && t - deactivatedAt > ACCOUNT_RECHECK_MS / S) violations.push(t);
  }
  return { detectedAt, firstViolation: violations[0] ?? null };
}

test("watcher #705 BLOCKER: deactivation is detected within 5 minutes in every scenario", () => {
  // The watcher's case: login at t=1 min, no focus at all.
  const w = simulateDeactivation({ loginAt: 60, deactivatedAt: 61 });
  assert.equal(w.firstViolation, null, `login at 1 min: detected at ${w.detectedAt}s`);
  assert.ok(w.detectedAt - 61 <= 300, `detected ${w.detectedAt - 61}s after deactivation`);
  const hiddenSets = [[], [[280, 320]], [[590, 610]], [[100, 700]], [[290, 305]], [[200, 900], [1190, 1250]], [[299, 301]]];
  const focusSets = [[], [65], [250, 290, 299], Array.from({ length: 40 }, (_, i) => 30 + i * 60)];
  let runs = 0;
  for (const loginAt of [0, 60, 170, 290, 301]) {
    for (const hidden of hiddenSets) {
      for (const focusAt of focusSets) {
        for (let d = loginAt; d <= loginAt + 900; d += 7) {
          const r = simulateDeactivation({ loginAt, deactivatedAt: d, hidden, focusAt: focusAt.map((f) => f + loginAt) });
          runs++;
          assert.equal(r.firstViolation, null,
            `login ${loginAt}s, deactivated ${d}s, hidden ${JSON.stringify(hidden)}, focus ${focusAt.length}: still signed in at ${r.firstViolation}s (detected ${r.detectedAt}s)`);
        }
      }
    }
  }
  assert.ok(runs > 10000, `ran ${runs} scenarios`);
});

test("watcher #705 BLOCKER: a refused write still re-checks after 30 s; focus stays throttled", () => {
  const now = 50_000_000;
  assert.equal(accountCheckDue({ now, lastCheck: now - 30_000, trigger: "denied" }), true);
  assert.equal(accountCheckDue({ now, lastCheck: now - 29_999, trigger: "denied" }), false);
  assert.equal(accountCheckDue({ now, lastCheck: now - 120_000, trigger: "focus" }), false, "focus without a missed tick stays at most once per 5 min");
});

// Finding 2 — pull-to-refresh runs the catch-up at once, even inside the 60 s gap.
test("watcher #705: pull-to-refresh catch-up runs at once, even within 60 s of the previous one", () => {
  const clk = fakeClock();
  const runs = [];
  const sched = makeCatchUpScheduler((why) => runs.push({ why, at: clk.now() }), { setT: clk.setT, clearT: clk.clearT, now: clk.now, random: () => 0.99 });
  const catchUp = (why, opts) => sched.request(why, opts);
  sched.request("visible");
  clk.advance(CATCHUP_JITTER_MS);
  assert.equal(runs.length, 1, "the wake catch-up ran");
  clk.advance(10_000);   // 10 s later — well inside the 60 s gap
  const unregister = registerRefresher(pullRefreshCatchUp(catchUp));
  try {
    const t0 = clk.now();
    assert.equal(requestRefresh("pull"), true);
    assert.equal(runs.length, 2, "the pull ran synchronously — no jitter, no gap wait");
    assert.deepEqual(runs[1], { why: "pull", at: t0 });
    // a wake right after the pull still respects the gap (no burst)
    assert.equal(sched.request("visible"), "deferred");
  } finally { unregister(); }
  // the hook registers exactly this wrapper, and keeps the "skip while the channel is left" check
  const hook = read("src/realtime/useRealtimeTables.js");
  assert.match(hook, /const pullRefresh = pullRefreshCatchUp\(catchUp\);/);
  assert.match(hook, /const unregister = registerRefresher\(pullRefresh\);/);
  assert.doesNotMatch(hook, /registerRefresher\(catchUp\)/, "never the jittered catch-up directly");
  assert.match(hook, /const onOnline = \(\) => \{ if \(!pausedRef\.current\) catchUp\("online"\); \};/);
  assert.match(hook, /visibilityState === "visible" && !pausedRef\.current\) catchUp\("visible"\)/);
  // the Live pill says "connecting" on every join, the rejoin after the hidden-tab leave included
  const join = hook.slice(hook.indexOf("const join = () => {"), hook.indexOf("const leave = () => {"));
  assert.match(join, /setLiveStatus\("connecting"\);\n\s*chan\.subscribe\(/);
});

// Finding 3 — an unchanged settings probe never counts as the newest refresh.
test("watcher #705: settings 'unchanged' does not bump the refresh sequence (in-flight full read still lands)", async () => {
  const latest = makeLatest();
  const applied = [];
  let releaseFull;
  const full = new Promise((r) => { releaseFull = r; });
  const inFlight = latest(full, (v) => applied.push(v));     // a realtime settings event: full read in flight
  let reads = 0;
  const r = await settingsCatchUp({
    lastStamp: "T1",
    probe: async () => ({ data: { updated_at: "T1" }, error: null }),
    read: () => { reads++; return latest(Promise.resolve({ x: "catch-up" }), (v) => applied.push(v)); },
  });
  assert.equal(r.result, "unchanged");
  assert.equal(reads, 0, "unchanged → no read, no sequence bump");
  releaseFull({ x: "full" });
  await inFlight;
  assert.deepEqual(applied, [{ x: "full" }], "the in-flight full read is applied, not thrown away");
  // probe failure: same — nothing started
  const f = await settingsCatchUp({ lastStamp: "T1", probe: async () => { throw new Error("offline"); }, read: () => { reads++; } });
  assert.equal(f.result, "probe-failed"); assert.equal(reads, 0);
  // changed → read once, stamp moves only on a good value
  const c = await settingsCatchUp({ lastStamp: "T1", probe: async () => ({ data: { updated_at: "T2" }, error: null }), read: async () => ({ ok: 1 }) });
  assert.deepEqual([c.result, c.stamp], ["read", "T2"]);
  const st = await settingsCatchUp({ lastStamp: "T1", probe: async () => ({ data: { updated_at: "T2" }, error: null }), read: async () => ({ ok: 1 }), isStale: () => true });
  assert.equal(st.stamp, "T1", "a stale (failed) read never moves the stamp");
});

// Finding 4 — the rejoin after the hidden-tab leave is marked as expected for #698's reporter.
test("watcher #705: rejoin after the hidden-tab leave is flagged as expected (for #698's self-heal reporter)", () => {
  assert.equal(isExpectedRealtimeRejoin(), false);
  setExpectedRealtimeRejoin(true);
  assert.equal(isExpectedRealtimeRejoin(), true);
  setExpectedRealtimeRejoin(false);
  const hook = read("src/realtime/useRealtimeTables.js");
  assert.match(hook, /onPause: \(\) => \{ pausedRef\.current = true; setExpectedRealtimeRejoin\(true\); leave\(\);/);
  assert.equal([...hook.matchAll(/setExpectedRealtimeRejoin\(false\)/g)].length, 3, "cleared on SUBSCRIBED, on the slow-rejoin fallback and on unmount");
  assert.match(read("src/realtime/scale.js"), /export function isExpectedRealtimeRejoin\(\)/);
});

// Finding 5 — the first server read of settings is cached at once (not on idle).
test("watcher #705: the first settings read is written to the cache at once", () => {
  const s = read("src/stores/settingsStore.js");
  assert.match(s, /if \(value\) \{ scheduleCacheWrite\(LOCAL_KEY, value\); if \(!settingsCachedOnce\) \{ settingsCachedOnce = true; flushCacheWrite\(LOCAL_KEY\); \} \}/);
});

// 2026-12-14 (owner 17:58) — Machine Tracker + Pending Jobs compare machine / hand-over /
// pending-job ids through ONE safe helper, src/utils/sameId.js:
//   * a number id and the same id as a string match (machine_log ids are bigint; a <select>
//     value, a realtime row or a local-mode row can carry the id as a string);
//   * null / undefined never match anything — not even each other — so a row WITHOUT an id
//     can never be picked as "the" machine / hand-over / job (String(undefined) === String(undefined)
//     and undefined === undefined both said yes before).
// Static hardening audit 2026-12-14 14:57, item 13 ("needs owner yes" → owner yes 17:58).
// Run:  node --experimental-test-module-mocks --test tests/mtSafeIdCompare.test.mjs
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });

const { sameId } = await import("../src/utils/sameId.js");
const { openJobsBlockingReady } = await import("../src/modules/machine-tracker/readyRules.js");
const { findStuckCancelled } = await import("../src/modules/machine-tracker/mtGuards.js");
const { adoptedAlreadyLinked } = await import("../src/modules/machine-tracker/mtSafety.js");
const { timelineFlags } = await import("../src/modules/machine-tracker/timelineFlags.js");
const { createPendingJobsHandlers } = await import("../src/modules/pending-jobs/handlers.js");

test("sameId: number vs string ids match; null / undefined never match, not even each other", () => {
  assert.equal(sameId(7, "7"), true);
  assert.equal(sameId("7", 7), true);
  assert.equal(sameId(0, "0"), true, "id 0 is a real id");
  assert.equal(sameId(7, 8), false);
  assert.equal(sameId(null, null), false);
  assert.equal(sameId(undefined, undefined), false);
  assert.equal(sameId(null, undefined), false);
  assert.equal(sameId(null, "null"), false, "a missing id never equals the text 'null'");
  assert.equal(sameId(undefined, "undefined"), false);
});

test("Ready check: jobs of machine 7 found by '7'; a missing machine id picks no job", () => {
  const items = [
    { id: 1, machineId: 7, status: "open", kind: "fault", description: "a" },
    { id: 2, machineId: "7", status: "open", kind: "fault", description: "b" },
    { id: 3, status: "open", kind: "fault", description: "job saved without a machine id" },
    { id: 4, machineId: null, status: "open", kind: "fault", description: "null machine id" },
  ];
  assert.deepEqual(openJobsBlockingReady(items, "7").map((p) => p.id), [1, 2]);
  assert.deepEqual(openJobsBlockingReady(items, 7).map((p) => p.id), [1, 2]);
  assert.deepEqual(openJobsBlockingReady(items, undefined), [], "undefined machine id matched the job without one before");
  assert.deepEqual(openJobsBlockingReady(items, null), [], "null machine id matched the null job before");
});

test("stuck pull-back: number vs string machine id links; a hand-over and machine both without id do not", () => {
  const old = "2026-12-14T08:00:00Z", now = Date.parse("2026-12-14T10:00:00Z");
  const hs = [{ id: 50, machineId: "7", status: "cancelled", cancelledAt: old }, { id: 51, status: "cancelled", cancelledAt: old }];
  assert.equal(findStuckCancelled([{ id: 7, pendingHandoverId: "50" }], hs, now).length, 1);
  assert.equal(findStuckCancelled([{ pendingHandoverId: 51 }], hs, now).length, 0, "machine without id + hand-over without machine id");
  assert.equal(adoptedAlreadyLinked({ pendingHandoverId: 50 }, "50"), true);
  assert.equal(adoptedAlreadyLinked({ pendingHandoverId: 50 }, undefined), false);
});

test("timeline: a pending hand-over without a machine id is never shown on a machine without an id", () => {
  const handover = { id: 9, status: "pending", toDepartment: "Mechanical", sentAt: "2026-12-14T08:00:00Z" };
  const withNone = timelineFlags({ machine: { stage: "Assembly" }, handover, nowMs: Date.parse("2026-12-14T09:00:00Z") });
  const withMatch = timelineFlags({ machine: { id: 7, stage: "Assembly" }, handover: { ...handover, machineId: "7" }, nowMs: Date.parse("2026-12-14T09:00:00Z") });
  assert.notDeepEqual(withNone, withMatch, "the id-less pair must not get the same hand-over flags as a real match");
});

const shell = (state, over = {}) => ({
  authCanDo: () => true, call: () => ({ success: true }), currentUser: { id: "u-sa", role: "super_admin" },
  handleUpdateStock: () => ({ success: true }), issuePendingRef: { current: new Set() }, items: {}, logAudit: (e) => state.audit.push(e),
  saveFailed: () => {}, machineLog: [{ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [] }],
  pendingHandoverItems: state.items, receivePartRef: { current: new Set() }, reconcileItems: () => {}, sendWhatsApp: () => {}, setOutwardLog: () => {},
  setPendingHandoverItems: (fn) => { state.items = typeof fn === "function" ? fn(state.items) : fn; }, settings: {}, ...over,
});

test("Pending Jobs: Mark completed with the job id as a string still closes job 16 (number id)", async () => {
  const job = { id: 16, machineId: 7, status: "open", kind: "owed", description: "Wire the lamp", assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical" };
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([job]));
  const state = { items: [job], audit: [] };
  const h = createPendingJobsHandlers(shell(state));
  const r = await h.handleResolvePendingItem("16", { notes: "done" });
  assert.equal(r.success, true, r.error);
  assert.equal(state.items.find((p) => p.id === 16).status, "resolved", "the screen row was not updated before (16 !== '16')");
});

// Source guard: no raw id compare left in the two locked folders (user ids and UI-only keys excluded).
const files = ["machine-tracker", "pending-jobs"].flatMap((d) => readdirSync(new URL(`../src/modules/${d}/`, import.meta.url))
  .filter((f) => /\.(js|jsx)$/.test(f)).map((f) => `src/modules/${d}/${f}`));
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const ARG = String.raw`((?:[^()]|\([^()]*\))*?)`;
const STR_PAIR = new RegExp(String.raw`String\(` + ARG + String.raw`\)\s*(?:===|!==)\s*String\(` + ARG + String.raw`\)`, "g");
const USER = /acceptedBy|user\.id|userId|draft\.by|\.by\b/;

test("guard: no String(a) === String(b) id compare left in Machine Tracker / Pending Jobs (except user ids)", () => {
  const left = [];
  for (const f of files) {
    read(f).split("\n").forEach((l, i) => {
      if (l.trim().startsWith("//")) return;
      for (const m of l.matchAll(STR_PAIR)) {
        const both = `${m[1]} ${m[2]}`;
        if (/[iI]d\b|Id\)?$/.test(both) && !USER.test(both)) left.push(`${f}:${i + 1} ${m[0]}`);
      }
    });
  }
  assert.deepEqual(left, []);
});

test("guard: machine / hand-over / pending-job lookups in the handlers use sameId", () => {
  const mt = read("src/modules/machine-tracker/handlers.js");
  const pj = read("src/modules/pending-jobs/handlers.js");
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  for (const [src, bad] of [
    [mt, /\bm\.id\s*[!=]==\s*machineId\b/], [mt, /\b[hx]\.id\s*[!=]==\s*handoverId\b/], [mt, /\bh\.id\s*!==\s*res\.handover\.id\b/],
    [mt, /\bx\.id\s*!==\s*p[ri]\.item\.id\b/], [mt, /\bm\.pendingHandoverId\s*===\s*res\.handover\.id\b/], [mt, /\bm\.id\s*===\s*a\.machineId\b/],
    [pj, /\b[xp]\.id\s*===\s*id\b/],
    [page, /\b[xh]\.id\s*===\s*(m|machine)\.pendingHandoverId\b/], [page, /\bx\.id\s*===\s*acceptModal\.handover\.id\b/], [page, /\bm\.id\s*!==\s*cfm\.machineId\b/],
  ]) assert.doesNotMatch(src, bad);
  for (const f of files.filter((p) => /sameId\(/.test(read(p)))) {
    const s = read(f);
    assert.ok(/import \{[^}]*\bsameId\b[^}]*\} from "\.\.\/\.\.\/utils\/sameId\.js"/.test(s) || /const sameId\b/.test(s), `${f} imports sameId`);
  }
});

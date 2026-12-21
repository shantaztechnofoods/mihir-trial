// 2026-12-21 (PR #717 size budget, owner 2026-12-17 16:32 "the ERP must never get slower"): the join code
// moved out of the app shell chunk (machine-tracker/machineJoinLazy.js, bom/bomJoinPairLazy.js). Pins that
// the wrappers the app shell uses give exactly the same results as the real handlers, and that the app shell
// still imports them through handlers.js / bom/index.js (so the real code is never in the App chunk).
// Run:  node --experimental-test-module-mocks --test tests/mtBomJoinLazy.test.mjs
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "x", SUPABASE_ANON_KEY: "x", USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: false }) },
});

const MT = await import("../src/modules/machine-tracker/trialGroupHandlers.js");   // handlers.js re-exports these from here
const BOM = await import("../src/modules/bom/bomJoinPairLazy.js");
const Lazy = await import("../src/modules/machine-tracker/machineJoinLazy.js");

const defs = () => ({ TM15: { label: "TM", joinPairGroup: "p1" }, TR15: { label: "TR", joinPairGroup: "p1" }, "M-10": { label: "M" }, "R-10": { label: "R" } });
const M = (id, bomKey, serialNo, dept) => ({ id, bomKey, bomLabel: bomKey, serialNo, stage: dept, currentDepartment: dept, status: "active", pendingHandoverId: null, trialGroupId: null });
function shellFor(machines) {
  let log = machines; const audits = [];
  const shell = { currentUser: { id: "u1", role: "Super Admin", departments: [] }, canDo: () => true, bomDefs: defs(),
    get machineLog() { return log; }, setMachineLog: (f) => { log = typeof f === "function" ? f(log) : f; }, logAudit: (e) => audits.push(e) };
  return { shell, get: () => log, audits };
}

test("lazy machine join handlers: same results as the real ones (join, unjoin, paired auto-join)", async () => {
  assert.equal(MT.createMachineJoinHandlers, Lazy.createMachineJoinHandlers, "handlers.js (via trialGroupHandlers.js) gives the app shell the lazy wrapper");
  assert.equal(MT.PairedAutoJoin, Lazy.PairedAutoJoin);
  const s = shellFor([M(1, "M-10", "a", "Mechanical"), M(2, "R-10", "b", "Electrical"), M(3, "TM15", "S1", "Assembly"), M(4, "TR15", "S1", "Assembly")]);
  const h = MT.createMachineJoinHandlers(s.shell, {});
  assert.deepEqual(Object.keys(h).sort(), ["handleAutoJoinPaired", "handleJoinMachines", "handleLeaveMachineGroup"]);
  const r = await h.handleJoinMachines({ machineId: 1, partnerId: 2 });
  assert.equal(r.success, true); assert.ok(s.get()[0].trialGroupId); assert.equal(s.audits.at(-1).type, "machine_pair_joined");
  const h2 = MT.createMachineJoinHandlers(s.shell, {});
  assert.match((await h2.handleJoinMachines({ machineId: 3, partnerId: 1 })).error, /automatically/, "paired refused, as the real handler");
  assert.equal((await h2.handleLeaveMachineGroup({ machineId: 1 })).success, true);
  assert.equal(s.get()[0].trialGroupId, null);
  const a = await MT.createMachineJoinHandlers(s.shell, {}).handleAutoJoinPaired({ machineId: 3, partnerId: 4 });
  assert.equal(a.success, true); assert.equal(s.audits.at(-1).type, "machine_pair_auto_joined");
});

test("lazy BOM pairing handler: same result as the real one; bom/index.js exports the lazy one", async () => {
  let bd = defs(); const audits = [];
  const sh = { get bomDefs() { return bd; }, setBomDefs: (f) => { bd = typeof f === "function" ? f(bd) : f; }, logAudit: (e) => audits.push(e), canDo: () => true };
  const r = await BOM.createBomJoinPairHandlers(sh).handleSetBomJoinPair("M-10", "R-10");
  assert.equal(r.success, true); assert.equal(bd["M-10"].joinPairGroup, bd["R-10"].joinPairGroup); assert.equal(audits.at(-1).type, "bom_join_pair_updated");
  assert.match((await BOM.createBomJoinPairHandlers({ ...sh, canDo: () => false }).handleSetBomJoinPair("M-10", "")).error, /BOM edit permission/);
  assert.match(readSrc("src/modules/bom/index.js"), /export \{ createBomJoinPairHandlers \} from "\.\/bomJoinPairLazy\.js"/);
});

test("a load failure answers { success: false } instead of throwing; App.jsx call sites unchanged", () => {
  assert.match(Lazy.loadFailedText({ erpOffline: true }), /No internet/);
  assert.match(Lazy.loadFailedText(new Error("x")), /Refresh the page/);
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /import \{ createMachineJoinHandlers, PairedAutoJoin \} from "\.\.\/modules\/machine-tracker\/handlers\.js"/);
  assert.match(app, /import \{ createBomJoinPairHandlers \} from "\.\.\/modules\/bom\/index\.js"/);
  assert.doesNotMatch(app, /machineJoinHandlers\.js|bomJoinPairHandlers\.js/, "the real join code is never imported by the app shell");
});

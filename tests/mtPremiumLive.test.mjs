// 2026-12-17 (owner 16:26) — MT premium: Live pill + pull-to-refresh, "Part has arrived — you can release
// the hold". NEVER-AGAIN guards for the pure logic and the wiring (display only, nothing auto-releases).
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { liveStatusView, channelStatusToLive, setLiveStatus, getLiveStatus, subscribeLiveStatus, registerRefresher, requestRefresh } from "../src/realtime/liveStatus.js";
// pending-jobs/index.js also re-exports JSX screens; the pure rule lives in partArrived.js.
const PA = await import("../src/modules/pending-jobs/partArrived.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { owedPartLines: PA.owedPartLines, arrivedPartLines: PA.arrivedPartLines } });
const { isPartNotArrivedReason, holdPartArrived } = await import("../src/modules/machine-tracker/holdPartArrived.js");
import { HOLD_REASON_CHIPS, composeHoldReason } from "../src/modules/machine-tracker/mtUx.js";

const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// ── 1. Live pill ──
test("pill text matches the status; the local build never says Live", () => {
  assert.equal(liveStatusView({ supabase: true, status: "live", online: true }).text, "Live");
  assert.equal(liveStatusView({ supabase: true, status: "reconnecting", online: true }).text, "Reconnecting…");
  assert.equal(liveStatusView({ supabase: true, status: "live", online: false }).text, "Offline — showing saved data");
  assert.equal(liveStatusView({ supabase: true, status: "connecting", online: true }).tone, "wait");
  for (const status of ["live", "reconnecting", "connecting", "local"]) for (const online of [true, false]) {
    const v = liveStatusView({ supabase: false, status, online });
    assert.equal(v.text, "Offline mode"); assert.notEqual(v.tone, "live");
  }
  assert.equal(liveStatusView({ supabase: true, status: "live", online: true }).tone, "live");
});

test("channel statuses map to live / reconnecting; the store notifies once per change", () => {
  assert.equal(channelStatusToLive("SUBSCRIBED"), "live");
  for (const s of ["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"]) assert.equal(channelStatusToLive(s), "reconnecting");
  assert.equal(channelStatusToLive("JOINING"), null);
  let n = 0; const off = subscribeLiveStatus(() => { n++; });
  setLiveStatus("live"); setLiveStatus("live"); setLiveStatus("reconnecting"); setLiveStatus("bogus");
  off();
  assert.equal(n, 2); assert.equal(getLiveStatus(), "reconnecting");
});

test("requestRefresh runs the one registered refresher exactly once", () => {
  let n = 0; const off = registerRefresher(() => { n++; });
  assert.equal(requestRefresh("pull"), true); assert.equal(n, 1);
  off(); assert.equal(requestRefresh("pull"), false); assert.equal(n, 1);
});

test("wiring: the realtime hook reports status and registers its catch-up; subscription logic unchanged", () => {
  const rt = read("src/realtime/useRealtimeTables.js");
  assert.match(rt, /const live = channelStatusToLive\(status\); if \(live\) setLiveStatus\(live\);/);
  // #705 watcher round 1: pull-to-refresh registers the catch-up wrapped with { immediate: true }
  assert.match(rt, /const pullRefresh = pullRefreshCatchUp\(catchUp\);[^\n]*\n\s*const unregister = registerRefresher\(pullRefresh\);/);
  assert.match(rt, /if \(status === "SUBSCRIBED"\) \{/);
  assert.match(rt, /if \(status === "CHANNEL_ERROR" \|\| status === "TIMED_OUT"\) \{ hadError = true;/);
  const app = read("src/app/App.jsx");
  assert.match(app, /if \(isSupabaseEnabled\(\)\) return undefined;\n\s+const reread = \{/);
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  // installed like the compact header (useMtMotion), so MachinePage.jsx does not grow for it
  assert.doesNotMatch(mp, /LiveStatusPill|PullToRefresh|installLiveChrome/);
  const mo = read("src/modules/machine-tracker/mtMotion.js");
  assert.match(mo, /useLayoutEffect\(\(\) => installLiveChrome\(rootRef\.current\), \[rootRef\]\);/);
});

test("pull-to-refresh: passive listeners, never preventDefault, phones only, reduced motion respected", () => {
  const src = read("src/modules/machine-tracker/liveChrome.js");
  assert.doesNotMatch(src, /preventDefault/);
  assert.equal((src.match(/passive: true/g) || []).length, 4);
  assert.match(src, /const PHONE_MAX = 767;/);
  assert.match(src, /if \(!fire\) \{ if \(!s\.busy\) show\(0, false\); return; \}\n\s+s\.busy = true;/);
  // watcher on PR #700: a cancelled touch never runs the refresh
  assert.match(src, /root\.addEventListener\("touchcancel", onCancel, \{ passive: true \}\);/);
  assert.doesNotMatch(src, /addEventListener\("touchcancel", onEnd/);
  const cancel = src.slice(src.indexOf("const onCancel"), src.indexOf("\n", src.indexOf("const onCancel")));
  assert.doesNotMatch(cancel, /requestRefresh|count/);
  const css = read("src/modules/machine-tracker/mtPremiumLive.css");
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*\.mtl-ptr-spin\.is-busy \{ animation: none;/);
  assert.match(css, /@media \(min-width: 768px\) \{ \.mtl-ptr \{ display: none; \} \}/);
});

// ── 2. Part has arrived ──
test("only material / part-not-arrived reasons count; Part defective and the rest never do", () => {
  assert.equal(isPartNotArrivedReason(composeHoldReason("Material not arrived", "")), true);
  assert.equal(isPartNotArrivedReason(composeHoldReason("Material not arrived", "gearbox from vendor")), true);
  assert.equal(isPartNotArrivedReason("Gearbox part not received yet"), true);
  assert.equal(isPartNotArrivedReason("Waiting for parts"), true);
  for (const c of HOLD_REASON_CHIPS.filter((x) => x !== "Material not arrived" && x !== "Other")) assert.equal(isPartNotArrivedReason(c), false, c);
  for (const r of ["Customer to confirm voltage", "Motor noise — waiting for vendor", "Part defective — bearing noise", "", null]) assert.equal(isPartNotArrivedReason(r), false, String(r));
});

// Watcher on PR #700 (head 161dbcc): the saved reason is "<chip> — <typed note>"; a note that mentions a
// missing part must never turn another chip into a "Part has arrived" reason.
test("a typed note never turns another chip into a material reason (every chip)", () => {
  const notes = ["replacement part not arrived yet", "waiting for spare", "parts not arrived for QC", "items not received from store",
    "material not received", "awaiting parts from vendor", "spares not in stock"];
  for (const chip of HOLD_REASON_CHIPS) {
    for (const note of notes) {
      const saved = composeHoldReason(chip, note);
      const want = chip === "Material not arrived" || chip === "Other";   // Other saves the note alone (free text)
      assert.equal(isPartNotArrivedReason(saved), want, `${chip} + "${note}" → "${saved}"`);
    }
    assert.equal(isPartNotArrivedReason(composeHoldReason(chip, "")), chip === "Material not arrived", `${chip} alone`);
  }
  for (const r of ["Part defective — replacement part not arrived yet", "Part defective — waiting for spare",
    "Waiting for QC — parts not arrived for QC", "No power — items not received from store", "Worker absent — parts not arrived",
    "Part defective, new part not arrived", "part defective: spare not received", "  Waiting for QC   — waiting for parts "]) {
    assert.equal(isPartNotArrivedReason(r), false, r);
  }
  assert.equal(isPartNotArrivedReason("material not arrived"), true);
  assert.equal(isPartNotArrivedReason("Gearbox part not arrived from vendor"), true, "free-typed, no chip");
});

const iso = (h) => new Date(Date.now() - h * 3600e3).toISOString();
const M = (o = {}) => ({ id: 1, bomKey: "M-10", serialNo: "SN-1", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", holdActive: true, holdReason: "Material not arrived", holdAt: iso(5), ...o });
const job = (o = {}) => ({ id: 61, machineId: 1, itemCode: "GBX", itemName: "Gearbox", qty: 2, status: "open", kind: "owed", raisedAt: iso(30), receivedQty: 0, receipts: [], ...o });
const stock = (n) => [{ code: "GBX", name: "Gearbox", stock: n }];

test("a held machine with another chip + a part-missing note never shows the line, even with the part in stock", () => {
  for (const reason of ["Part defective — replacement part not arrived yet", "Waiting for QC — parts not arrived for QC", "No power — items not received from store"]) {
    const m = M({ holdReason: reason });
    assert.equal(holdPartArrived({ machine: m, items: [job()], machines: [m], stockItems: stock(5) }).show, false, reason);
  }
});


test("shows only when the hold is for material AND every owed part is in stock", () => {
  const m = M();
  assert.equal(holdPartArrived({ machine: m, items: [job()], machines: [m], stockItems: stock(2) }).show, true);
  assert.equal(holdPartArrived({ machine: m, items: [job()], machines: [m], stockItems: stock(1) }).show, false, "short stock");
  assert.equal(holdPartArrived({ machine: m, items: [job(), job({ id: 62, itemCode: "BRG", itemName: "Bearing" })], machines: [m], stockItems: stock(5) }).show, false, "one of two parts still missing");
  assert.equal(holdPartArrived({ machine: M({ holdReason: "Part defective" }), items: [job()], machines: [m], stockItems: stock(5) }).show, false, "other reason");
  assert.equal(holdPartArrived({ machine: M({ holdActive: false }), items: [job()], machines: [m], stockItems: stock(5) }).show, false, "not on hold");
  assert.equal(holdPartArrived({ machine: m, items: [], machines: [m], stockItems: stock(5) }).show, false, "nothing owed, nothing received");
});

test("received after the hold began counts; received before it does not", () => {
  const m = M();
  const got = job({ status: "resolved", receivedAt: iso(1), receivedQty: 2 });
  const r = holdPartArrived({ machine: m, items: [got], machines: [m], stockItems: [] });
  assert.equal(r.show, true); assert.equal(r.reason, "received");
  const old = job({ status: "resolved", receivedAt: iso(9), receivedQty: 2 });
  assert.equal(holdPartArrived({ machine: m, items: [old], machines: [m], stockItems: [] }).show, false);
});

test("the line never releases: no hold write anywhere in the component, the button opens the existing sheet behind the same gate", () => {
  const c = read("src/modules/machine-tracker/PartArrivedHoldLine.jsx") + read("src/modules/machine-tracker/holdPartArrived.js");
  assert.doesNotMatch(c, /onSetMachineHold|setMachineHold|holdActive\s*:\s*false/);
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /\{!isComplete && machine\.holdActive && canReleaseMachine\(machine\) && <PartArrivedHoldLine machine=\{machine\} items=\{items\} jobs=\{pendingHandoverItems\} pendingLog=\{pendingLog\} machines=\{machineLog\} onRelease=\{\(\) => setHoldModal\(\{ machine, release: true, reason: "", busy: false, error: "" \}\)\} \/>\}/);
  assert.match(mp, /\{canReleaseMachine\(m\) && <PartArrivedHoldLine machine=\{m\} items=\{items\} jobs=\{pendingHandoverItems\} pendingLog=\{pendingLog\} machines=\{machineLog\} big onRelease=\{\(\) => setHoldModal\(\{ machine: m, release: true, reason: "", chip: "", busy: false, error: "" \}\)\} \/>\}/);
});

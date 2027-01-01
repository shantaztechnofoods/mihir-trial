// 2027-01-01 (owner 16:08 IST) — fast Machine Tracker buttons: "कंफर्म दबाते ही हो गए ... सेव पीछे चलता रहेगा".
// Confirm closes the Accept / Finish & Transfer sheet as soon as the handler passed every check (onStarted),
// the card shows the accepted machine at once (optimistic rows), a refused save puts the old rows back, the
// signature id is read once per user, and independent follow-up saves run together. Same rows, same rules.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial" },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });

const F = await import("../src/modules/machine-tracker/fastSave.js");
const C = await import("../src/modules/machine-tracker/fastCore.js");
const { runPendingSaves: runOneByOne } = await import("../src/utils/handoverLogic.js");
const { runSaves } = await import("../src/modules/machine-tracker/fastSave.js");
const runPendingSaves = (t) => runSaves(t, runOneByOne);
const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");

const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};
const SIG = "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0L9 9'/></svg>";

// A shell whose setters keep real state (functional updates), so optimistic apply + rollback can be read back.
function statefulShell({ handovers, machineLog, over = {} }) {
  const st = { handovers, machineLog, items: [], seen: { handovers: [], machines: [] }, audit: [] };
  const upd = (key, seenKey) => (fn) => { st[key] = typeof fn === "function" ? fn(st[key]) : fn; if (seenKey) st.seen[seenKey].push(st[key]); };
  const shell = {
    allUsers: [], attachments: [], authCanDo: () => true, bomDefs: {}, currentUser: { id: "u-elec", role: "Admin", username: "elec", fullName: "Elec Head" },
    flashSaveError: () => {}, handovers, items: {}, logAudit: (e) => st.audit.push(e), machineLog, notSaved: () => {}, pendingHandoverItems: [],
    rackSlotReservationRef: { current: null }, releaseBusyRef: { current: new Set() }, rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {},
    setAttachments: () => {}, setBomOpenRequest: () => {}, setChecklistResponses: () => {}, setDeptRatings: () => {},
    setHandovers: upd("handovers", "handovers"), setMachineLog: upd("machineLog", "machines"), setPendingHandoverItems: upd("items"),
    settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() }, inFlightRef: { current: null },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), st };
}
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [], pendingHandoverId: 11, ...o });
const handover = (o = {}) => ({ id: 11, machineId: 7, bomKey: "M-10", serialNo: "SN-7", status: "pending", fromDepartment: "Mechanical", toDepartment: "Electrical", sentBy: "u-mech", sentAt: new Date().toISOString(), acceptTimeoutMinutes: 120, ...o });

test("saving store: begin / end drive the pill list", () => {
  const s = C.makeSavingStore(); let n = 0; s.subscribe(() => { n += 1; });
  const end = s.begin("accept:1", "Saving M-10…");
  assert.deepEqual(s.list(), ["Saving M-10…"]); assert.equal(s.has("accept:1"), true);
  end(); end();
  assert.deepEqual(s.list(), []); assert.equal(n, 2, "a second end() changes nothing");
});

test("signature id cache: one read per user; a failed / empty read is asked again; remember() follows a new save", async () => {
  let reads = 0; let answer = { success: true, signature: { id: "sig-1" } };
  const c = F.makeSigIdCache(async () => { reads += 1; return answer; });
  assert.equal(await c.get("u1"), "sig-1"); assert.equal(await c.get("u1"), "sig-1"); assert.equal(reads, 1);
  answer = { success: false, error: "offline" };
  assert.equal(await c.get("u2"), null); assert.equal(await c.get("u2"), null); assert.equal(reads, 3, "a failed read is not kept");
  c.remember("u1", "sig-9"); assert.equal(await c.get("u1"), "sig-9"); assert.equal(reads, 3);
  let t = 0; const d = F.makeSigIdCache(async () => { reads += 1; return { success: true, signature: { id: "x" } }; }, { ttlMs: 10, now: () => t });
  await d.get("u"); t = 50; await d.get("u"); assert.equal(reads, 5, "expires after ttl");
});

test("runPendingSaves together: every task starts before any finishes; failed tasks come back in their own order", async () => {
  const started = []; const gates = [];
  const task = (k, ok) => ({ kind: "job", label: k, run: () => { started.push(k); return new Promise((r) => gates.push(() => r(ok ? { success: true } : { success: false, error: `no ${k}` }))); } });
  const tasks = [task("a", false), task("b", true), task("c", false), { run: () => { throw new Error("x"); }, label: "d" }, null]; tasks.together = true;
  const p = runPendingSaves(tasks);
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(started, ["a", "b", "c"], "all started at once");
  gates.reverse().forEach((g) => g());
  const out = await p;
  assert.equal(out.ok, false);
  assert.deepEqual(out.failed.map((f) => [f.label, f.error]), [["a", "no a"], ["c", "no c"], ["d", "x"]]);
  const none = []; none.together = true; assert.deepEqual(await runPendingSaves(none), { ok: true, failed: [] });
});

test("optimistic accept rows + rollback: only the optimistic copy is put back", () => {
  const ho = handover(); const m = machine();
  const o = F.optimisticAcceptRows(ho, m, { acceptedBy: "u", acceptedByName: "Elec", signatureSvg: SIG, team: null, nowIso: "2027-01-01T10:00:00.000Z" });
  assert.equal(o.handover.status, "accepted"); assert.equal(o.machine.currentDepartment, "Electrical"); assert.equal(o.machine.pendingHandoverId, null);
  assert.deepEqual(F.rollbackAcceptHandovers([o.handover], ho), [ho]);
  assert.deepEqual(F.rollbackAcceptMachines([o.machine], m, 11), [m]);
  const server = { ...ho, status: "accepted" };   // a newer server row is never overwritten
  assert.deepEqual(F.rollbackAcceptHandovers([server], ho), [server]);
  assert.deepEqual(F.rollbackAcceptMachines([{ ...m, stage: "Electrical" }], m, 11), [{ ...m, stage: "Electrical" }]);
});

test("fast Accept: onStarted fires after the checks, the card is accepted before the save answers, then the server rows", async () => {
  mem.clear();
  const ho = handover(); const m = machine();
  localStorage.setItem("erp_handovers", JSON.stringify([ho]));
  localStorage.setItem("erp_machines", JSON.stringify([m]));
  const { h, st } = statefulShell({ handovers: [ho], machineLog: [m] });
  let startedAt = -1;
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG, pendingItemsToRaise: [{ description: "Fix belt", saved: true }, { description: "Tighten bolt", saved: true }],
    onStarted: () => { startedAt = st.seen.handovers.length; } }));
  assert.equal(r.success, true, String(r.error || ""));
  assert.equal(startedAt, 1, "onStarted right after the optimistic hand-over row");
  assert.equal(st.seen.handovers[0][0].status, "accepted"); assert.equal(st.seen.handovers[0][0].optimistic, true);
  assert.equal(st.seen.machines[0][0].currentDepartment, "Electrical", "the card moved before the save answered");
  assert.equal(st.handovers[0].optimistic, undefined, "the saved row replaced the optimistic copy");
  assert.equal(st.machineLog[0].currentDepartment, "Electrical");
  assert.equal(st.items.length, 2, "both pending jobs saved (together)");
  assert.equal(r.raisedJobs, 2);
  assert.ok(st.audit.some((a) => a.type === "handover_accepted"), "same audit event");
  assert.ok(st.audit.some((a) => a.type === "department_rated"), "rating saved as before");
});

test("fast Accept refused by the save: the card goes back exactly as it was", async () => {
  mem.clear();
  const ho = handover(); const m = machine();
  localStorage.setItem("erp_handovers", JSON.stringify([{ ...ho, status: "accepted" }]));   // another device accepted it first
  localStorage.setItem("erp_machines", JSON.stringify([m]));
  const { h, st } = statefulShell({ handovers: [ho], machineLog: [m] });
  let started = 0;
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG, onStarted: () => { started += 1; } }));
  assert.equal(r.success, false);
  assert.equal(started, 1);
  assert.deepEqual(st.handovers, [ho], "hand-over rolled back");
  assert.deepEqual(st.machineLog, [m], "machine rolled back");
});

test("a refusal before any write never closes the sheet (onStarted not called) and writes nothing", async () => {
  mem.clear();
  const ho = handover(); const m = machine({ holdActive: true });
  const { h, st } = statefulShell({ handovers: [ho], machineLog: [m] });
  let started = 0;
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG, onStarted: () => { started += 1; } }));
  assert.equal(r.success, false); assert.match(r.error, /ON HOLD/);
  const r2 = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: null, onStarted: () => { started += 1; } }));
  assert.equal(r2.success, false);
  assert.equal(started, 0); assert.equal(st.seen.handovers.length, 0); assert.equal(st.seen.machines.length, 0);
});

test("without onStarted the Accept is exactly the old path (no optimistic copy)", async () => {
  mem.clear();
  const ho = handover(); const m = machine();
  localStorage.setItem("erp_handovers", JSON.stringify([ho]));
  localStorage.setItem("erp_machines", JSON.stringify([m]));
  const { h, st } = statefulShell({ handovers: [ho], machineLog: [m] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.equal(r.success, true, String(r.error || ""));
  assert.ok(st.seen.handovers.every((list) => !list[0].optimistic));
});

test("fast Finish & Transfer: onStarted after the checks; a held machine is refused without it", async () => {
  mem.clear();
  const m = machine({ pendingHandoverId: null, stage: "Mechanical" });
  localStorage.setItem("erp_machines", JSON.stringify([m]));
  localStorage.setItem("erp_handovers", "[]");
  const { h, st } = statefulShell({ handovers: [], machineLog: [m] });
  let started = 0;
  const r = await quiet(() => h.handleFinishTransfer({ machineId: 7, fromDepartment: "Mechanical", toDepartment: "Electrical", expectedDurationMinutes: 0, actualDurationMinutes: 5,
    owedItems: [{ description: "Paint", saved: true }, { description: "Label", saved: true }], sendKey: "k1", onStarted: () => { started += 1; } }));
  assert.equal(r.success, true, String(r.error || ""));
  assert.equal(started, 1);
  assert.equal(st.items.length, 2, "both owed jobs saved (together)");
  assert.ok(st.audit.some((a) => a.type === "handover_sent"));
  const held = machine({ id: 8, pendingHandoverId: null, holdActive: true });
  const { h: h2 } = statefulShell({ handovers: [], machineLog: [held] });
  let s2 = 0;
  const r2 = await quiet(() => h2.handleFinishTransfer({ machineId: 8, fromDepartment: "Mechanical", toDepartment: "Electrical", onStarted: () => { s2 += 1; } }));
  assert.equal(r2.success, false); assert.equal(s2, 0);
});

test("makeFastSheet: closes once, shows the pill until settle()", () => {
  let closes = 0;
  const sheet = C.makeFastSheet({ key: "accept:5", label: "Saving M-10…", close: () => { closes += 1; } });
  assert.equal(sheet.closed, false);
  sheet.onStarted(); sheet.onStarted();
  assert.equal(closes, 1); assert.equal(sheet.closed, true);
  assert.deepEqual(C.mtSaving.list(), ["Saving M-10…"]);
  sheet.settle(); sheet.settle();
  assert.deepEqual(C.mtSaving.list(), []);
});

function deps(over = {}) {
  const log = [];
  const toast = { success: (m, o) => log.push(["success", m, o]), error: (m, o) => log.push(["error", m, o]), dismiss: (id) => log.push(["dismiss", id]) };
  globalThis.requestAnimationFrame = (fn) => fn();
  return { log, toast, d: { writeTeamMemory: (...a) => log.push(["team", ...a]), clearDraft: (_s, kind, id) => log.push(["clear", kind, id]),
    appreciate: (_r, o) => log.push(["appreciate", o.kind]), currentUser: { id: "u" }, failText: (r) => (r && r.error) || "failed", showToast: () => {},
    finishVerb: ({ bomKey, toDepartment }) => `${bomKey} sent to ${toDepartment}`, onUpload: () => {},
    reopen: (...a) => log.push(["reopen", ...a]), savePhoto: async () => { log.push(["photo"]); return { success: true }; }, offerRetry: (_r, verb) => log.push(["retry", verb]), ...over } };
}
const flush = () => new Promise((r) => setTimeout(r, 5));

test("fastAcceptAnswer: success clears the draft + same toast; failure keeps it and 'Try again' reopens (half-saved → the accepted hand-over)", async () => {
  const ho = handover();
  let { log, d, toast } = deps();
  assert.equal(F.fastAcceptAnswer({ success: true, raisedJobs: 2 }, { handover: ho, acceptTeamMembers: ["A", ""] }, d, toast), "saved");
  await flush();
  assert.deepEqual(log.map((x) => x[0]), ["team", "clear", "appreciate", "success"]);
  assert.match(log[3][2].description, /Accepted into Electrical · S\/N SN-7 · 2 pending items raised/);
  ({ log, d, toast } = deps());
  assert.equal(F.fastAcceptAnswer({ success: false, error: "No permission." }, { handover: ho }, d, toast), "failed");
  assert.equal(log.length, 1); assert.equal(log[0][0], "error"); assert.match(log[0][2].description, /No permission\. Your entries are kept\./);
  assert.equal(log[0][2].action.label, "Try again");
  log[0][2].action.onClick();
  assert.deepEqual(log.slice(1).map((x) => x[0]), ["dismiss", "reopen"]); assert.equal(log[2][1], ho);
  ({ log, d, toast } = deps());
  const accepted = { ...ho, status: "accepted" };
  F.fastAcceptAnswer({ success: false, halfAccepted: true, handover: accepted, error: "press Accept again" }, { handover: ho }, d, toast);
  log[0][2].action.onClick(); assert.equal(log[2][1], accepted, "half-saved accept reopens on the accepted hand-over");
});

test("fastFinishAnswer: failure reopens with the SAME send key; partial → retry toast with the same words; success clears the draft", async () => {
  const m = machine({ pendingHandoverId: null });
  let { log, d, toast } = deps();
  assert.equal(F.fastFinishAnswer({ success: false, error: "offline" }, { machine: m, fromDepartment: "Mechanical", toDepartment: "Electrical", sendKey: "k9" }, d, toast), "failed");
  log[0][2].action.onClick(); assert.deepEqual(log[2], ["reopen", m, "k9"]);
  ({ log, d, toast } = deps());
  assert.equal(F.fastFinishAnswer({ success: true, handover: { id: 3 }, failedSaves: [{ label: "Paint" }] }, { machine: m, fromDepartment: "Mechanical", toDepartment: "Electrical", photo: {} }, d, toast), "partial");
  assert.deepEqual(log.map((x) => x[0]), ["photo", "retry"], "draft kept for the retry");
  assert.equal(log[1][1], "M-10 sent to Electrical");
  ({ log, d, toast } = deps());
  assert.equal(F.fastFinishAnswer({ success: true, handover: { id: 3 } }, { machine: m, fromDepartment: "Mechanical", toDepartment: "Electrical", expectedDurationMinutes: 60, overrunMinutes: 0 }, d, toast), "saved");
  await flush();
  assert.deepEqual(log.map((x) => x[0]), ["clear", "appreciate", "success"]);
  assert.equal(log[2][1], "M-10 sent to Electrical");
  ({ log, d, toast } = deps());
  F.fastFinishAnswer({ success: true, handover: { id: 4 } }, { machine: machine({ rackSlot: "M-10-1#2", stage: "Assembly" }), fromDepartment: "Assembly", toDepartment: "Mechanical" }, d, toast);
  await flush();
  assert.match(log[2][1], /Assembled · Ready/, "a rack machine goes back on its rack (same words as the sheet path)");
});

test("runPendingSaves: a list marked together runs at once; unmarked stays one by one", async () => {
  const order = [];
  const t = (k, ms) => ({ run: () => new Promise((r) => setTimeout(() => { order.push(k); r({ success: true }); }, ms)) });
  await runPendingSaves([t("slow", 20), t("fast", 1)]);
  assert.deepEqual(order, ["slow", "fast"]);
  order.length = 0;
  const list = [t("slow", 20), t("fast", 1)]; list.together = true;
  await runPendingSaves(list);
  assert.deepEqual(order, ["fast", "slow"]);
});

test("wiring: Ready is never fast, drafts are kept until the save answers, the pill is shown, old texts kept", () => {
  const src = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(src, /const fastAcceptSheet = \(handover\) => \(handover\.toDepartment !== "Ready" \? makeFastSheet\(/);
  assert.match(src, /close: \(\) => \{ draftOutcomeRef\.current\.accept\.failed = true; setAcceptModal\(null\);/);
  assert.match(src, /close: \(\) => \{ draftOutcomeRef\.current\.finish\.failed = true; setFinishModal\(null\); setTransferBusy\(false\);/);
  assert.match(src, /signatureSvg: sigSvg, onStarted: fast \? fast\.onStarted : null \}\);/);
  assert.match(src, /sendKey, onStarted: fast\.onStarted,/);
  assert.match(src, /if \(fast && fast\.closed\) \{ fast\.settle\(\); loadFast\(\)\.then\(\(m\) => m\.fastAcceptAnswer\(/);
  assert.match(src, /if \(fast\.closed\) \{ fast\.settle\(\); loadFast\(\)\.then\(\(m\) => m\.fastFinishAnswer\(/);
  assert.match(src, /setTransferBusy\(false\); fast\.settle\(\);/, "the pill never stays after a throw");
  assert.match(src, /<MtSavingPill \/>/);
  assert.match(src, /prefetchOnIdle\(\(\) => import\("\.\/takeFromRack\.js"\)\)/);
  assert.match(src, /prefetchOnIdle\(loadFast\)/);
  const hs = readSrc("src/modules/machine-tracker/handlers.js");
  assert.match(hs, /const storedSigId = await loadFast\(\)\.then\(\(f\) => f\.mtSigIdCache\.get\(currentUser\.id\), \(\) => getMySignature\(currentUser\.id\)/, "chunk not loadable → the old read");
  assert.match(hs, /f\.startOptimisticAccept\(\{[^\n]*\}\), \(\) => null\) : null;/, "chunk not loadable → no optimistic copy, old waiting sheet");
  assert.match(hs, /followUps\.together = !res\.adopted;/);
  assert.match(hs, /const saveAcceptExtras = async \(together = !resumeAccept\) =>/);
  assert.match(hs, /if \(!accRes\.success\) \{ if \(undoFast\) undoFast\(\); return accRes; \}/);
  assert.match(hs, /await saveAcceptExtras\(\);/);
  assert.match(hs, /const saved = await runPendingSaves\(followUps\);/); assert.match(hs, /const runPendingSaves = \(t\) => \(t && t\.together \? loadFast\(\)\.then\(\(f\) => f\.runSaves\(t, runPendingSavesOneByOne\)/);
});

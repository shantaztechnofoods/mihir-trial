// 2026-12-07 — fix/mt-outward-guards: five pure safety guards from the
// Outward · BOM · Machine Tracker hunt (/hunt/outward-bom-mt.md). Each test
// reproduces the failure: it fails on main (before this branch) and passes here.
//   1 (finding 1) BOM issue: the outward_log save is awaited + retried; the drawer stays open on failure
//   2 (finding 3) a machine pointing at a CANCELLED hand-over is unlinked by the auto-repair
//   3 (finding 5) the Ready accept re-reads the machine and refuses without a Trial Certificate
//   4 (finding 8) a second acceptor (resume path) only finishes the machine move
//   5 (finding 9) handleCreateMachine never swaps the picked rack unit
// 2026-12-09 — fix/mt-safety-guards-2026-12-09 (owner: "nothing should break"):
//   6 a stale sending department is refused at Finish & Transfer and at Accept
//   7 the Finish double-tap lock is not freed by a timer while a slow create runs
//   8 source patterns: no plain setMachineLog(<list>) and no raw machineId === in the MT folders
process.env.TZ = "America/New_York";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc, srcFiles } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };

let SB = false;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => SB, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });

// Store stubs: the real stores (a separate instance), with the database calls
// these tests drive replaced by controllable fakes.
const outwardUrl = new URL("../src/stores/outwardStore.js", import.meta.url).href;
const machinesUrl = new URL("../src/stores/machinesStore.js", import.meta.url).href;
const realOutward = await import(`${outwardUrl}?real`);
const realMachines = await import(`${machinesUrl}?real`);
const handoverUrl = new URL("../src/stores/handoverStore.js", import.meta.url).href;
const realHandover = await import(`${handoverUrl}?real`);
const fake = { create: null, createOutward: null, findOutward: null, lock: null, moveLock: null, append: null, accept: null };
mock.module(outwardUrl, { namedExports: { ...realOutward,
  createOutward: (e) => (fake.createOutward ? fake.createOutward(e) : realOutward.createOutward(e)),
  findOutwardRow: (e) => (fake.findOutward ? fake.findOutward(e) : realOutward.findOutwardRow(e)) } });
mock.module(machinesUrl, { namedExports: { ...realMachines,
  fetchMachineLockStateWithCertificate: async (id) => (fake.lock ? fake.lock(id, { withCertificate: true }) : null),
  fetchMachineLockState: async (id) => (fake.moveLock ? fake.moveLock(id) : realMachines.fetchMachineLockState(id)),
  appendMachineHistory: async (id, a) => (fake.append ? fake.append(id, a) : realMachines.appendMachineHistory(id, a)) } });
mock.module(handoverUrl, { namedExports: { ...realHandover,
  createHandover: async (h) => (fake.create ? fake.create(h) : realHandover.createHandover(h)),
  acceptHandover: async (id, a) => (fake.accept ? fake.accept(id, a) : realHandover.acceptHandover(id, a)) } });

// A fake outward_log table: insert(entry, { loseReply }) commits the row; with
// loseReply the caller gets a network error although the row IS saved.
function fakeOutwardTable() {
  const rows = [];
  let loseNext = 0, refuseNext = 0;
  return {
    rows, inserts: () => rows.length,
    loseReplies: (n) => { loseNext = n; }, refuse: (n) => { refuseNext = n; },
    create: async (e) => {
      if (refuseNext > 0) { refuseNext--; return { success: false, error: "Failed to fetch" }; }
      rows.push({ ...e });
      if (loseNext > 0) { loseNext--; return { success: false, error: "Failed to fetch" }; }
      return { success: true, entry: e };
    },
    find: async (e) => ({ success: true, found: rows.find((r) => String(r.id) === String(e.id) && r.ref === e.ref && r.type === e.type) || null }),
  };
}
const useTable = (t) => { fake.createOutward = t.create; fake.findOutward = t.find; };
const dropTable = () => { fake.createOutward = null; fake.findOutward = null; };

const { createOutwardHandlers } = await import("../src/modules/outward/handlers.js");
const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");
const G = await import("../src/modules/machine-tracker/mtGuards.js").catch(() => ({}));

const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};
const allow = () => true;
const SIG = "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0L9 9'/></svg>";

function outwardHandlers(over = {}) {
  const state = { audit: [], flashed: [], outward: [] };
  const h = createOutwardHandlers({
    authCanDo: allow, currentUser: { id: "u-store", role: "Store Manager" }, flashSaveError: (t, m) => state.flashed.push(`${t}: ${m}`),
    handleUpdateStock: () => ({ success: true }), handovers: [], items: {}, logAudit: (e) => state.audit.push(e), machineLog: [], notSaved: () => {},
    outwardLog: [], pendingLog: [], rackSlotReservationRef: { current: null }, reconcileItems: () => {}, saveFailed: () => {}, setItems: () => {},
    setMachineLog: () => {}, setOutwardLog: (fn) => { state.outward = fn(state.outward); }, setPendingHandoverItems: () => {}, setPendingLog: () => {},
    ...over,
  });
  return { h, state };
}
function mtHandlers(over = {}) {
  const state = { audit: [], ratings: [], jobs: [], checklists: [], machineLog: over.machineLog || [] };
  const shell = {
    allUsers: [], attachments: [], authCanDo: allow, bomDefs: {}, currentUser: { id: "u-admin", role: "Admin", username: "admin" },
    flashSaveError: () => {}, handovers: [], items: {}, logAudit: (e) => state.audit.push(e),
    machineLog: [], notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: false },
    rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: () => {},
    setChecklistResponses: (fn) => { state.checklists = fn(state.checklists); }, setDeptRatings: (fn) => { state.ratings = fn(state.ratings); },
    setHandovers: () => {}, setMachineLog: (fn) => { state.machineLog = typeof fn === "function" ? fn(state.machineLog) : fn; },
    setPendingHandoverItems: (fn) => { state.jobs = fn(state.jobs); },
    settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), state };
}
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Trial", currentDepartment: "Trial", status: "active", history: [], ...o });
const handover = (o = {}) => ({ id: 11, machineId: 7, bomKey: "M-10", serialNo: "SN-7", status: "pending", fromDepartment: "Trial", toDepartment: "Ready", sentBy: "u-trial", sentAt: new Date().toISOString(), acceptTimeoutMinutes: 120, ...o });
const bomEntry = () => ({ id: 555, type: "bom", date: "07-12-2026", ref: "SRM-20", label: "SRM 20", units: 1, items: [{ code: "MOTOR", name: "Motor", issueQty: 1 }], serialNo: "X1" });

// ═════════════════════════════════════════════════════════════════════════
// 1 — finding 1: the outward row of a BOM issue is awaited and retried
// ═════════════════════════════════════════════════════════════════════════
test("finding 1: the outward save is retried and its answer is returned (weak wifi: 2 refusals, then saved)", async () => {
  SB = true;
  const t = fakeOutwardTable(); t.refuse(2); useTable(t);
  try {
    const { h, state } = outwardHandlers();
    const res = await quiet(async () => await h.handleAddOutward(bomEntry(), []));
    assert.ok(res, "handleAddOutward returns the save answer (main returned nothing: fire-and-forget)");
    assert.equal(res.success, true);
    assert.equal(t.inserts(), 1, "exactly one outward row");
    assert.equal(state.outward.length, 1, "one local row, never one per try");
    assert.equal(state.audit.filter((a) => a.type === "outward_bom").length, 1, "one audit entry");
  } finally { SB = false; dropTable(); }
});

test("finding 1: the first insert SAVES but its reply is lost — the retry adopts it: exactly one row", async () => {
  SB = true;
  const t = fakeOutwardTable(); t.loseReplies(1); useTable(t);
  try {
    const { h } = outwardHandlers();
    const res = await quiet(async () => await h.handleAddOutward(bomEntry(), []));
    assert.equal(res.success, true, "the retry found the committed row");
    assert.equal(t.inserts(), 1, "no double insert");
  } finally { SB = false; dropTable(); }
});

test("finding 1: every try fails → 'Not saved' with a Retry; the drawer's Retry after a lost reply never double-inserts", async () => {
  SB = true;
  // try 1 commits but its reply is lost; the look-ups of tries 2 and 3 fail too.
  const t = fakeOutwardTable(); t.loseReplies(1);
  let findDown = true;
  fake.createOutward = t.create;
  fake.findOutward = async (e) => (findDown ? { success: false, error: "Failed to fetch" } : t.find(e));
  try {
    const { h, state } = outwardHandlers();
    const res = await quiet(async () => await h.handleAddOutward(bomEntry(), []));
    assert.equal(res && res.success, false, "a lost outward row is reported back, not only toasted");
    assert.equal(typeof res.retry, "function");
    assert.equal(t.inserts(), 1, "a failed look-up never inserts blindly");
    findDown = false;
    const again = await quiet(() => res.retry());
    assert.equal(again.success, true);
    assert.equal(t.inserts(), 1, "Retry adopted the committed row: exactly one row");
    assert.equal(state.outward.length, 1, "Retry adds no second local row");
    assert.equal(state.audit.filter((a) => a.type === "outward_bom").length, 1, "Retry writes no second audit entry");
    // A Retry after a plain refusal inserts the row (once).
    const t2 = fakeOutwardTable(); t2.refuse(3); useTable(t2);
    const r2 = await quiet(async () => await h.handleAddOutward({ ...bomEntry(), id: 556 }, []));
    assert.equal(r2.success, false);
    const r2b = await quiet(() => r2.retry());
    assert.equal(r2b.success, true);
    assert.equal(t2.inserts(), 1);
  } finally { SB = false; dropTable(); }
});

test("finding 1: local mode answers at once (no change in timing for a valid issue)", () => {
  const { h } = outwardHandlers();
  const res = h.handleAddOutward(bomEntry(), []);
  assert.deepEqual(res, { success: true });
});

test("finding 1: BOMDrawer waits for the outward answer and stays open with 'Not saved — retry'", () => {
  const D = readSrc("src/modules/bom/BOMDrawer.jsx");
  // 2026-12-21 (116): the payload is built once (issuePayload); the atomic save's answer is tracked the same way.
  assert.match(D, /outwardSave\.track\(onIssue\(issuePayload\)\)/, "the issue answer is tracked");
  assert.match(D, /onSaved: \(saved\) => outwardSave\.track\(saved\)/, "the atomic issue answer is tracked too");
  assert.doesNotMatch(D, /machineId: createdMachine \? createdMachine\.id : null \}\);\s*\n\s*onClose\(\);/, "the drawer no longer closes before the save answers");
  assert.match(D, /\{outwardSave\.alert\}/);
  const S = readSrc("src/modules/bom/OutwardSaveGuard.jsx");
  assert.match(S, /Not saved — retry/);
  const O = readSrc("src/modules/outward/OutwardPage.jsx");
  assert.match(O, /const outwardSaved = onAddOutward\(entry, data\.pending, preSaved\);/);
  assert.match(O, /return outwardSaved;/);
  // The stock moves still run before the outward row (order unchanged).
  assert.ok(D.indexOf("const results = await Promise.all(moves.map") < D.indexOf("outwardSave.track(onIssue("));
});

// ═════════════════════════════════════════════════════════════════════════
// 2 — finding 3: a machine pointing at a CANCELLED hand-over is unlinked
// ═════════════════════════════════════════════════════════════════════════
test("finding 3: findStuckCancelled finds a machine linked to a cancelled hand-over (old enough), not a pending or fresh one", () => {
  assert.equal(typeof G.findStuckCancelled, "function", "the repair finder exists");
  const now = Date.parse("2026-12-07T10:00:00Z");
  const m = machine({ stage: "Electrical", pendingHandoverId: 11 });
  const old = handover({ status: "cancelled", fromDepartment: "Electrical", toDepartment: "Trial", cancelledAt: "2026-12-07T09:50:00Z" });
  assert.equal(G.findStuckCancelled([m], [old], now).length, 1);
  assert.equal(G.findStuckCancelled([m], [{ ...old, cancelledAt: "2026-12-07T09:59:50Z" }], now).length, 0, "a realtime update may still be on its way");
  assert.equal(G.findStuckCancelled([m], [{ ...old, status: "pending" }], now).length, 0);
  assert.equal(G.findStuckCancelled([m], [{ ...old, status: "accepted" }], now).length, 0, "accepted ones are the stuck-accept repair's job");
  assert.equal(G.findStuckCancelled([{ ...m, pendingHandoverId: null }], [old], now).length, 0);
});

test("finding 3: the repair unlinks the machine only after a fresh read confirms both halves", async () => {
  const m = machine({ stage: "Electrical", pendingHandoverId: 11, history: [{ stage: "Electrical", note: "x" }] });
  const h = handover({ status: "cancelled", fromDepartment: "Electrical", toDepartment: "Trial" });
  const writes = [];
  const write = async (id, args) => { writes.push({ id, args }); return { success: true }; };
  const note = { date: "07-12-2026", text: "Unlinked" };
  const r = await G.repairCancelledLink({ machine: m, handover: h, readLock: async () => ({ pendingHandoverId: 11, stage: "Electrical" }), readHandover: async () => ({ ...h }), write, note });
  assert.equal(r.success, true);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0].args.updates, { pendingHandoverId: null });
  assert.equal(writes[0].args.expectedStage, "Electrical", "compare-and-set on the stage just read");
  // The database says otherwise → nothing is written.
  for (const [lock, fresh] of [[{ pendingHandoverId: null, stage: "Electrical" }, { ...h }], [{ pendingHandoverId: 11, stage: "Electrical" }, { ...h, status: "pending" }], [null, { ...h }]]) {
    const s = await G.repairCancelledLink({ machine: m, handover: h, readLock: async () => lock, readHandover: async () => fresh, write, note });
    assert.ok(s.skipped, "skipped");
  }
  assert.equal(writes.length, 1);
});

test("finding 3: the Machine Tracker handlers expose the repair and App.jsx runs it from the stuck-repair effect", () => {
  const { h } = mtHandlers();
  assert.equal(typeof h.repairCancelledHandoverLink, "function");
  const A = readSrc("src/app/App.jsx");
  assert.match(A, /findStuckCancelled\(machineLog, handovers, now\)/);
  assert.match(A, /repairStuckCancelRef\.current = repairCancelledHandoverLink;/);
  // Who repairs: an admin, or a Machines writer scoped to the sending department.
  const user = { id: "u-el", role: "dept_staff", departments: ["Electrical"] };
  const can = (mod, act) => mod === "machines" && act === "finishTransfer";
  assert.equal(G.mayRepairCancelledLink(user, handover({ fromDepartment: "Electrical" }), can), true);
  assert.equal(G.mayRepairCancelledLink(user, handover({ fromDepartment: "Mechanical" }), can), false);
  assert.equal(G.mayRepairCancelledLink(user, handover({ fromDepartment: "Electrical" }), () => false), false);
});

// ═════════════════════════════════════════════════════════════════════════
// 3 — finding 5: Ready needs the Trial Certificate on the machine
// ═════════════════════════════════════════════════════════════════════════
test("finding 5: accepting a Trial → Ready hand-over is refused when the machine has no Trial Certificate (local mode)", async () => {
  localStorage.setItem("erp_handovers", JSON.stringify([handover()]));   // the local hand-over store
  const { h, state } = mtHandlers({ machineLog: [machine({ trialCertificate: null })], handovers: [handover()] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  localStorage.removeItem("erp_handovers");
  assert.equal(r.success, false, "main accepted it: Ready with no certificate");
  assert.match(r.error, /Trial Certificate/);
  assert.equal(state.machineLog.length, 1);
  assert.notEqual(state.machineLog[0].stage, "Ready");
});

test("finding 5: Supabase mode re-reads the machine's certificate; missing or unreadable → refused, present → accepted", async () => {
  SB = true;
  // Fake hand-over accept + machine row (063 compare-and-set on stage).
  const accepts = [];
  const db = { stage: "Trial", pendingHandoverId: 11 };
  fake.accept = async (id, a) => { accepts.push(id); return { success: true, handover: { ...handover(), status: "accepted", acceptedBy: a.acceptedBy, acceptedByName: a.acceptedByName, acceptedAt: new Date().toISOString() } }; };
  fake.moveLock = async () => ({ pendingHandoverId: db.pendingHandoverId, stage: db.stage, status: "active" });
  fake.append = async (id, a) => {
    if (a.expectedStage && a.expectedStage !== db.stage) return { success: false, stale: true, error: "stale" };
    db.stage = a.updates.stage; db.pendingHandoverId = null; return { success: true };
  };
  try {
    // The screen thinks the certificate is there; the database row has none.
    fake.lock = async (id, opts) => ({ pendingHandoverId: 11, stage: "Trial", status: "active", ...(opts && opts.withCertificate ? { trialCertificate: null } : {}) });
    const { h } = mtHandlers({ machineLog: [machine({ trialCertificate: { result: "pass" } })], handovers: [handover()] });
    const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
    assert.equal(r.success, false);
    assert.equal(r.error, G.READY_NO_CERT_MSG);
    fake.lock = async () => null;
    const u = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
    assert.equal(u.success, false);
    assert.equal(u.error, G.READY_CERT_UNREAD_MSG);
    assert.equal(accepts.length, 0, "nothing was written while the certificate was missing / unread");
    // The database row HAS the certificate → accepted into Ready.
    fake.lock = async () => ({ pendingHandoverId: 11, stage: "Trial", status: "active", trialCertificate: { result: "pass", by: "Trial" } });
    const { h: h2, state } = mtHandlers({ machineLog: [machine({ trialCertificate: null })], handovers: [handover()] });
    const ok = await quiet(() => h2.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
    assert.equal(ok.success, true, ok.error);
    assert.equal(accepts.length, 1, "the hand-over was accepted");
    assert.equal(db.stage, "Ready", "the machine moved to Ready in the database");
    assert.equal(state.machineLog[0].stage, "Ready");
    assert.equal(state.machineLog[0].status, "completed");
  } finally { SB = false; fake.lock = null; fake.accept = null; fake.moveLock = null; fake.append = null; }
});

test("finding 5: a machine WITH its certificate is accepted into Ready as before (local mode)", async () => {
  localStorage.setItem("erp_handovers", JSON.stringify([handover()]));   // the local hand-over store
  const { h, state } = mtHandlers({ machineLog: [machine({ trialCertificate: { result: "pass", by: "Trial" } })], handovers: [handover()] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  localStorage.removeItem("erp_handovers");
  assert.equal(r.success, true, r.error);
  assert.equal(state.machineLog[0].stage, "Ready");
});

// ═════════════════════════════════════════════════════════════════════════
// 4 — finding 8: a second acceptor only finishes the machine move
// ═════════════════════════════════════════════════════════════════════════
test("finding 8: B pressing Accept on a hand-over A already accepted moves the machine but saves no second rating, checklist or jobs", async () => {
  const accepted = handover({ fromDepartment: "Mechanical", toDepartment: "Electrical", status: "accepted", acceptedBy: "u-A", acceptedByName: "Amit", acceptedAt: new Date().toISOString() });
  const m = machine({ stage: "Mechanical", currentDepartment: "Mechanical", pendingHandoverId: 11 });
  const { h, state } = mtHandlers({ machineLog: [m], handovers: [accepted], currentUser: { id: "u-B", role: "Admin", username: "bhavesh", fullName: "Bhavesh" } });
  const tpl = { id: "t1", name: "Before Receive", items: [{ id: "i1", label: "Panel closed" }] };
  const r = await quiet(() => h.handleAcceptHandover({
    handoverId: 11, signatureSvg: SIG,
    pendingItemsToRaise: [{ description: "Loose wire" }],
    checklistTemplate: tpl, checklistAnswers: [{ itemId: "i1", label: "Panel closed", checked: false, reason: "open" }],
  }));
  assert.equal(r.success, true, r.error);
  assert.equal(state.machineLog[0].stage, "Electrical", "the machine move is finished");
  assert.equal(state.ratings.length, 0, "no second department rating (main saved one)");
  assert.equal(state.jobs.length, 0, "no second set of jobs");
  assert.equal(state.checklists.length, 0, "no second checklist");
  const last = state.machineLog[0].history.at(-1);
  assert.match(last.note, /by Amit/, "history keeps the real acceptor");
  assert.match(r.message || "", /Already accepted by Amit/);
});

test("finding 8: the acceptor's own 'Accept again' still saves the extras (unchanged)", async () => {
  const accepted = handover({ fromDepartment: "Mechanical", toDepartment: "Electrical", status: "accepted", acceptedBy: "u-A", acceptedByName: "Amit", acceptedAt: new Date().toISOString() });
  const m = machine({ stage: "Mechanical", currentDepartment: "Mechanical", pendingHandoverId: 11 });
  const { h, state } = mtHandlers({ machineLog: [m], handovers: [accepted], currentUser: { id: "u-A", role: "Admin", username: "amit", fullName: "Amit" } });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.equal(r.success, true, r.error);
  assert.equal(state.ratings.length, 1, "the rating is saved by the acceptor's resume");
  assert.equal(G.isOtherAcceptorResume(true, accepted, { id: "u-A" }), false);
  assert.equal(G.isOtherAcceptorResume(true, accepted, { id: "u-B" }), true);
  assert.equal(G.isOtherAcceptorResume(false, accepted, { id: "u-B" }), false);
});

// ═════════════════════════════════════════════════════════════════════════
// 5 — finding 9: the picked rack unit is never swapped
// ═════════════════════════════════════════════════════════════════════════
test("finding 9: handleCreateMachine refuses when the picked rack unit was just taken (no swap, no null slot)", async () => {
  const taken = { id: 1, bomKey: "M-10", serialNo: "A1", stage: "BOM Issued", status: "active", rackSlot: "M-10-1#1", history: [] };
  const created = [];
  const { h } = outwardHandlers({ machineLog: [taken], setMachineLog: (fn) => created.push(...fn([])) });
  const r = await quiet(() => h.handleCreateMachine("M-10", "M 10", "B2", "07-12-2026", 99, "rack", null, [], "M-10-1#1", []));
  assert.equal(r.success, false, "main put it in M-10-1#2 instead");
  assert.match(r.error, /This rack unit was just taken — pick another/);
  assert.equal(created.length, 0, "no machine created");
});

test("finding 9: a free picked unit is used exactly as before", async () => {
  const created = [];
  const { h } = outwardHandlers({ machineLog: [], setMachineLog: (fn) => created.push(...fn([])) });
  const r = await quiet(() => h.handleCreateMachine("M-10", "M 10", "B2", "07-12-2026", 99, "rack", null, [], "M-10-1#2", []));
  assert.equal(r.success, true);
  assert.equal(r.machine.rackSlot, "M-10-1#2");
  const d = await quiet(() => h.handleCreateMachine("SRM-20", "SRM 20", "S1", "07-12-2026", 100, "direct", null, [], null, []));
  assert.equal(d.success, true, "Direct Production never takes a slot");
  assert.equal(d.machine.rackSlot, null);
});

// ═════════════════════════════════════════════════════════════════════════
// 6 — 2026-12-09: a stale sending department is refused (send and accept)
// ═════════════════════════════════════════════════════════════════════════
const sendArgs = (o = {}) => ({ machineId: 7, fromDepartment: "Mechanical", toDepartment: "Electrical", expectedDurationMinutes: 0, actualDurationMinutes: 0, ...o });

test("2026-12-09: Finish from Mechanical on a machine already in Electrical is refused (no hand-over, list refreshed)", async () => {
  localStorage.removeItem("erp_handovers");
  let refreshed = 0;
  const { h } = mtHandlers({ machineLog: [machine({ stage: "Electrical", currentDepartment: "Electrical" })], rtMach: () => { refreshed++; } });
  const r = await quiet(() => h.handleFinishTransfer(sendArgs()));
  assert.equal(r.success, false, "main created a Mechanical → Electrical hand-over for a machine in Electrical");
  assert.equal(r.error, "This machine is now in Electrical — please refresh");
  assert.equal(refreshed, 1, "rtMach() was called");
  assert.equal(JSON.parse(localStorage.getItem("erp_handovers") || "[]").length, 0, "no hand-over saved");
});

test("2026-12-09: Trial → Ready on a machine that is not in Trial is refused", async () => {
  localStorage.removeItem("erp_handovers");
  const { h } = mtHandlers({ machineLog: [machine({ stage: "Mechanical", currentDepartment: "Mechanical" })] });
  const r = await quiet(() => h.handleFinishTransfer(sendArgs({ fromDepartment: "Trial", toDepartment: "Ready", trialCertificate: { trialByName: "x" } })));
  assert.equal(r.success, false, "main sent a Mechanical machine to Ready");
  assert.equal(r.error, "This machine is now in Mechanical — please refresh");
  assert.equal(JSON.parse(localStorage.getItem("erp_handovers") || "[]").length, 0);
});

test("2026-12-09: Supabase mode — the fresh read shows the machine moved on: refused before the create", async () => {
  SB = true;
  const creates = [];
  fake.create = async (hh) => { creates.push(hh); return { success: true, handover: { ...hh, id: 99 } }; };
  fake.moveLock = async () => ({ pendingHandoverId: null, stage: "Electrical", status: "active" });
  try {
    let refreshed = 0;
    const { h } = mtHandlers({ machineLog: [machine({ stage: "Mechanical", currentDepartment: "Mechanical" })], rtMach: () => { refreshed++; } });
    const r = await quiet(() => h.handleFinishTransfer(sendArgs()));
    assert.equal(r.success, false);
    assert.equal(r.error, "This machine is now in Electrical — please refresh");
    assert.equal(refreshed, 1);
    assert.equal(creates.length, 0, "no hand-over created");
  } finally { SB = false; fake.create = null; fake.moveLock = null; }
});

test("2026-12-09: Accept of a hand-over whose sending department the machine has left is refused before any write", async () => {
  const stale = handover({ fromDepartment: "Mechanical", toDepartment: "Electrical" });
  localStorage.setItem("erp_handovers", JSON.stringify([stale]));
  let refreshed = 0;
  const { h, state } = mtHandlers({ machineLog: [machine({ stage: "Electrical", currentDepartment: "Electrical", pendingHandoverId: 11 })], handovers: [stale], rtMach: () => { refreshed++; } });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  const saved = JSON.parse(localStorage.getItem("erp_handovers") || "[]");
  localStorage.removeItem("erp_handovers");
  assert.equal(r.success, false);
  assert.equal(r.error, "This machine is now in Electrical — please refresh");
  assert.equal(refreshed, 1);
  assert.equal(saved[0].status, "pending", "the hand-over was not accepted");
  assert.equal(state.ratings.length, 0);
  assert.equal(state.machineLog[0].stage, "Electrical");
});

test("2026-12-09: the normal Mechanical → Electrical send and accept still succeed (local mode)", async () => {
  localStorage.removeItem("erp_handovers");
  const shared = { handovers: [] };
  const m = machine({ stage: "Mechanical", currentDepartment: "Mechanical" });
  const { h, state } = mtHandlers({ machineLog: [m], setHandovers: (fn) => { shared.handovers = typeof fn === "function" ? fn(shared.handovers) : fn; } });
  const r = await quiet(() => h.handleFinishTransfer(sendArgs()));
  assert.equal(r.success, true, r.error);
  const ho = r.handover || shared.handovers[0];
  assert.equal(ho.fromDepartment, "Mechanical");
  assert.equal(ho.toDepartment, "Electrical");
  const sent = state.machineLog.find((x) => x.id === 7);
  const { h: h2, state: s2 } = mtHandlers({ machineLog: [sent], handovers: [ho] });
  const a = await quiet(() => h2.handleAcceptHandover({ handoverId: ho.id, signatureSvg: SIG }));
  localStorage.removeItem("erp_handovers");
  assert.equal(a.success, true, a.error);
  assert.equal(s2.machineLog[0].stage, "Electrical");
  assert.equal(s2.machineLog[0].currentDepartment, "Electrical");
});

// ═════════════════════════════════════════════════════════════════════════
// 7 — 2026-12-09: the Finish double-tap lock holds for a slow create
// ═════════════════════════════════════════════════════════════════════════
test("2026-12-09: a create that takes 4 s — a second Finish made meanwhile is refused", async () => {
  SB = true;
  mock.timers.enable({ apis: ["setTimeout"] });
  let release;
  const creates = [];
  fake.moveLock = async () => ({ pendingHandoverId: null, stage: "Mechanical", status: "active" });
  fake.create = (hh) => { creates.push(hh); return new Promise((res) => { release = () => res({ success: true, handover: { ...hh, id: 77 } }); }); };
  try {
    const transferringRef = { current: new Set() };
    const { h } = mtHandlers({ machineLog: [machine({ stage: "Mechanical", currentDepartment: "Mechanical" })], transferringRef });
    const first = quiet(() => h.handleFinishTransfer(sendArgs()));
    for (let i = 0; i < 20 && !release; i++) await new Promise((r) => setImmediate(r));
    assert.ok(release, "the first create is running");
    mock.timers.tick(4000);   // 4 s pass while the create is still waiting
    const second = await quiet(() => h.handleFinishTransfer(sendArgs()));
    assert.equal(second.success, false, "main freed the lock after 3 s: the second tap opened a second send");
    assert.equal(second.error, "Transfer already in progress for this machine.");
    mock.timers.reset();   // the rest of the send runs on real timers
    release();
    await first;
    assert.equal(creates.length, 1, "exactly one create");
  } finally { mock.timers.reset(); SB = false; fake.create = null; fake.moveLock = null; }
});

test("2026-12-09: after a successful send the lock is freed 3 s later (Undo + send again still works)", async () => {
  localStorage.removeItem("erp_handovers");
  const transferringRef = { current: new Set() };
  const { h } = mtHandlers({ machineLog: [machine({ stage: "Mechanical", currentDepartment: "Mechanical" })], transferringRef });
  const r = await quiet(() => h.handleFinishTransfer(sendArgs()));
  localStorage.removeItem("erp_handovers");
  assert.equal(r.success, true, r.error);
  assert.ok(transferringRef.current.has(7), "still locked right after the send");
  await new Promise((res) => setTimeout(res, 3100));
  assert.equal(transferringRef.current.has(7), false, "freed 3 s after the successful send");
});

// ═════════════════════════════════════════════════════════════════════════
// 8 — 2026-12-09: source patterns in the three Machine Tracker folders
// ═════════════════════════════════════════════════════════════════════════
const MT_DIRS = ["src/modules/machine-tracker", "src/modules/pending-jobs", "src/modules/trial-certificate"];
const mtFiles = () => MT_DIRS.flatMap((d) => srcFiles(d));

test("2026-12-09: no non-functional setMachineLog(<identifier>) call in the Machine Tracker folders", () => {
  const bad = [];
  for (const f of mtFiles()) {
    readSrc(f).split("\n").forEach((line, i) => { if (/\bsetMachineLog\(\s*[A-Za-z_$][\w$.]*\s*\)/.test(line)) bad.push(`${f}:${i + 1}: ${line.trim()}`); });
  }
  assert.deepEqual(bad, [], "use setMachineLog((prev) => …) or rtMach()");
});

test("2026-12-09: machine ids are compared as strings in the Machine Tracker folders", () => {
  const bad = [];
  for (const f of mtFiles()) {
    readSrc(f).split("\n").forEach((line, i) => { if (/\.machineId\s*===|\bm\.id\s*===\s*handover\.machineId/.test(line)) bad.push(`${f}:${i + 1}: ${line.trim()}`); });
  }
  assert.deepEqual(bad, [], "use String(a) === String(b)");
});

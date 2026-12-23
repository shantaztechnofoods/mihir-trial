// 2026-12-11 — owner approval 10:36 IST (Machine Tracker / Pending Jobs are LOCKED):
//   (h) "एच वाले में स्मार्ट डिसीजन ले लो अभी"  — bug hunt E1, E2, E3
//   (i) "होल्ड के समय ही घड़ी रुकी, बेवजह लेट नहीं दिखाया"  — J3
//   (j) "कीबोर्ड फिल अपने आप ऊपर आ जाए, लॉक मॉड्यूल वो कर दो"  — K2
// Every test here fails on main 8ea25e1 (before the fix) and passes after it.
process.env.TZ = "Asia/Kolkata";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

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

const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
const store = await import("../src/stores/pendingItemsStore.js");
const { createPendingJobsHandlers } = await import("../src/modules/pending-jobs/handlers.js");
const HL = await import("../src/utils/handoverLogic.js");

const ADMIN = { id: "u-admin", role: "Admin", username: "admin", fullName: "Admin" };
const MACHINE = { id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [] };
const ITEMS = { Spares: [{ code: "P-1", name: "Bolt", unit: "pcs", stock: 10 }] };

function pj({ jobs, stock = () => ({ success: true }) }) {
  const state = { audit: [], items: jobs.map((j) => ({ ...j })), stockCalls: [], saveFailed: [], outward: [] };
  const shell = {
    authCanDo: () => true, call: (name, entry) => { state.outward.push(entry); return { success: true }; }, currentUser: ADMIN,
    handleUpdateStock: async (cat, code, delta, ref) => { state.stockCalls.push(delta); return stock(delta, ref); },
    issuePendingRef: { current: new Set() }, items: ITEMS, logAudit: (e) => state.audit.push(e),
    saveFailed: (what, err) => state.saveFailed.push([what, err]), machineLog: [MACHINE], pendingHandoverItems: jobs,
    receivePartRef: { current: new Set() }, reconcileItems: () => {}, sendWhatsApp: () => {}, setOutwardLog: () => {},
    setPendingHandoverItems: (fn) => { state.items = typeof fn === "function" ? fn(state.items) : fn; }, settings: {},
  };
  return { h: createPendingJobsHandlers(shell), state };
}
async function newPartJob(o = {}) {
  const r = await store.createPendingItem({ machineId: 7, raisedInDepartment: "Mechanical", assignedDepartment: "Stores", raisedBy: "u1",
    description: "Bolt not issued", kind: "owed", itemCode: "P-1", itemName: "Bolt", qty: 2, reason: "short", ...o });
  assert.equal(r.success, true);
  return r.item;
}

// ── E1 — a part job with quantity 0 is never stuck ─────────────────────────
test("E1: a part job with qty 0 gets Close job (nothing left to receive); other jobs unchanged", () => {
  assert.equal(PJ.pendingJobNeedsClose({ status: "open", itemName: "Bolt", qty: 0, receivedQty: 0 }), true);
  assert.equal(PJ.pendingJobNeedsClose({ status: "open", itemCode: "P-1", qty: "0" }), true);
  // unchanged behaviour
  assert.equal(PJ.pendingJobNeedsClose({ status: "open", itemName: "Bolt", qty: 2, receivedQty: 0 }), false);
  assert.equal(PJ.pendingJobNeedsClose({ status: "open", itemName: "Bolt", qty: 2, receivedQty: 2 }), true);
  assert.equal(PJ.pendingJobNeedsClose({ status: "open", itemName: "Bolt", qty: null }), false);
  assert.equal(PJ.pendingJobNeedsClose({ status: "open", description: "paint", qty: 0 }), false, "work job: not a part");
  assert.equal(PJ.pendingJobNeedsClose({ status: "resolved", itemName: "Bolt", qty: 0 }), false);
});
test("E1: the qty-0 part job closes through the existing Close job (resolve) path", async () => {
  mem.clear();
  const job = await newPartJob({ qty: 0 });
  // Part received can never finish it: any quantity is refused.
  const rec = await store.receivePendingPart(job.id, { qty: 1 });
  assert.equal(rec.success, false);
  const { h, state } = pj({ jobs: [job] });
  const r = await h.handleResolvePendingItem(job.id, { notes: "nothing was needed" });
  assert.equal(r.success, true);
  assert.equal(state.items[0].status, "resolved");
  assert.ok(state.audit.some((e) => e.type === "pending_item_resolved"));
});

// ── E2 — Issue now: the stock add-back is checked, once ──────────────────────
// (handler behaviour: tests/pendingIssueAddBack.test.mjs, which mocks the refused receipt)
test("E2: returnIssuedStock — checked result, one call", async () => {
  const { returnIssuedStock } = await import("../src/modules/pending-jobs/pendingStockSafety.js");
  let n = 0;
  assert.deepEqual(await returnIssuedStock(async () => { n++; return { success: true }; }), { success: true });
  assert.deepEqual(await returnIssuedStock(async () => { n++; return undefined; }), { success: true });
  assert.equal((await returnIssuedStock(async () => { n++; return { success: false, error: "x" }; })).success, false);
  assert.equal((await returnIssuedStock(async () => { n++; throw new Error("y"); })).error, "y");
  assert.equal(n, 4);
});

// ── E3 — a retried partial receipt is recorded once ──────────────────────────
test("E3: store — same dialog key twice = one receipt; a new key = a second real receipt", async () => {
  mem.clear();
  const job = await newPartJob({ qty: 5 });
  const a = await store.receivePendingPart(job.id, { qty: 2, clientRef: "rcv-dialog-one" });
  const b = await store.receivePendingPart(job.id, { qty: 2, clientRef: "rcv-dialog-one" });
  assert.equal(a.success, true); assert.equal(b.success, true);
  assert.equal(b.duplicate, true);
  assert.equal(b.receipt.id, a.receipt.id);
  let saved = (await store.fetchPendingItems()).find((p) => p.id === job.id);
  assert.equal(saved.receipts.length, 1); assert.equal(saved.receivedQty, 2);
  const c = await store.receivePendingPart(job.id, { qty: 2, clientRef: "rcv-dialog-two" });
  assert.equal(c.duplicate, undefined);
  saved = (await store.fetchPendingItems()).find((p) => p.id === job.id);
  assert.equal(saved.receipts.length, 2); assert.equal(saved.receivedQty, 4);
  // No key (older callers): unchanged — every call is a receipt.
  await store.receivePendingPart(job.id, { qty: 1 });
  saved = (await store.fetchPendingItems()).find((p) => p.id === job.id);
  assert.equal(saved.receivedQty, 5);
});
test("E3: handler — the retry moves stock once and logs the receipt once", async () => {
  mem.clear();
  const job = await newPartJob({ qty: 5 });
  const { h, state } = pj({ jobs: [job] });
  const r1 = await h.handleReceivePendingItem(job.id, { qty: 2, notes: "", verification: { kind: "checkbox", verified: true }, clientRef: "rcv-key-123" });
  assert.equal(r1.success, true);
  const movesAfterFirst = state.stockCalls.length;
  const r2 = await h.handleReceivePendingItem(job.id, { qty: 2, notes: "", verification: { kind: "checkbox", verified: true }, clientRef: "rcv-key-123" });
  assert.equal(r2.success, true); assert.equal(r2.alreadyRecorded, true);
  assert.equal(state.stockCalls.length, movesAfterFirst, "no second stock movement");
  assert.equal(state.audit.filter((e) => e.type === "pending_item_received").length, 1);
  assert.equal(state.items[0].receivedQty, 2);
  assert.equal(state.items[0].receipts.length, 1);
});
test("E3: the dialog sends one key per dialog; database path uses the retry-safe RPC with a fallback", () => {
  const page = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /const recvKey = jobAction\.recvKey \|\| newReceiptKey\(\); setJobAction\(\(prev\) => prev \? \{ \.\.\.prev, busy: true, error: "", recvKey \} : prev\);/);
  const st = readSrc("src/stores/pendingItemsStore.js");
  assert.match(st, /c\.rpc\("receive_pending_part_once", \{ \.\.\.args, p_client_ref: ref \}\)/);
  assert.match(st, /isMissingRpcError\(error, "receive_pending_part_once"\)/);
  assert.equal(store.isMissingRpcError({ code: "PGRST202", message: "Could not find the function public.receive_pending_part_once" }, "receive_pending_part_once"), true);
  assert.equal(store.isMissingRpcError({ code: "42501", message: "You can only receive parts for your own department's jobs" }, "receive_pending_part_once"), false);
  const mig = readSrc("supabase/migrations/090_pending_receipt_once.sql");
  assert.match(mig, /client_ref\s+text\s+PRIMARY KEY/);
  assert.match(mig, /FROM public\.pending_handover_items WHERE id = p_item_id FOR UPDATE/);
  assert.match(mig, /RETURN v_req\.result \|\| jsonb_build_object\('duplicate', true\)/);
  assert.match(mig, /REVOKE ALL ON FUNCTION public\.receive_pending_part_once\(bigint, numeric, text, jsonb, text, text\) FROM PUBLIC, anon;/);
  assert.match(mig, /REVOKE ALL ON public\.pending_receipt_requests FROM PUBLIC, anon, authenticated;/);
  assert.doesNotMatch(mig.replace(/--.*$/gm, "").replace(/ON DELETE CASCADE/g, ""), /\b(DROP|DELETE|TRUNCATE)\b/i, "090 is additive");
});

// ── J3 — the accept clock stops while the machine is ON HOLD ────────────────
const T0 = Date.parse("2026-12-10T05:00:00.000Z");   // Thursday 10:30 IST (a working day)
const MIN = 60 * 1000;
const H = { id: 1, machineId: 7, status: "pending", sentAt: new Date(T0).toISOString(), acceptTimeoutMinutes: 120 };
const heldThenReleased = { ...MACHINE, history: [
  { kind: "hold", at: new Date(T0 + 30 * MIN).toISOString(), note: "Put ON HOLD — waiting for motor" },
  { kind: "hold_released", at: new Date(T0 + 180 * MIN).toISOString(), note: "Released from ON HOLD — motor came" },
] };
test("J3: hold time is not counted on the accept clock — no late, no forced late reason", () => {
  const now = T0 + 210 * MIN;   // 3h30 after the send, 2h30 of it ON HOLD
  assert.equal(HL.isHoldOverdue(H, 120, now), true, "the raw clock (old rule) says late");
  assert.equal(HL.acceptClockMinutes(H, heldThenReleased, now), 60);
  assert.equal(HL.isAcceptOverdue(H, heldThenReleased, now), false, "only 60 working minutes count");
  assert.equal(HL.acceptOverdueMinutes(H, heldThenReleased, now), 0);
  // Still late once the counted time passes the window.
  assert.equal(HL.isAcceptOverdue(H, heldThenReleased, T0 + 300 * MIN), true);
  assert.equal(HL.acceptOverdueMinutes(H, heldThenReleased, T0 + 300 * MIN), 30);
  // Without a hold: exactly the old rule.
  assert.equal(HL.isAcceptOverdue(H, MACHINE, now), HL.isHoldOverdue(H, 120, now));
  assert.equal(HL.isAcceptOverdue(H, null, now), true);
});
test("J3: a machine on hold right now — the clock is frozen at the hold", () => {
  const held = { ...MACHINE, holdActive: true, holdAt: new Date(T0 + 60 * MIN).toISOString(), history: [{ kind: "hold", at: new Date(T0 + 60 * MIN).toISOString() }] };
  assert.equal(HL.acceptClockMinutes(H, held, T0 + 600 * MIN), 60);
  assert.equal(HL.isAcceptOverdue(H, held, T0 + 600 * MIN), false);
});
test("J3: acceptTiming (reports of the accept) leaves hold out when given the machine", () => {
  const acc = { ...H, status: "accepted", acceptedAt: new Date(T0 + 210 * MIN).toISOString() };
  assert.equal(HL.acceptTiming(acc).late, true, "old call, unchanged");
  const t = HL.acceptTiming(acc, Date.now(), undefined, heldThenReleased);
  assert.equal(t.minutes, 60); assert.equal(t.late, false);
});
test("J3: Accept screen, Accept handler, cards, bell and dashboard use the hold-aware clock", () => {
  const page = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /const acceptingLate = acceptLateNow\(handover\);/);
  assert.match(page, /\{acceptLateNow\(handover\) && \(/);
  assert.match(page, /acceptClockFor\(machineLog, nowTick\)/);
  assert.doesNotMatch(page, /isHoldOverdue\(handoverClockStart\(/, "no raw accept clock left on the tracker page");
  // the late reason itself stays required when the counted time is late
  assert.match(page, /Accept overdue — write why it is being accepted late\./);   // 2026-12-23 (owner 11:26, MT audit C1/M12): the overdue case is "Accept overdue"
  const hd = readSrc("src/modules/machine-tracker/handlers.js");
  assert.match(hd, /const lateNow = isAcceptOverdue\(handover, machine, Date\.now\(\)\);/);
  assert.match(hd, /const acceptClock = acceptTiming\(accRes\.handover, Date\.now\(\), undefined, machine\);/);
  assert.match(readSrc("src/app/App.jsx"), /const late = !onRack && isAcceptOverdue\(h, m, Date\.now\(\)\);/);
  assert.match(readSrc("src/modules/dashboard/productionLine.js"), /const overdue = isAcceptOverdue\(h, m, now\);/);
});
test("J3: releasing a hold still asks for its reason (owner rule 49, unchanged)", async () => {
  const { releaseReasonError } = await import("../src/utils/holdRule.js");
  assert.notEqual(releaseReasonError(""), "");
  assert.notEqual(releaseReasonError("ok"), "");
  assert.equal(releaseReasonError("motor came"), "");
});

// ── K2 — the box comes up above the phone keyboard ───────────────────────────
test("K2: keyboard height and the scroll needed are computed correctly", async () => {
  const K = await import("../src/modules/machine-tracker/mtKeyboard.js");
  assert.equal(K.keyboardInset({ innerHeight: 780, vvHeight: 440, vvOffsetTop: 0 }), 340);
  assert.equal(K.keyboardInset({ innerHeight: 780, vvHeight: 740, vvOffsetTop: 0 }), 0, "browser bar, not a keyboard");
  assert.equal(K.keyboardInset({}), 0);
  // box at 600–640, visible 0–440 → scroll 216 (to 424 bottom)
  assert.equal(K.liftDelta({ top: 600, bottom: 640, visibleTop: 0, visibleBottom: 440 }), 216);
  assert.equal(K.liftDelta({ top: 100, bottom: 140, visibleTop: 0, visibleBottom: 440 }), 0, "already visible");
  assert.equal(K.liftDelta({ top: -50, bottom: -10, visibleTop: 0, visibleBottom: 440 }), -66, "above the top: scroll back");
  assert.equal(K.liftDelta({ top: 30, bottom: 900, visibleTop: 0, visibleBottom: 440 }), 14, "tall box: never past its own top");
  assert.equal(K.isTypeable({ tagName: "TEXTAREA" }), true);
  assert.equal(K.isTypeable({ tagName: "INPUT", type: "checkbox" }), false);
  assert.equal(K.isTypeable({ tagName: "SELECT" }), true);
  assert.equal(K.isTypeable({ tagName: "BUTTON" }), false);
});
test("K2: installed on the tracker root, phone-only CSS", () => {
  assert.match(readSrc("src/modules/machine-tracker/mtMotion.js"), /useEffect\(\(\) => installKeyboardLift\(rootRef\.current\), \[rootRef\]\);/);
  assert.match(readSrc("src/modules/machine-tracker/MachinePage.jsx"), /useMtMotion\(mtRootRef\);/);
  const css = readSrc("src/modules/machine-tracker/mtMotion.css");
  assert.match(css, /@media \(max-width: 767\.98px\) \{\s*\.mt-premium\[data-kb-open\] \.modal-backdrop \{\s*padding-bottom: var\(--mt-kb, 0px\) !important;/);
});

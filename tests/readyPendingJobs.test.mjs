// 2026-12-09 12:14 IST — owner's yes in chat: a machine may cross every stage with pending
// jobs open, but NOT the step from Trial to Ready. Pins src/modules/machine-tracker/readyRules.js
// and every path that can put a machine into Ready:
//   * the card's Trial → Ready button (MachinePage openFinishModal) — refuses before the certificate opens
//   * Finish & Transfer Trial → Ready (handleFinishTransfer)
//   * Accept into Ready (handleAcceptHandover) — a job opened after the send still blocks;
//     a half-saved accept the database already committed is only finished, never refused
//   * Change stage never reaches Ready (refused there already, unchanged)
// Fails without the fix: the rules file does not exist and both handlers let the move through.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
  clear: () => mem.clear(),
};
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) },
});
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });

const R = await import("../src/modules/machine-tracker/readyRules.js");
const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");

const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};
function mtHandlers(over = {}) {
  const shell = {
    allUsers: [], attachments: [], authCanDo: () => true, bomDefs: {}, currentUser: { id: "u-admin", role: "Admin", username: "admin" },
    flashSaveError: () => {}, handovers: [], items: {}, logAudit: () => {},
    machineLog: [], notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: false },
    rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: () => {},
    setChecklistResponses: () => {}, setDeptRatings: () => {}, setHandovers: () => {}, setMachineLog: () => {}, setPendingHandoverItems: () => {},
    settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
    ...over,
  };
  return createMachineTrackerHandlers(shell);
}
const SIG = "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0L9 9'/></svg>";
const CERT = { trialByName: "Nitin", trialBySignature: SIG };
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Trial", currentDepartment: "Trial", status: "active", history: [], ...o });
const handover = (o = {}) => ({ id: 11, machineId: 7, bomKey: "M-10", serialNo: "SN-7", status: "pending", fromDepartment: "Trial", toDepartment: "Ready", sentBy: "u-trial", sentAt: new Date().toISOString(), ...o });
const OPEN = [
  { id: 1, machineId: 7, status: "open", kind: "owed", itemName: "Cover plate", qty: 10, assignedDepartment: "Stores" },
  { id: 2, machineId: 7, status: "open", kind: "fault", description: "Belt guard rattles", assignedDepartment: "Trial" },
];
const CLOSED = [
  { id: 3, machineId: 7, status: "resolved", kind: "fault", description: "Loose bolt" },
  { id: 4, machineId: 7, status: "open", kind: "owed", itemName: "Motor", qty: 1, receivedAt: "2026-12-09T05:00:00Z" },   // part fully received = done
  { id: 5, machineId: 8, status: "open", kind: "fault", description: "Another machine's job" },
];

test("readyRules: only open jobs of this machine block; received parts and resolved jobs do not", () => {
  assert.deepEqual(R.openJobsBlockingReady(CLOSED, 7), []);
  assert.equal(R.readyPendingJobsError(CLOSED, 7), null);
  assert.equal(R.readyPendingJobsError([], 7), null);
  assert.equal(R.readyPendingJobsError(null, 7), null);
  assert.deepEqual(R.openJobsBlockingReady([...OPEN, ...CLOSED], "7").map((p) => p.id), [1, 2]);
});

test("readyRules: the message names every open job, in English", () => {
  assert.equal(R.readyPendingJobsError(OPEN, 7),
    "Cannot move to Ready — 2 pending jobs still open: Cover plate × 10 (Stores); Belt guard rattles (Trial). Complete them in Pending Jobs first.");
  assert.match(R.readyPendingJobsError([OPEN[1]], 7), /^Cannot move to Ready — 1 pending job still open: Belt guard rattles \(Trial\)\./);
});

test("readyRules: only Trial → Ready is gated; every other stage move is untouched", () => {
  const ask = (fromDepartment, toDepartment) => R.trialToReadyBlock({ fromDepartment, toDepartment, pendingItems: OPEN, machineId: 7 });
  assert.match(ask("Trial", "Ready"), /^Cannot move to Ready/);
  for (const [f, t] of [["BOM Issued", "Assembly"], ["Assembly", "Mechanical"], ["Mechanical", "Electrical"], ["Electrical", "Trial"]]) {
    assert.equal(ask(f, t), null, `${f} → ${t} must not be blocked by pending jobs`);
  }
});

test("Finish & Transfer Trial → Ready with an open pending job is refused and names the jobs", async () => {
  const h = mtHandlers({ machineLog: [machine()], pendingHandoverItems: OPEN });
  const r = await quiet(() => h.handleFinishTransfer({ machineId: 7, fromDepartment: "Trial", toDepartment: "Ready", trialCertificate: CERT }));
  assert.equal(r.success, false);
  assert.match(r.error, /^Cannot move to Ready — 2 pending jobs still open: Cover plate × 10 \(Stores\); Belt guard rattles \(Trial\)\./);
});

test("Finish & Transfer Trial → Ready with only closed jobs is not blocked by them", async () => {
  const h = mtHandlers({ machineLog: [machine()], pendingHandoverItems: CLOSED });
  const r = await quiet(() => h.handleFinishTransfer({ machineId: 7, fromDepartment: "Trial", toDepartment: "Ready", trialCertificate: CERT }));
  assert.equal(r.success, true, String(r.error || ""));
});

test("Open pending jobs never block the other stage moves (Electrical → Trial)", async () => {
  const h = mtHandlers({ machineLog: [machine({ stage: "Electrical", currentDepartment: "Electrical" })], pendingHandoverItems: OPEN });
  const r = await quiet(() => h.handleFinishTransfer({ machineId: 7, fromDepartment: "Electrical", toDepartment: "Trial" }));
  assert.equal(r.success, true, String(r.error || ""));
});

test("Accept into Ready with an open pending job is refused", async () => {
  const h = mtHandlers({ machineLog: [machine({ trialCertificate: CERT, pendingHandoverId: 11 })], pendingHandoverItems: OPEN, handovers: [handover()] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.equal(r.success, false);
  assert.match(r.error, /^Cannot move to Ready — 2 pending jobs/);
});

test("Accept into another department with an open pending job is not blocked by it", async () => {
  const ho = handover({ fromDepartment: "Electrical", toDepartment: "Trial" });
  localStorage.setItem("erp_handovers", JSON.stringify([ho]));   // the local-mode hand-over row
  const h = mtHandlers({ machineLog: [machine({ stage: "Electrical", currentDepartment: "Electrical", pendingHandoverId: 11 })], pendingHandoverItems: OPEN, handovers: [ho] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.equal(r.success, true, String(r.error || ""));
});

test("Accept into Ready with only closed jobs is not blocked by them", async () => {
  const ho = handover();
  localStorage.setItem("erp_handovers", JSON.stringify([ho]));
  const h = mtHandlers({ machineLog: [machine({ trialCertificate: CERT, pendingHandoverId: 11 })], pendingHandoverItems: CLOSED, handovers: [ho] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG }));
  assert.equal(r.success, true, String(r.error || ""));
});

test("Wiring: the card button, Finish & Transfer and Accept into Ready all ask trialToReadyBlock", () => {
  const H = readSrc("src/modules/machine-tracker/handlers.js");
  assert.match(H, /trialToReadyBlock\(\{ fromDepartment, toDepartment, pendingItems: pendingHandoverItems, machineId \}\)/);
  assert.match(H, /handover\.status === "pending" \? trialToReadyBlock\(\{ fromDepartment: handover\.fromDepartment, toDepartment: handover\.toDepartment, pendingItems: pendingHandoverItems, machineId: handover\.machineId \}\)/);
  const P = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  const i = P.indexOf('if (fromDepartment === "Trial" && toDepartment === "Ready") {');
  const j = P.indexOf("setTrialCertModal({ machine });", i);
  assert.ok(i >= 0 && j > i, "the Trial → Ready branch of openFinishModal is present");
  assert.match(P.slice(i, j), /trialToReadyBlock\(\{ fromDepartment, toDepartment, pendingItems: pendingHandoverItems, machineId: machine\.id \}\)[^\n]*showToast\("Cannot move to Ready", openJobsMsg, "urgent"\); return;/);
});

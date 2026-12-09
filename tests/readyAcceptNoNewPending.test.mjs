// 2026-12-09 14:08 IST — owner: "SAB KAM AAP KAR LO ME NAI KARNE WALA OR PROPER KAR DO", on top of
// rule 10 (12:14 IST: Trial → Ready may not be crossed with a pending job open). A machine
// accepted INTO Ready never gets a NEW open job at that accept:
//   * the Accept screen hides "Anything still pending from Trial? + Add Pending Item" for it
//   * handleAcceptHandover refuses any row sent anyway, before anything is written
//   * every other Accept (e.g. Electrical → Trial) keeps the box and still raises the job.
// Fails without the fix: readyRules has no acceptMayRaisePending / readyAcceptNewJobsError and
// the handler accepts into Ready while saving the new job.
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
  const calls = { pending: 0, machines: 0, handovers: 0 };
  const shell = {
    allUsers: [], attachments: [], authCanDo: () => true, bomDefs: {}, currentUser: { id: "u-admin", role: "Admin", username: "admin" },
    flashSaveError: () => {}, handovers: [], items: {}, logAudit: () => {},
    machineLog: [], notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: false },
    rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: () => {},
    setChecklistResponses: () => {}, setDeptRatings: () => {}, setHandovers: () => { calls.handovers += 1; }, setMachineLog: () => { calls.machines += 1; },
    setPendingHandoverItems: () => { calls.pending += 1; },
    settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), calls };
}
const SIG = "<svg xmlns='http://www.w3.org/2000/svg'><path d='M0 0L9 9'/></svg>";
const CERT = { trialByName: "Nitin", trialBySignature: SIG };
const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Trial", currentDepartment: "Trial", status: "active", history: [], ...o });
const handover = (o = {}) => ({ id: 11, machineId: 7, bomKey: "M-10", serialNo: "SN-7", status: "pending", fromDepartment: "Trial", toDepartment: "Ready", sentBy: "u-trial", sentAt: new Date().toISOString(), ...o });
const NEW_JOB = [{ description: "", itemName: "Side cover", qty: 1, saved: true }];
const MSG = "A machine accepted into Ready cannot get a new pending job. Close or raise the job before Trial sends it to Ready.";

test("readyRules: only an Accept into Ready may not raise a new pending job", () => {
  assert.equal(R.acceptMayRaisePending("Ready"), false);
  for (const d of ["Assembly", "Mechanical", "Electrical", "Trial", "Stores"]) assert.equal(R.acceptMayRaisePending(d), true, d);
  assert.equal(R.readyAcceptNewJobsError("Ready", NEW_JOB), MSG);
  assert.equal(R.readyAcceptNewJobsError("Ready", []), null);
  assert.equal(R.readyAcceptNewJobsError("Ready", undefined), null);
  assert.equal(R.readyAcceptNewJobsError("Trial", NEW_JOB), null);
});

test("Accept into Ready with a new pending item is refused before anything is written", async () => {
  const ho = handover();
  localStorage.setItem("erp_handovers", JSON.stringify([ho]));
  localStorage.setItem("erp_pending_handover_items", "[]");
  const { h, calls } = mtHandlers({ machineLog: [machine({ trialCertificate: CERT, pendingHandoverId: 11 })], handovers: [ho] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG, pendingItemsToRaise: NEW_JOB }));
  assert.equal(r.success, false);
  assert.equal(r.error, MSG);
  assert.deepEqual(calls, { pending: 0, machines: 0, handovers: 0 }, "no job, machine or hand-over write");
  assert.equal(JSON.parse(localStorage.getItem("erp_handovers"))[0].status, "pending");
  assert.deepEqual(JSON.parse(localStorage.getItem("erp_pending_handover_items")), []);
});

test("Accept into Ready with blank rows only still goes through", async () => {
  const ho = handover();
  localStorage.setItem("erp_handovers", JSON.stringify([ho]));
  const { h } = mtHandlers({ machineLog: [machine({ trialCertificate: CERT, pendingHandoverId: 11 })], handovers: [ho] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG, pendingItemsToRaise: [{ description: "  " }] }));
  assert.equal(r.success, true, String(r.error || ""));
});

test("Accept into another department (Electrical → Trial) still raises the new pending item", async () => {
  const ho = handover({ fromDepartment: "Electrical", toDepartment: "Trial" });
  localStorage.setItem("erp_handovers", JSON.stringify([ho]));
  localStorage.setItem("erp_pending_handover_items", "[]");
  const { h } = mtHandlers({ machineLog: [machine({ stage: "Electrical", currentDepartment: "Electrical", pendingHandoverId: 11 })], handovers: [ho] });
  const r = await quiet(() => h.handleAcceptHandover({ handoverId: 11, signatureSvg: SIG, pendingItemsToRaise: NEW_JOB }));
  assert.equal(r.success, true, String(r.error || ""));
  assert.equal(r.raisedJobs, 1);
});

test("Wiring: the Accept screen hides the box and sends no rows for an Accept into Ready", () => {
  const P = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  const box = P.indexOf("<div data-accept-pending");
  assert.ok(box > 0, "the Anything-still-pending box is still on the Accept screen");
  assert.match(P.slice(box - 200, box), /acceptMayRaisePending\(handover\.toDepartment\) && \(\s*$/, "the box is shown only when acceptMayRaisePending");
  assert.match(P, /const pendingItemsToRaise = acceptMayRaisePending\(handover\.toDepartment\) \? cleanPendingJobs\(acceptModal\.pendingItemsToRaise\) : \[\];/);
  assert.match(P, /const pp = acceptMayRaisePending\(acceptModal\.handover\.toDepartment\) && pendingItemsProblem\(/);
  const H = readSrc("src/modules/machine-tracker/handlers.js");
  assert.match(H, /readyAcceptNewJobsError\(handover\.toDepartment, cleanPendingJobs\(pendingItemsToRaise\)\)/);
});

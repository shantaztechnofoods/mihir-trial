// 2026-12-11 — owner-approved Machine Tracker item 10 (owner, 2026-12-11 11:47).
// (1) Hold / release history names the real person: user objects carry fullName /
//     username (authStore maps full_name → fullName), not name / email.
// (2) The attachment link opens only http(s) or blob: URLs (safeOpenUrl).
// (3) Small display fixes from the MT flow test (notes 09-mt): pending-job copy
//     matches the Trial → Ready rule, a late accept counts its reason as a step,
//     a ticked checklist point drops its red outline.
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
const PJ = await import("../src/modules/pending-jobs/pendingJobs.js");
mock.module(new URL("../src/modules/pending-jobs/index.js", import.meta.url).href, { namedExports: { ...PJ } });
mock.module(new URL("../src/modules/whatsapp/index.js", import.meta.url).href, { namedExports: { waAlertTime: () => "" } });
const auditUrl = new URL("../src/auth/auditStore.js", import.meta.url).href;
const realAudit = await import(`${auditUrl}?real`);
const audited = [];
mock.module(auditUrl, { namedExports: { ...realAudit, appendAuditWithUser: (e) => { audited.push(e); return e; } } });

const { createMachineTrackerHandlers } = await import("../src/modules/machine-tracker/handlers.js");

const machine = (o = {}) => ({ id: 7, bomKey: "M-10", serialNo: "SN-7", stage: "Mechanical", currentDepartment: "Mechanical", status: "active", history: [], ...o });

function mt(over = {}) {
  const state = { audit: [], flashed: [], machineLog: over.machineLog || [] };
  const shell = {
    allUsers: [], attachments: [], authCanDo: () => true, bomDefs: {}, currentUser: { id: "u-admin", role: "Admin", username: "admin" },
    flashSaveError: (t, m) => state.flashed.push(`${t}: ${m}`), handovers: [], items: {}, logAudit: (e) => state.audit.push(e),
    machineLog: [], notSaved: () => {}, pendingHandoverItems: [], rackSlotReservationRef: { current: null }, releaseBusyRef: { current: new Set() },
    rtMach: () => {}, saveFailed: () => {}, sendWhatsApp: () => {}, setAttachments: () => {}, setBomOpenRequest: () => {},
    setChecklistResponses: () => {}, setDeptRatings: () => {}, setHandovers: () => {},
    setMachineLog: (fn) => { state.machineLog = typeof fn === "function" ? fn(state.machineLog) : fn; },
    setPendingHandoverItems: () => {}, settings: {}, stuckRepairDoneRef: { current: new Set() }, transferringRef: { current: new Set() },
    ...over,
  };
  return { h: createMachineTrackerHandlers(shell), state };
}
const quiet = async (fn) => {
  const r = { i: console.info, w: console.warn, e: console.error, l: console.log };
  console.info = console.warn = console.error = console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, { info: r.i, warn: r.w, error: r.e, log: r.l }); }
};
const lastNote = (state) => { const h = state.machineLog[0].history; return h[h.length - 1].note; };

// ── (1) hold history name ────────────────────────────────────────────────
test("Hold / release history names the user by fullName (real authStore user shape, no name / email)", async () => {
  const realUser = { id: "u-mech", role: "Admin", username: "mech", fullName: "Mohan Mechanic", departments: [] };
  const { h, state } = mt({ currentUser: realUser, machineLog: [machine()] });
  assert.deepEqual(await quiet(() => h.handleSetMachineHold({ machineId: 7, hold: true, reason: "Part defective" })), { success: true });
  assert.equal(lastNote(state), "Put ON HOLD by Mohan Mechanic: Part defective");
  const { h: h2, state: s2 } = mt({ currentUser: realUser, machineLog: [machine({ holdActive: true, holdReason: "Part defective", holdAt: new Date().toISOString() })] });
  assert.deepEqual(await quiet(() => h2.handleSetMachineHold({ machineId: 7, hold: false, reason: "Part replaced" })), { success: true });
  assert.equal(lastNote(s2), "Released from ON HOLD by Mohan Mechanic: Part replaced");
});

test("Hold history falls back to username, then name, when fullName is empty", async () => {
  const { h, state } = mt({ currentUser: { id: "u-mech", role: "Admin", username: "mech", fullName: "" }, machineLog: [machine()] });
  await quiet(() => h.handleSetMachineHold({ machineId: 7, hold: true, reason: "Part defective" }));
  assert.equal(lastNote(state), "Put ON HOLD by mech: Part defective");
  const { h: h2, state: s2 } = mt({ currentUser: { id: "u-x", role: "Admin", name: "Legacy Name" }, machineLog: [machine()] });
  await quiet(() => h2.handleSetMachineHold({ machineId: 7, hold: true, reason: "Part defective" }));
  assert.equal(lastNote(s2), "Put ON HOLD by Legacy Name: Part defective");
});

test("Hold keeps every other behaviour: patch fields, history kind and audit type unchanged", async () => {
  const { h, state } = mt({ currentUser: { id: "u-a", role: "Admin", username: "a", fullName: "A" }, machineLog: [machine()] });
  await quiet(() => h.handleSetMachineHold({ machineId: 7, hold: true, reason: "x y z" }));
  const m = state.machineLog[0];
  assert.equal(m.holdActive, true); assert.equal(m.holdReason, "x y z"); assert.equal(m.holdBy, "u-a");
  assert.equal(m.history[m.history.length - 1].kind, "hold");
  assert.equal(audited[audited.length - 1].type, "machine_hold_set");
});

// ── (2) safe window.open targets ─────────────────────────────────────────
test("safeOpenUrl allows only http(s) and http(s)-origin blob: URLs", async () => {
  const { safeOpenUrl, safeDataOpenType } = await import("../src/utils/safeUrl.js");
  assert.equal(safeOpenUrl("https://x.supabase.co/storage/v1/object/sign/a.pdf?token=1"), "https://x.supabase.co/storage/v1/object/sign/a.pdf?token=1");
  assert.equal(safeOpenUrl("http://example.com/a"), "http://example.com/a");
  assert.equal(safeOpenUrl("blob:https://erp.example.com/1b2c-3d4e"), "blob:https://erp.example.com/1b2c-3d4e");
  assert.equal(safeOpenUrl("blob:http://127.0.0.1:4173/abcd"), "blob:http://127.0.0.1:4173/abcd");
  for (const bad of ["javascript:alert(1)", " JavaScript:alert(1)", "java\tscript:alert(1)", "data:text/html,<script>alert(1)</script>",
                     "data:image/png;base64,AAAA", "blob:null/abcd", "blob:javascript:alert(1)", "vbscript:x", "file:///etc/passwd", "", null, undefined, 42, {}]) {
    assert.equal(safeOpenUrl(bad), "", String(bad));
  }
  assert.equal(safeDataOpenType("data:image/png;base64,AAAA"), "image/png");
  assert.equal(safeDataOpenType("data:application/pdf;base64,AAAA"), "application/pdf");
  assert.equal(safeDataOpenType("data:text/plain,hi"), "text/plain");
  for (const bad of ["data:text/html,<b>", "data:image/svg+xml,<svg/>", "data:application/javascript,x", "https://x.com/a.png", "", null]) {
    assert.equal(safeDataOpenType(bad), "", String(bad));
  }
});

test("Machine Tracker parts.jsx: every window.open target goes through safeOpenUrl", () => {
  const src = readSrc("src/modules/machine-tracker/parts.jsx");
  assert.match(src, /import \{ safeOpenUrl, safeDataOpenType \} from "\.\.\/\.\.\/utils\/safeUrl\.js";/);
  assert.doesNotMatch(src, /window\.open\(attachment\.storagePath/, "a raw data: URL is never opened");
  assert.match(src, /const url = safeOpenUrl\(await signedUrlFor\(attachment\)\);/);
  assert.match(src, /const href = safeOpenUrl\(URL\.createObjectURL\(/);
  const opens = src.match(/window\.open\(([^,]+),/g) || [];
  assert.ok(opens.length >= 1);
  for (const o of opens) assert.match(o, /window\.open\((url|href),/, o);
});

// ── (3) display fixes ────────────────────────────────────────────────────
test("Pending-job copy says Trial → Ready needs every job closed (matches readyRules, owner 2026-12-09 12:14)", () => {
  // 2026-12-17: the Report-issue popup moved verbatim to RaiseIssueModal.jsx (pure move)
  const src = readSrc("src/modules/machine-tracker/MachinePage.jsx") + "\n" + readSrc("src/modules/machine-tracker/RaiseIssueModal.jsx");
  assert.match(src, /hint="parts and work still open — never blocks a transfer, except Trial → Ready \(Ready needs every job closed\)"/);
  assert.match(src, /Tracked until fixed — it never blocks Finish &amp; Transfer, except Trial → Ready \(Ready needs every job closed\)\./);
});

test("Late Accept sheet counts the late reason as a step (progress bar + left-to-do footer)", async () => {
  const src = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(src, /const steps = \[\.\.\.\(acceptLateNow\(handover\) \? \[!!String\(acceptModal\.holdReason \|\| ""\)\.trim\(\)\] : \[\]\),/);
  assert.match(src, /needLateReason: acceptLateNow\(handover\) && !String\(acceptModal\.holdReason \|\| ""\)\.trim\(\),\n\s+checksLeft: hasChecklist \? validateChecklistAnswers\(acceptModal\.checklistAnswers/);
  const { leftToDoText } = await import("../src/modules/machine-tracker/mtMotion.js");
  assert.equal(leftToDoText({ needLateReason: true, signLeft: true }), "Write why it is late · then sign above");
});

test("Checklist: ticking a point clears its red outline at once", () => {
  const src = readSrc("src/modules/machine-tracker/checklists.jsx");
  assert.match(src, /if \(v\) \{ try \{ e\.currentTarget\.closest\("\[data-check-row\]"\)\?\.classList\.remove\("field-bad"\); \} catch/);
});

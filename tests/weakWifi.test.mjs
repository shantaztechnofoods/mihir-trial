// 2026-12-06 (weak-wifi safety) — request timeout, stale refetch flag,
// half-saved Accept resume, auto-repair scope, transfer follow-up retry,
// popup draft kept until a fully successful save.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { makeTimeoutFetch, timeoutForRequest, REQUEST_TIMEOUT_MS, UPLOAD_TIMEOUT_MS, FUNCTION_TIMEOUT_MS } from "../src/supabase/timeoutFetch.js";
import { markStaleList, isStaleList } from "../src/utils/fetchAll.js";
import { canResumeAccept, shouldAutoRepairStuckAccept, runPendingSaves, partialSaveText } from "../src/utils/handoverLogic.js";
import { shouldClearDraftOnClose, acceptExtrasDone, markAcceptExtrasDone } from "../src/modules/machine-tracker/mtDraft.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test("timeoutFetch: a hung request rejects with a timeout error", async () => {
  const hang = (_u, init) => new Promise((_r, rej) => init.signal.addEventListener("abort", () => rej(new Error("aborted"))));
  const f = makeTimeoutFetch(hang, { request: 30 });
  await assert.rejects(f("https://x.supabase.co/rest/v1/machine_log"), (e) => e.name === "TimeoutError" && /did not answer in time/.test(e.message));
});

test("timeoutFetch: a fast answer passes through and the caller's abort still works", async () => {
  const ok = async () => ({ ok: true, status: 200 });
  assert.equal((await makeTimeoutFetch(ok, { request: 50 })("https://x/rest/v1/a")).status, 200);
  const hang = (_u, init) => new Promise((_r, rej) => init.signal.addEventListener("abort", () => rej(new Error("caller-abort"))));
  const ctl = new AbortController();
  const p = makeTimeoutFetch(hang, { request: 5000 })("https://x/rest/v1/a", { signal: ctl.signal });
  ctl.abort();
  await assert.rejects(p, /caller-abort/);
});

test("timeoutForRequest: uploads and Edge Functions get longer limits", () => {
  assert.equal(timeoutForRequest("https://x/rest/v1/handover_events", { method: "PATCH" }), REQUEST_TIMEOUT_MS);
  assert.equal(REQUEST_TIMEOUT_MS, 20000);
  assert.equal(timeoutForRequest("https://x/storage/v1/object/attachments/a.jpg", { method: "POST" }), UPLOAD_TIMEOUT_MS);
  assert.equal(timeoutForRequest("https://x/storage/v1/object/attachments/a.jpg", { method: "GET" }), REQUEST_TIMEOUT_MS);
  assert.equal(timeoutForRequest("https://x/functions/v1/ai-assistant", { method: "POST" }), FUNCTION_TIMEOUT_MS);
});

test("supabase client uses the timeout fetch", () => {
  const src = read("src/supabase/client.js");
  assert.match(src, /global:\s*\{\s*fetch:\s*makeTimeoutFetch\(/);
});

test("stale list flag: invisible to JSON, readable by refetch callers", () => {
  const a = markStaleList([{ id: 1 }]);
  assert.equal(isStaleList(a), true);
  assert.equal(isStaleList([{ id: 1 }]), false);
  assert.equal(JSON.stringify(a), '[{"id":1}]');
  assert.deepEqual([...a], [{ id: 1 }]);
});

test("stores flag the cache fallback; refetches keep the live list", () => {
  assert.match(read("src/stores/machinesStore.js"), /machines:load\] failed", error\); return markStaleList\(getLocal\(\)\)/);
  assert.match(read("src/stores/handoverStore.js"), /handovers:load\] failed", error\); return markStaleList\(getLocal\(\)\)/);
  const app = read("src/app/App.jsx");
  assert.match(app, /fetchMachines\(\), \(m\) => m && !isStaleList\(m\) && setMachineLog\((adoptShared\()?m\)/);  // perf/smooth-ops: adoptShared keeps unchanged rows; the stale guard stays
  assert.match(app, /if \(h && !isStaleList\(h\)\) setHandovers\((adoptShared\()?h\)/);
  assert.match(read("src/modules/machine-tracker/handlers.js"), /Array\.isArray\(fresh\) && fresh\.stale/);
});

test("canResumeAccept: only an accept by THIS user whose machine has not moved", () => {
  const h = { id: "h1", status: "accepted", acceptedBy: "u1" };
  assert.equal(canResumeAccept(h, { pendingHandoverId: "h1" }, "u1"), true);
  assert.equal(canResumeAccept(h, { pendingHandoverId: "h1" }, "u2"), false);
  assert.equal(canResumeAccept(h, { pendingHandoverId: null }, "u1"), false);
  assert.equal(canResumeAccept({ ...h, status: "pending" }, { pendingHandoverId: "h1" }, "u1"), false);
  assert.equal(canResumeAccept(h, null, "u1"), false);
});

test("auto-repair runs only on the receiving department's devices (or the accepter's)", () => {
  const h = { id: "h1", toDepartment: "Electrical", acceptedBy: "u9" };
  assert.equal(shouldAutoRepairStuckAccept({ id: "u1", departments: ["Electrical"] }, h), true);
  assert.equal(shouldAutoRepairStuckAccept({ id: "u2", departments: ["Mechanical"] }, h), false);
  // 2026-12-07 (fix/mt-regressions): a user without departments (unscoped, e.g. an admin) repairs again, as before #403.
  assert.equal(shouldAutoRepairStuckAccept({ id: "u3", departments: [] }, h), true);
  assert.equal(shouldAutoRepairStuckAccept({ id: "u9", departments: [] }, h), true);
  assert.match(read("src/app/App.jsx"), /if \(!shouldAutoRepairStuckAccept\(currentUser, handover, authCanDo\)\) return;/);
});

test("runPendingSaves keeps the failed tasks for retry; partialSaveText words it", async () => {
  let n = 0;
  const tasks = [
    { kind: "checklist", label: "Before Dispatch", run: async () => ({ success: true }) },
    { kind: "job", label: "Motor", run: async () => { n++; return n > 1 ? { success: true } : { success: false, error: "timeout" }; } },
    { kind: "job", label: "Panel", run: async () => { throw new Error("network"); } },
  ];
  const r = await runPendingSaves(tasks);
  assert.equal(r.ok, false);
  assert.deepEqual(r.failed.map((t) => t.label), ["Motor", "Panel"]);
  assert.equal(r.failed[1].error, "network");
  assert.equal(partialSaveText(r.failed), "Sent, but 2 jobs not saved — tap to retry");
  assert.equal(partialSaveText([{ kind: "checklist" }, { kind: "job" }]), "Sent, but the checklist and 1 job not saved — tap to retry");
  assert.equal(partialSaveText([]), "");
  const again = await runPendingSaves(r.failed);
  assert.deepEqual(again.failed.map((t) => t.label), ["Panel"]);
});

test("transfer: partial follow-up failure is not a plain success; guard freed at once on failure", () => {
  const src = read("src/modules/machine-tracker/handlers.js");
  assert.match(src, /failedSaves: saved\.failed, retryFailedSaves:/);
  assert.match(src, /if \(guard\.added && \(!out \|\| out\.success === false\)\) transferringRef\.current\.delete\(args\.machineId\)/);
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /offerFollowUpRetry\(res, /);
});

test("accept: receiver's follow-up writes run even when the machine move fails, once per hand-over", () => {
  const src = read("src/modules/machine-tracker/handlers.js");
  const i = src.indexOf("const promote = await promoteAcceptedMachine(handover, machine");
  const extras = src.indexOf("await saveAcceptExtras();", i);
  const fail = src.indexOf("if (!promote.success) {", i);
  assert.ok(i > 0 && extras > i && fail > extras, "extras are saved before the half-accept return");
  assert.match(src, /halfAccepted: true, handover: accRes\.handover/);
  const st = memStore();
  assert.equal(acceptExtrasDone(st, "h1"), false);
  markAcceptExtrasDone(st, "h1");
  assert.equal(acceptExtrasDone(st, "h1"), true);
  assert.equal(acceptExtrasDone(st, "h2"), false);
});

test("accept sheet: stays open on a half-saved accept and busy always resets", () => {
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /live\.status !== "pending" && !canResumeAccept\(live, liveMachine, currentUser, canDo\)/);
  assert.match(page, /res && res\.halfAccepted && res\.handover \? \{ handover: res\.handover \}/);
  assert.match(page, /\} catch \(e\) \{\n\s*res = \{ success: false, error: \(e && e\.message\) \|\| "Accept failed\." \};/);
});

test("draft: kept while open (not only offline), cleared only after a full save", () => {
  assert.equal(shouldClearDraftOnClose({ saved: true }), true);
  assert.equal(shouldClearDraftOnClose({ saved: false, failed: true }), false);
  assert.equal(shouldClearDraftOnClose({ saved: false, failed: false }), true);   // plain cancel
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.doesNotMatch(page, /if \(online \|\| !acceptModal/);
  assert.doesNotMatch(page, /if \(online \|\| !finishModal/);
});

// ── PR #403 review: idempotent writes (no duplicate hand-over / jobs) ──────
import { isAdoptableHandover, newSendKey, findSameJob, idempotentSave } from "../src/utils/handoverLogic.js";

test("isAdoptableHandover: only this user's pending hand-over of the same machine and hop", () => {
  const m = { machineId: 7, fromDepartment: "Mechanical", toDepartment: "Electrical", userId: "u1" };
  const h = { id: 99, status: "pending", machineId: 7, fromDepartment: "Mechanical", toDepartment: "Electrical", sentBy: "u1" };
  assert.equal(isAdoptableHandover(h, m), true);
  assert.equal(isAdoptableHandover({ ...h, sentBy: "u2" }, m), false);
  assert.equal(isAdoptableHandover({ ...h, status: "accepted" }, m), false);
  assert.equal(isAdoptableHandover({ ...h, toDepartment: "Trial" }, m), false);
  assert.equal(isAdoptableHandover({ ...h, machineId: 8 }, m), false);
  assert.equal(isAdoptableHandover(null, m), false);
});

test("newSendKey: unique per send", () => {
  const a = newSendKey(1000, () => 0.1), b = newSendKey(1000, () => 0.2);
  assert.match(a, /^send-/);
  assert.notEqual(a, b);
});

// A fake DB + a create that commits on the server but whose answer is lost
// (the 20 s timeout) — the weak-wifi case the review flagged.
function fakeDb() {
  const rows = [];
  let lose = 1;   // the first insert commits, but the client sees a timeout
  return {
    rows,
    create: async (row) => {
      if (row.unique && rows.some((r) => r.status === "pending" && r.machineId === row.machineId)) return { success: false, error: "duplicate key value (one pending per machine)" };
      const saved = { id: rows.length + 1, status: "pending", ...row };
      rows.push(saved);
      if (lose-- > 0) throw new Error("The server did not answer in time");
      return { success: true, item: saved };
    },
  };
}

test("duplicate transfer: a retried owed-job save after a lost answer adopts the committed row (1 row, not 2)", async () => {
  const db = fakeDb();
  const spec = { machineId: 7, raisedInHandoverId: 99, description: "Motor  bracket", kind: "owed", assignedDepartment: "Mechanical" };
  const save = idempotentSave({
    find: async () => ({ success: true, found: findSameJob(db.rows, { ...spec, description: "motor bracket" }) }),
    create: () => db.create(spec),
  });
  const r = await runPendingSaves([{ kind: "job", label: "Motor bracket", run: save }]);
  assert.equal(r.ok, false, "first try reports the timeout");
  const again = await runPendingSaves(r.failed);       // the worker taps Retry
  assert.equal(again.ok, true);
  assert.equal(db.rows.length, 1, "no duplicate pending job");
});

test("duplicate transfer: a retry whose look-up fails refuses instead of inserting blindly", async () => {
  let inserts = 0;
  const save = idempotentSave({ find: async () => ({ success: false, error: "offline" }), create: async () => { inserts++; return { success: inserts > 1 }; } });
  assert.equal((await save()).success, false);
  const second = await save();
  assert.equal(second.success, false);
  assert.match(second.error, /offline/);
  assert.equal(inserts, 1);
});

test("duplicate transfer: checkFirst adopts on the very first call (adopted hand-over)", async () => {
  let inserts = 0;
  const save = idempotentSave({ checkFirst: true, find: async () => ({ success: true, found: { id: 5 } }), create: async () => { inserts++; return { success: true }; } });
  const r = await save();
  assert.equal(r.adopted, true);
  assert.equal(inserts, 0);
});

test("duplicate transfer: Finish & Transfer reuses one send key and adopts its own committed hand-over", () => {
  const src = read("src/modules/machine-tracker/handlers.js");
  // retry of an attempted send: fresh DB look-up first; read error refuses
  assert.match(src, /if \(retryOfSend && !adopt\) \{\n\s*const found = await fetchPendingHandoverForMachine\(machineId\);\n\s*if \(!found\.success\) return \{ success: false/);
  // a failed create (timeout after commit / one-pending index) adopts its own row
  // 2026-12-07 (fix/mt-regressions): a FIRST-try "already in progress" is refused before the look-up (02 #3).
  assert.match(src, /let res = adopt \? \{ success: true, handover: adopt, adopted: true \} : await handoverCreate\(payload\);\n\s*if \(!res\.success\) \{\n[\s\S]{0,600}if \(!mayAdoptAfterCreateFailure\(\{ retryOfSend, error: res\.error \}\)\) return \{ success: false, error: SENT_ELSEWHERE_MSG \};\n\s*const found = await fetchPendingHandoverForMachine\(machineId\);\n\s*if \(found\.success && isAdoptableHandover\(found\.handover, adoptMatch\)\)/);
  // the job saves are idempotent (Retry never inserts a second job)
  assert.match(src, /const saveJob = idempotentSave\(\{\n\s*checkFirst: !!res\.adopted,/);
  assert.match(src, /setHandovers\(\(prev\) => \[res\.handover, \.\.\.prev\.filter\(\(h\) => !sameId\(h\.id, res\.handover\.id\)\)\]\)/);
  const page = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /const sendKey = finishModal\.sendKey \|\| newSendKey\(\);/);
  assert.match(page, /actingMainEmployeeId: null,\n\s*sendKey,/);
});

test("half-saved accept: each follow-up part is marked done only after it saved", () => {
  const src = read("src/modules/machine-tracker/handlers.js");
  assert.doesNotMatch(src, /await saveAcceptExtras\(\);\n\s*markAcceptExtrasDone/);
  assert.match(src, /if \(r\.success\) markPart\(key\);/);
  assert.match(src, /if \(cr\.success\) \{\n\s*markPart\("checklist"\);/);
  assert.match(src, /if \(ratingRes\.success\) \{\n\s*markPart\("rating"\);/);
  assert.match(src, /checkFirst: resumeAccept,/);
});

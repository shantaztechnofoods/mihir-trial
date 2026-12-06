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
  assert.match(app, /fetchMachines\(\), \(m\) => m && !isStaleList\(m\) && setMachineLog\(m\)/);
  assert.match(app, /if \(h && !isStaleList\(h\)\) setHandovers\(h\)/);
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
  assert.equal(shouldAutoRepairStuckAccept({ id: "u3", departments: [] }, h), false);
  assert.equal(shouldAutoRepairStuckAccept({ id: "u9", departments: [] }, h), true);
  assert.match(read("src/app/App.jsx"), /if \(!shouldAutoRepairStuckAccept\(currentUser, handover\)\) return;/);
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
  assert.match(page, /live\.status !== "pending" && !canResumeAccept\(live, liveMachine, currentUser\?\.id\)/);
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

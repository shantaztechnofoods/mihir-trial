// Pending Jobs checklist + "Mark selected done" (owner item 5, 2026-12-15 23:20:
// "1 2 3 और 8 नहीं करना है, मतलब 4 5 6 7 करना है"). The bulk action must call the
// EXISTING per-job done handler once per ticked row, and only rows that show
// today's per-row done button may be ticked (same canCompleteJob gate).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  jobCheckTitle, jobCheckMeta, jobCanBulkDone, togglePick, livePicks, bulkDoneDefaultNote, runMarkSelectedDone, runBulkGuarded,
} from "../src/modules/pending-jobs/jobChecklist.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const work = (o = {}) => ({ id: 1, status: "open", description: "Tighten frame bolts", assignedDepartment: "Assembly", reason: "need longer bolts", ...o });
const part = (o = {}) => ({ id: 2, status: "open", description: "Missing part: Motor coupling", itemName: "Motor coupling", qty: 2, receivedQty: 0, assignedDepartment: "Stores", ...o });
const yes = () => true, no = () => false;

test("title: work = what is pending; part = the part name × qty", () => {
  assert.equal(jobCheckTitle(work()), "Tighten frame bolts");
  assert.equal(jobCheckTitle(part()), "Motor coupling × 2");
  assert.equal(jobCheckTitle(part({ qty: null, itemName: "", itemCode: "CTL-24V" })), "CTL-24V");
  assert.equal(jobCheckTitle(null), "");
});

test("one muted line: department · reason, or what it waits for; 'N left' on a partial part; Done when done", () => {
  assert.equal(jobCheckMeta(work()), "Assembly · need longer bolts");
  assert.equal(jobCheckMeta(work({ reason: "" })), "Assembly · Waiting for work");
  assert.equal(jobCheckMeta(part()), "Stores · Waiting for part");
  assert.equal(jobCheckMeta(part({ qty: 5, receivedQty: 3 })), "Stores · 2 left");
  assert.equal(jobCheckMeta(part({ qty: 2, receivedQty: 2 })), "Stores · Part here · close the job");
  assert.equal(jobCheckMeta(work({ status: "resolved" })), "Assembly · Done");
  assert.equal(jobCheckMeta(work({ assignedDepartment: "" , reason: "x" })), "Unassigned · x");
});

test("only rows with today's per-row done button can be ticked (same canComplete gate)", () => {
  assert.equal(jobCanBulkDone(work(), yes), true, "open work → Work completed");
  assert.equal(jobCanBulkDone(work(), no), false, "no permission → no tick");
  assert.equal(jobCanBulkDone(work(), undefined), false, "no gate → no tick");
  assert.equal(jobCanBulkDone(work({ status: "resolved" }), yes), false, "already done");
  assert.equal(jobCanBulkDone(part(), yes), false, "a part still to arrive needs Part received");
  assert.equal(jobCanBulkDone(part({ receivedQty: 2 }), yes), true, "fully received part → Close job");
  assert.equal(jobCanBulkDone(part({ qty: 0 }), yes), true, "qty 0 part → Close job (E1)");
  let asked = null; jobCanBulkDone(work({ id: 9 }), (p) => { asked = p.id; return true; });
  assert.equal(asked, 9, "the gate is asked about that exact job");
});

test("ticks toggle and drop out once a row cannot be done any more", () => {
  assert.deepEqual(togglePick([], 1), [1]);
  assert.deepEqual(togglePick([1, 2], "1"), [2], "ids compare as strings");
  assert.deepEqual(togglePick(undefined, 3), [3]);
  const jobs = [work({ id: 1 }), work({ id: 2, status: "resolved" }), part({ id: 3 })];
  assert.deepEqual(livePicks([1, 2, 3, 4], jobs, yes), [1]);
  assert.deepEqual(livePicks([1], jobs, no), []);
});

test("the remark starts as Close job's note only when every ticked row is a fully received part", () => {
  assert.equal(bulkDoneDefaultNote([part({ receivedQty: 2 })]), "Part fully received");
  assert.equal(bulkDoneDefaultNote([part({ receivedQty: 2 }), work()]), "");
  assert.equal(bulkDoneDefaultNote([]), "");
});

test("Mark selected done calls the existing handler once per row, in order, with the remark; failures are reported, not thrown", async () => {
  const calls = [];
  const resolve = async (id, opts) => { calls.push([id, opts.notes]); if (id === 2) return { success: false, error: "Only Mechanical or an admin can complete this job." }; if (id === 3) throw new Error("offline"); return { success: true }; };
  const prog = [];
  const r = await runMarkSelectedDone({ ids: [1, 2, 3, 4], resolve, notes: "guard fixed", onProgress: (i, n) => prog.push(`${i}/${n}`) });
  assert.deepEqual(calls, [[1, "guard fixed"], [2, "guard fixed"], [3, "guard fixed"], [4, "guard fixed"]]);
  assert.deepEqual(r.done, [1, 4]);
  assert.deepEqual(r.failed, [{ id: 2, error: "Only Mechanical or an admin can complete this job." }, { id: 3, error: "offline" }]);
  assert.deepEqual(prog, ["1/4", "2/4", "3/4", "4/4"]);
  const none = await runMarkSelectedDone({ ids: [7], resolve: null, notes: "x" });
  assert.deepEqual(none, { done: [], failed: [{ id: 7, error: "Not available." }] });
});

test("the drawer wires the checklist to the existing handler and gate (no new DB logic, no new permission)", () => {
  const MP = read("src/modules/machine-tracker/MachinePage.jsx");
  const JC = read("src/modules/pending-jobs/JobChecklist.jsx");
  assert.match(MP, /<JobsDrawerDoneBar jobs=\{all\} machine=\{m\} pick=\{pickFor\(jobsPick\)\} setPick=\{setPick\} canComplete=\{canCompleteJob\} resolve=\{onResolvePendingItem\}/, "bulk = the existing onResolvePendingItem, gate = canCompleteJob");
  assert.match(JC, /runMarkSelectedDone\(\{ ids, resolve, notes, onProgress \}\)/);
  assert.match(JC, /jobCanBulkDone\(p, canComplete\)/);
  assert.match(MP, /canTick=\{\(p\) => !!onResolvePendingItem && jobCanBulkDone\(p, canCompleteJob\)\}/, "ticks use the per-row canCompleteJob gate");
  assert.match(MP, /renderJobBoard\(all, \{ detailsKey: "drawer-completed" \}\)/);
  assert.match(MP, /const group = detailsKey === "drawer-completed" \? renderCheckGroup : renderJobGroup;/, "only the drawer uses the checklist");
  assert.match(MP, /renderJobBoard\(allJobsScoped, \{ detailsKey: "completed" \}\)/, "the Pending Jobs tab keeps its layout");
  // Every per-row action stays reachable in the checklist rows.
  assert.match(MP, /renderActions=\{jobActions\} renderDetail=\{jobDetail\} renderOrigin=\{jobOrigin\}/);
  const acts = MP.slice(MP.indexOf("const jobActions"), MP.indexOf("const renderCheckGroup"));
  for (const s of ["📦 Part received", "Work completed", "Close job", "canCompleteJob(p)", "canReceiveJob(p)"]) assert.ok(acts.includes(s), s);
  assert.match(JC, /data-job-row=\{p\.id\}/, "rows keep the data-job-row hook");
  assert.match(JC, /Pending jobs · \{m\?\.bomKey/, "machine named once in the header");
  const bar = read("src/modules/pending-jobs/MarkSelectedDoneBar.jsx");
  assert.match(bar, /Mark selected done/);
  assert.doesNotMatch(bar, /disabled=\{[^}]*count/, "the main button is never disabled for an empty selection (it flags the tick box)");
  const css = read("src/modules/pending-jobs/jobChecklist.css");
  assert.match(css, /prefers-reduced-motion: reduce/);
  assert.match(css, /\.pjc-row\.is-done \.pjc-title \{[^}]*line-through/);
  assert.doesNotMatch(css, /transition:\s*all/);
});

test("the bar's run can never stay stuck on 'Please wait': busy is switched off even when a call throws", async () => {
  const seen = [];
  const r = await runBulkGuarded({ onRun: async () => { throw new Error("network down"); }, notes: "x", setBusy: (on) => seen.push(on) });
  assert.deepEqual(seen, [true, false], "busy on, then off in finally");
  assert.deepEqual(r, { done: [], failed: [{ id: null, error: "network down" }] }, "a throw becomes a NOT SAVED result");
  const seen2 = []; let got = null;
  const ok = await runBulkGuarded({ onRun: async (n, prog) => { got = n; prog(1, 1); return { done: [1], failed: [] }; }, notes: "done it", onProgress: () => seen2.push("p"), setBusy: (on) => seen2.push(on) });
  assert.equal(got, "done it");
  assert.deepEqual(seen2, [true, "p", false]);
  assert.deepEqual(ok, { done: [1], failed: [] });
  const bar = read("src/modules/pending-jobs/MarkSelectedDoneBar.jsx");
  assert.match(bar, /await runBulkGuarded\(\{ onRun,/, "the bar runs through the guarded helper");
});

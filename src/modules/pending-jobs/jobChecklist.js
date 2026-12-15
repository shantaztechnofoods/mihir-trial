// src/modules/pending-jobs/jobChecklist.js — the Pending Jobs drawer as a
// checklist (owner item 5, 2026-12-15 23:20): one row = tick box + short title
// + one muted line (department · reason). "Mark selected done" calls the SAME
// per-job done handler once per ticked row — no new database logic and no new
// permission: a row can be ticked only where today's per-row "Work completed"
// / "Close job" button shows (the same canComplete gate).
// Pure helpers: unit-tested in tests/pendingJobsChecklist.test.mjs.
import { pendingItemIsPart, pendingItemIsDone, pendingItemRemaining } from "../../stores/pendingItemsStore.js";
import { pendingJobNeedsClose as partAllHere } from "./pendingJobs.js";   // = pendingJobNeedsClose (the per-row Close job rule)

const s = (v) => String(v ?? "").trim();

// Short title: a part job is named by its part (× qty); work by what is pending.
export const jobCheckTitle = (p) => {
  if (!p) return "";
  const part = s(p.itemName) || s(p.itemCode);
  if (pendingItemIsPart(p) && part) {
    const q = p.qty == null || p.qty === "" ? null : Number(p.qty);
    return q != null && Number.isFinite(q) && q > 0 ? `${part} × ${q}` : part;
  }
  return s(p.description) || part || "Pending job";
};

// One muted line: department · reason (or what the row is waiting for).
export const jobCheckMeta = (p) => {
  if (!p) return "";
  const dept = s(p.assignedDepartment) || "Unassigned";
  if (pendingItemIsDone(p)) return `${dept} · Done`;
  const isPart = pendingItemIsPart(p);
  const left = isPart ? pendingItemRemaining(p) : null;
  const got = Number(p.receivedQty) || 0;
  const bits = [dept];
  if (isPart && partAllHere(p)) bits.push("Part here · close the job");
  else if (isPart && got > 0 && left != null) bits.push(`${left} left`);
  const why = s(p.reason);
  if (why) bits.push(why);
  else if (bits.length === 1) bits.push(isPart ? "Waiting for part" : "Waiting for work");
  return bits.join(" · ");
};

// May this row be ticked for "Mark selected done"? Exactly the rows that show
// today's per-row done button: open work (Work completed) or a part whose
// quantity is all here (Close job). A part still to arrive needs Part received.
export const jobCanBulkDone = (p, canComplete) =>
  !!p && p.status === "open" && typeof canComplete === "function" && !!canComplete(p)
  && (!pendingItemIsPart(p) || partAllHere(p));

const key = (id) => String(id);

// Tick / untick one row (ids kept as given; compared as strings).
export const togglePick = (ids, id) => {
  const list = Array.isArray(ids) ? ids : [];
  return list.some((x) => key(x) === key(id)) ? list.filter((x) => key(x) !== key(id)) : [...list, id];
};

// Keep only ticks that can still be marked done (a row closed elsewhere drops out).
export const livePicks = (ids, jobs, canComplete) => {
  const ok = new Set((Array.isArray(jobs) ? jobs : []).filter((p) => jobCanBulkDone(p, canComplete)).map((p) => key(p.id)));
  return (Array.isArray(ids) ? ids : []).filter((x) => ok.has(key(x)));
};

// The remark box starts with the same note today's "Close job" uses when every
// ticked row is a fully received part; otherwise empty (Work completed needs a remark).
export const bulkDoneDefaultNote = (jobs) =>
  Array.isArray(jobs) && jobs.length > 0 && jobs.every(partAllHere) ? "Part fully received" : "";

// Run the existing per-job done handler once per ticked row, one after
// another (the in-flight guard keys on the job id). Never throws.
export async function runMarkSelectedDone({ ids, resolve, notes, onProgress } = {}) {
  const done = [], failed = [];
  const list = Array.isArray(ids) ? ids : [];
  if (typeof resolve !== "function") return { done, failed: list.map((id) => ({ id, error: "Not available." })) };
  for (let i = 0; i < list.length; i += 1) {
    const id = list[i];
    if (typeof onProgress === "function") { try { onProgress(i + 1, list.length); } catch { /* ignore */ } }
    try {
      const r = await resolve(id, { notes });
      if (r && r.success === false) failed.push({ id, error: r.error || "Could not save." });
      else done.push(id);
    } catch (e) {
      failed.push({ id, error: (e && e.message) || "Could not save." });
    }
  }
  return { done, failed };
}

// The bar's run step: busy on, run, busy off ALWAYS (try/finally), so the
// button can never stay on "Please wait" when a call throws. Never throws.
export async function runBulkGuarded({ onRun, notes, onProgress, setBusy } = {}) {
  if (typeof setBusy === "function") setBusy(true);
  try {
    return await onRun(notes, onProgress);
  } catch (e) {
    return { done: [], failed: [{ id: null, error: (e && e.message) || "Could not save." }] };
  } finally {
    if (typeof setBusy === "function") setBusy(false);
  }
}

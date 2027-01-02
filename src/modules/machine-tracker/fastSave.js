// 2027-01-01 (owner 16:08 IST) — fast Machine Tracker buttons (own chunk, loaded through fastCore.loadFast and
// prefetched on idle): "बटन तेज करने में ... कंफर्म दबाते ही हो गए ... सेव पीछे चलता रहेगा।"
// Same rows, same rules, same audit: only WHEN the sheet closes changes. Unit-tested: tests/mtFastButtons.test.mjs.
import { getMySignature } from "../../stores/signaturesStore.js";
import { toast } from "../../shared/ui/toast.js";
import { formatDuration, isRackReleaseHop } from "../../utils/handoverLogic.js";
import { slotLabel } from "../../utils/rackSlots.js";

// The signed-in user's stored signature id (a reference on the accepted hand-over row). It only changes when the
// user saves a new signature, so it is read once per user and kept (10 min safety expiry); remember() updates it
// right after a save. Saves one round trip on every Accept. A failed / empty read is not kept.
export function makeSigIdCache(fetcher, { ttlMs = 10 * 60 * 1000, now = () => Date.now() } = {}) {
  const byUser = new Map();
  return {
    get(userId) {
      if (!userId) return Promise.resolve(null);
      const k = String(userId);
      const hit = byUser.get(k);
      if (hit && now() - hit.at < ttlMs) return hit.promise;
      const promise = Promise.resolve().then(() => fetcher(userId))
        .then((r) => (r && r.success && r.signature ? r.signature.id || null : null)).catch(() => null);
      const entry = { at: now(), promise };
      byUser.set(k, entry);
      promise.then((id) => { if (id == null && byUser.get(k) === entry) byUser.delete(k); });
      return promise;
    },
    remember(userId, id) { if (userId && id) byUser.set(String(userId), { at: now(), promise: Promise.resolve(id) }); },
  };
}
export const mtSigIdCache = makeSigIdCache((userId) => getMySignature(userId));

const sid = (a, b) => a != null && b != null && String(a) === String(b);
// How the hand-over and the machine look right after Confirm, before the server answers.
export function optimisticAcceptRows(handover, machine, { acceptedBy, acceptedByName, signatureSvg, team, nowIso }) {
  const newStage = handover.toDepartment;
  return {
    handover: { ...handover, status: "accepted", acceptedBy, acceptedAt: nowIso, acceptedByName, acceptedInDepartment: newStage,
      acceptedSignatureSvg: signatureSvg || null, acceptedByTeamSnapshot: team || null, optimistic: true },
    machine: machine ? { ...machine, stage: newStage, status: newStage === "Ready" ? "completed" : "active", currentDepartment: newStage,
      departmentEnteredAt: nowIso, pendingHandoverId: null, optimisticAcceptOf: handover.id } : null,
  };
}
// Only rows that are still this optimistic copy are put back (a newer server row is never overwritten).
export const rollbackAcceptHandovers = (list, original) => (list || []).map((h) => (sid(h.id, original.id) && h.optimistic ? original : h));
export const rollbackAcceptMachines = (list, original, handoverId) => (list || []).map((m) => (original && sid(m.id, original.id) && sid(m.optimisticAcceptOf, handoverId) ? original : m));

// Called by handleAcceptHandover once every check passed, right before the hand-over write: the card shows the
// machine accepted, onStarted closes the sheet. Returns undo() — used when the save is refused.
export function startOptimisticAccept({ handover, machine, setHandovers, setMachineLog, onStarted, ...who }) {
  const opt = optimisticAcceptRows(handover, machine, { ...who, nowIso: new Date().toISOString() });
  setHandovers((prev) => prev.map((h) => (sid(h.id, handover.id) ? opt.handover : h)));
  if (machine) setMachineLog((prev) => prev.map((m) => (sid(m.id, machine.id) ? opt.machine : m)));
  try { onStarted(); } catch { /* display only */ }
  return () => {
    setHandovers((prev) => rollbackAcceptHandovers(prev, handover));
    setMachineLog((prev) => rollbackAcceptMachines(prev, machine, handover.id));
  };
}

const store = () => { try { return window.localStorage; } catch { return null; } };
const later = (fn) => { const run = () => { try { fn(); } catch { /* decoration only */ } }; try { requestAnimationFrame(() => setTimeout(run, 0)); } catch { setTimeout(run, 0); } };
const label = (o) => `${o.bomKey}${o.serialNo ? ` · ${o.serialNo}` : ""}`;

// The answer of a fast Accept whose sheet already closed. Success: the same crew memory, draft clear,
// appreciation and toast as the sheet path. Failure: the handler already put the card back; a red message says
// why and "Try again" opens the Accept sheet again with the kept draft (a half-saved accept reopens on the
// accepted hand-over, so pressing Accept again finishes it, as before).
export function fastAcceptAnswer(res, { handover, pendingItemsToRaise = [], acceptTeamMembers = [], acceptingLate = false }, d, t = toast) {
  if (res && res.success !== false) {
    d.writeTeamMemory("accept", handover.toDepartment, acceptTeamMembers.filter(Boolean));
    d.clearDraft(store(), "accept", handover.machineId);
    const n = Number.isFinite(res.raisedJobs) ? res.raisedJobs : pendingItemsToRaise.length;
    later(() => {
      d.appreciate(res, { kind: "accept", user: d.currentUser, toDepartment: handover.toDepartment, onTime: !acceptingLate });
      t.success(`${handover.bomKey} accepted`, { description: `Accepted into ${handover.toDepartment}${handover.serialNo ? ` · S/N ${handover.serialNo}` : ""}${n ? ` · ${n} pending item${n === 1 ? "" : "s"} raised` : ""}` });
    });
    return "saved";
  }
  const again = res && res.halfAccepted && res.handover ? res.handover : handover;
  const id = `mt-accept-fail-${handover.id}`;
  t.error(`${label(handover)} not accepted`, { id, duration: Infinity, description: `${(res && res.error) || "Accept failed."} Your entries are kept.`,
    action: { label: "Try again", onClick: () => { t.dismiss(id); d.reopen(again); } } });
  return "failed";
}

// The answer of a fast Finish & Transfer whose sheet already closed: the same photo save, "tap to retry" for
// follow-ups, draft clear, appreciation and toast as the sheet path. Failure: a red message, and "Try again"
// opens the sheet again with the kept draft and the SAME send key (a retry never makes a second hand-over).
export function fastFinishAnswer(res, { machine, fromDepartment, toDepartment, sendKey, photo, expectedDurationMinutes, isOverrun, overrunMinutes }, d, t = toast) {
  if (!res || res.success === false) {
    const id = `mt-finish-fail-${machine.id}`;
    t.error("Transfer failed", { id, duration: Infinity, description: `${label(machine)}: ${d.failText(res)} Your entries are kept.`,
      action: { label: "Try again", onClick: () => { t.dismiss(id); d.reopen(machine, sendKey); } } });
    return "failed";
  }
  // Same words as the sheet path: a rack machine goes back on its rack, not "sent to Mechanical".
  const backToRack = !!machine.rackSlot && fromDepartment === "Assembly" && isRackReleaseHop(fromDepartment, toDepartment);
  const rackLabel = backToRack ? slotLabel(machine.rackSlot) : "";
  if (photo) d.savePhoto({ onUpload: d.onUpload, file: photo, machineId: machine.id, fromDepartment, toDepartment, handoverId: res.handover?.id })
    .then((x) => { if (x && x.success === false) d.showToast("Photo not saved", `${machine.bomKey} was sent. ${d.failText(x)}`, "warning"); });
  if (Array.isArray(res.failedSaves) && res.failedSaves.length > 0) { d.offerRetry(res, d.finishVerb({ bomKey: machine.bomKey, toDepartment, backToRack, rackLabel }), res.handover?.id); return "partial"; }
  d.clearDraft(store(), "finish", machine.id);
  later(() => {
    d.appreciate(res, { kind: backToRack ? "rack" : "transfer", user: d.currentUser, toDepartment, onTime: expectedDurationMinutes > 0 && !isOverrun });
    t.success(backToRack ? `${machine.bomKey}${machine.serialNo ? ` — ${machine.serialNo}` : ""} · Assembled · Ready` : `${machine.bomKey} sent to ${toDepartment}`,
      { description: backToRack ? `Back on ${rackLabel} — ${toDepartment} takes it from the rack`
        : `${machine.serialNo ? `S/N ${machine.serialNo} · ` : ""}${overrunMinutes > 0 ? `Awaiting accept · Overrun ${formatDuration(overrunMinutes)}` : "Awaiting accept"}` });
  });
  return "saved";
}

// 2027-01-01 (owner 16:08, fast buttons) — a task list marked `together = true` (a FIRST send: nothing adopted, each
// row has its own key and none reads another) is saved at the same time, not one after another; the answers are read
// in the same order, so `failed` keeps the task order. Unmarked lists go to the shared one-by-one runPendingSaves.
// Lives here (own lazy chunk), not in utils/handoverLogic.js, to keep the shared App chunk inside its budget.
export async function runSaves(tasks, runOneByOne) {
  if (!(Array.isArray(tasks) && tasks.together === true)) return runOneByOne(tasks);
  const started = tasks.map((t) => t && typeof t.run === "function" && Promise.resolve().then(t.run).catch((e) => ({ success: false, error: (e && e.message) || String(e) })));
  const failed = [];
  for (const [i, t] of tasks.entries()) {
    if (!t || typeof t.run !== "function") continue;
    let r;
    try { r = await started[i]; } catch (e) { r = { success: false, error: (e && e.message) || String(e) }; }
    if (!r || !r.success) failed.push({ ...t, error: (r && r.error) || "unknown error" });
  }
  return { ok: failed.length === 0, failed };
}

// 2027-01-01 (owner 16:08, migration 125) — this chunk is prefetched on idle by the Machine Tracker page; it fetches the
// one-call save code (oneSave.js, own chunk) in turn, so the first Accept / Finish & Transfer does not wait for it.
export const loadOneSave = () => import("./oneSave.js");
try { const t = setTimeout(() => { loadOneSave().catch(() => {}); }, 1500); if (t && typeof t.unref === "function") t.unref(); } catch { /* prefetch only */ }

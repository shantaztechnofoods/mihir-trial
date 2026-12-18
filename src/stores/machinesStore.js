// Machine Log store — public.machine_log
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { fetchAllRows, readLocalJson, markStaleList } from "../utils/fetchAll.js";
import { localIsoDate } from "./localDate.js";
import { scheduleCacheWrite, dropCacheWrite } from "../utils/idleCache.js";

const LOCAL_KEY = "erp_machines";

function toRow(m) {
  const base = {
    issue_id:        m.issueId || null,
    bom_key:         m.bomKey,
    bom_label:       m.bomLabel || null,
    serial_no:       m.serialNo || null,
    stage:           m.stage || "BOM Issued",
    status:          m.status || "active",
    created_date:    m.createdDate   ? toIsoDate(m.createdDate)   : localIsoDate(),
    completed_date:  m.completedDate ? toIsoDate(m.completedDate) : null,
    history:         m.history || [],
  };
  // Migration 021 columns — only set when the caller provided them so the
  // isMissingColumnError retry path (see updateMachine below) still works
  // against pre-021 schemas.
  if (m.currentDepartment     !== undefined) base.current_department    = m.currentDepartment    || null;
  if (m.departmentEnteredAt   !== undefined) base.department_entered_at = m.departmentEnteredAt  || null;
  if (m.pendingHandoverId     !== undefined) base.pending_handover_id   = m.pendingHandoverId    || null;
  // Migration 027 — per-machine department duration overrides. Captured once
  // at BOM Outward. Stripped-on-retry if the schema hasn't been migrated yet.
  if (m.deptDurations         !== undefined) base.dept_durations        = m.deptDurations        || null;
  // Migration 032 — Trial Certificate JSON payload. Saved when the Trial
  // department submits Finish & Transfer → Ready. Stripped-on-retry for
  // pre-032 schemas (isMissingColumnError path in updateMachine).
  if (m.trialCertificate      !== undefined) base.trial_certificate     = m.trialCertificate     || null;
  // Migration 045 — fixed rack slot the machine occupies ("M-10-1#2").
  if (m.rackSlot              !== undefined) base.rack_slot             = m.rackSlot             || null;
  return base;
}
function fromRow(r) {
  return {
    id:             r.id,
    issueId:        r.issue_id || null,
    bomKey:         r.bom_key,
    bomLabel:       r.bom_label || "",
    serialNo:       r.serial_no || "",
    stage:          r.stage,
    status:         r.status,
    createdDate:    r.created_date   || "",
    completedDate:  r.completed_date || null,
    history:        Array.isArray(r.history) ? r.history : [],
    // Migration 021 — nullable before backfill runs; the UI falls back to
    // stage / createdDate when these are blank (see utils/handoverLogic).
    currentDepartment:   r.current_department   || null,
    departmentEnteredAt: r.department_entered_at || null,
    pendingHandoverId:   r.pending_handover_id   || null,
    // Migration 027 — per-machine duration overrides. NULL for legacy rows;
    // the Department Workflow falls back to settings.department_workflow.
    deptDurations:       (r.dept_durations && typeof r.dept_durations === "object") ? r.dept_durations : null,
    // Migration 032 — Trial Certificate payload. NULL for pre-032 rows.
    trialCertificate:    (r.trial_certificate && typeof r.trial_certificate === "object") ? r.trial_certificate : null,
    // Migration 045 — rack slot id, null for legacy rows (placed oldest-first).
    rackSlot:            r.rack_slot || null,
    // Migration 055 — manual ON HOLD (separate from the automatic "hand-over
    // not accepted in time" hold, which is computed from the hand-over).
    holdActive:          r.hold_active === true,
    holdReason:          r.hold_reason || "",
    holdBy:              r.hold_by || null,
    holdAt:              r.hold_at || null,
    // Migration 103 — earlier MAIN serials of this machine (Admin changed it); reports still
    // find rows written under an old serial (rptMachineSerials). Read only; written by the DB.
    formerSerials:       Array.isArray(r.former_serials) ? r.former_serials : [],
    // Migration 104 — machines joined in Trial (M + R, up to 3) share this id; ONE Trial
    // Certificate covers them. Read only; written by join_trial_group / leave_trial_group.
    trialGroupId:        r.trial_group_id || null,
    // Migration 107 — the machine's trial video in Google Drive ({ fileId, url, name, uploadedBy, uploadedAt });
    // uploaded at Trial → Ready before the certificate (owner 2026-12-14 17:56). NULL = none.
    trialVideo:          (r.trial_video && typeof r.trial_video === "object") ? r.trial_video : null,
    // Migration 108 — the rack unit this machine last left and when (server clock). Read only;
    // written by the trigger machine_log_zz_rack_left_stamp. The rack view shows "Not filled for N days".
    rackLeftSlot:        r.rack_left_slot || null,
    rackLeftAt:          r.rack_left_at || null,
    // Migration 114 (owner 2026-12-18 11:18) — the active dispatch + gate pass of a Ready machine (no photo; the
    // photo stays in machine_dispatches). Read only; written by dispatch_machine / undo_machine_dispatch. NULL = not dispatched.
    dispatch:            (r.dispatch && typeof r.dispatch === "object") ? r.dispatch : null,
  };
}

// Detects "column does not exist" / schema-cache errors so updateMachine
// can retry without the migration-021 columns if the operator hasn't run
// the migration yet. Same pattern as posStore / itemsStore.
function isMissingColumnError(err) {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /column .* does not exist|schema cache|could not find the .* column/i.test(err.message || err.details || err.hint || "");
}
function toIsoDate(s) {
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s); if (isNaN(d.getTime())) return null;
  return localIsoDate(d);
}

function getLocal() { return readLocalJson(LOCAL_KEY, []); }
function setLocal(a) { dropCacheWrite(LOCAL_KEY); try { localStorage.setItem(LOCAL_KEY, JSON.stringify(a)); } catch {} }

export async function fetchMachines() {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[machines:load] start", { mode });
  if (!isSupabaseEnabled()) return getLocal();
  const c = getSupabase(); if (!c) return getLocal();
  const { data, error } = await fetchAllRows(() => c.from("machine_log").select("*").order("created_at", { ascending: false }).order("id", { ascending: false }), { tag: "machines:load" });
  // 2026-12-06 (weak-wifi) — the cached copy is flagged `stale` so a refetch
  // caller can keep its live list instead of overwriting it with old data.
  if (error) { console.error("[machines:load] failed", error); return markStaleList(getLocal()); }
  const out = (data || []).map(fromRow);
  scheduleCacheWrite(LOCAL_KEY, out);   // 2026-12-17 (scale): cache written when idle
  console.info("[machines:load] supabase ok", { count: out.length });
  return out;
}

// Fresh single-row read of just a machine's pending_handover_id + status,
// straight from the DB (no local cache). Used as a cross-user race guard
// right before a transfer: if another operator already opened a handover on
// this machine, their write is already in the DB even though our optimistic
// state still shows it free. Returns null in local mode (no other users) and
// on any error (caller then falls back to the optimistic check).
export async function fetchMachineLockState(id) {
  if (!isSupabaseEnabled()) return null;
  const c = getSupabase(); if (!c) return null;
  try {
    const { data, error } = await c
      .from("machine_log")
      .select("pending_handover_id,status,stage")
      .eq("id", id)
      .single();
    if (error) return null;
    return { pendingHandoverId: data?.pending_handover_id ?? null, status: data?.status ?? null, stage: data?.stage ?? null };
  } catch {
    return null;
  }
}

// 2026-12-07 (guard, audit finding 5) — the lock state plus trial_certificate,
// for the Ready accept only (every other caller keeps fetchMachineLockState).
// null when the read fails.
export async function fetchMachineLockStateWithCertificate(id) {
  if (!isSupabaseEnabled()) return null;
  const c = getSupabase(); if (!c) return null;
  try {
    const { data, error } = await c
      .from("machine_log")
      .select("pending_handover_id,status,stage,trial_certificate")
      .eq("id", id)
      .single();
    if (error) return null;
    return { pendingHandoverId: data?.pending_handover_id ?? null, status: data?.status ?? null, stage: data?.stage ?? null,
             trialCertificate: (data?.trial_certificate && typeof data.trial_certificate === "object") ? data.trial_certificate : null };
  } catch {
    return null;
  }
}

export async function createMachine(m) {
  console.info("[machines:create] start", { bomKey: m.bomKey, serialNo: m.serialNo });
  if (!isSupabaseEnabled()) { setLocal([m, ...getLocal()]); return { success: true, machine: m }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const fullRow = toRow(m);
  let { data, error } = await c.from("machine_log").insert(fullRow).select().single();
  if (error && isMissingColumnError(error)) {
    console.warn("[machines:create] optional columns missing (migrations 021 / 027 / 032) — retrying stripped");
    const slim = { ...fullRow };
    delete slim.current_department;
    delete slim.department_entered_at;
    delete slim.pending_handover_id;
    delete slim.dept_durations;
    delete slim.trial_certificate;
    delete slim.rack_slot;
    ({ data, error } = await c.from("machine_log").insert(slim).select().single());
  }
  if (error) { console.error("[machines:create] failed", error); return { success: false, error: error.message }; }
  console.info("[machines:create] ok");
  return { success: true, machine: fromRow(data) };
}

export async function updateMachineBomKey(oldKey, newKey, newLabel) {
  console.info("[machines:updateBomKey] start", { oldKey, newKey });
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().map((m) => m.bomKey !== oldKey ? m : { ...m, bomKey: newKey, bomLabel: newLabel }));
    return { success: true };
  }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // NO zero-row check here, deliberately — unlike updateMachine below. This is
  // a BOM-rename cascade keyed on bom_key, not on a row id: it legitimately
  // updates MANY rows, and ZERO when the renamed BOM has no machines built
  // against it yet. Treating that as an error would make every rename of a
  // fresh BOM report a failure.
  const { error } = await c.from("machine_log").update({ bom_key: newKey, bom_label: newLabel }).eq("bom_key", oldKey);
  if (error) { console.error("[machines:updateBomKey] failed", error); return { success: false, error: error.message }; }
  console.info("[machines:updateBomKey] ok");
  return { success: true };
}

export async function updateMachine(id, updates) {
  console.info("[machines:update] start", { id, fields: Object.keys(updates) });
  if (!isSupabaseEnabled()) { setLocal(getLocal().map((m) => m.id === id ? { ...m, ...updates } : m)); return { success: true }; }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const row = {};
  if (updates.stage              != null) row.stage          = updates.stage;
  if (updates.status             != null) row.status         = updates.status;
  if (updates.completedDate      != null) row.completed_date = toIsoDate(updates.completedDate);
  if (updates.history            != null) row.history        = updates.history;
  // Migration 021 columns (optional)
  if (updates.currentDepartment     !== undefined) row.current_department    = updates.currentDepartment    || null;
  if (updates.departmentEnteredAt   !== undefined) row.department_entered_at = updates.departmentEnteredAt  || null;
  if (updates.pendingHandoverId     !== undefined) row.pending_handover_id   = updates.pendingHandoverId;    // may be null to clear
  // Migration 032 — Trial Certificate payload (optional; strip on retry if schema not yet applied).
  if (updates.trialCertificate      !== undefined) row.trial_certificate     = updates.trialCertificate     || null;
  // Migration 045 — rack slot (may be null to clear).
  if (updates.rackSlot              !== undefined) row.rack_slot             = updates.rackSlot             || null;
  // Migration 055 — manual ON HOLD. The database trigger decides who may do
  // this and stamps hold_by / hold_at itself. Deliberately NOT stripped on the
  // missing-column retry below: a hold that cannot be saved must fail loudly.
  if (updates.holdActive            !== undefined) row.hold_active           = !!updates.holdActive;
  if (updates.holdReason            !== undefined) row.hold_reason           = updates.holdReason           || null;
  // Migration 107 — trial video link (Drive). Deliberately NOT stripped on the missing-column retry
  // below: a video link that cannot be saved must fail loudly (the upload screen then says so).
  if (updates.trialVideo            !== undefined) row.trial_video           = updates.trialVideo           || null;

  // `.select()` is not decoration. Without it, PostgREST answers an UPDATE that
  // matched ZERO rows with no error and no data, and this function reported
  // success for a write that never happened. That is how a machine moved to
  // Assembly on screen, stayed at "BOM Issued" in Postgres, and reverted on the
  // next reload with nothing in the console (2026-10-29).
  //
  // Zero rows has two real causes here: an id that does not exist (see the
  // server-id adoption in handleCreateMachine) and an RLS policy that hides the
  // row from this user. Both must be reported, not swallowed.
  let { data, error } = await c.from("machine_log").update(row).eq("id", id).select("id");
  if (error && isMissingColumnError(error)) {
    console.warn("[machines:update] migration columns missing — retrying without 021/032 columns");
    delete row.current_department;
    delete row.department_entered_at;
    delete row.pending_handover_id;
    delete row.trial_certificate;
    delete row.rack_slot;
    ({ data, error } = await c.from("machine_log").update(row).eq("id", id).select("id"));
  }
  if (error) { console.error("[machines:update] failed", error); return { success: false, error: error.message }; }
  if (!Array.isArray(data) || data.length === 0) {
    const msg = `machine ${id} was not updated — no such row, or it is not visible to this user`;
    console.error("[machines:update] matched no rows", { id });
    return { success: false, error: msg, noRows: true };
  }
  console.info("[machines:update] ok");
  return { success: true };
}

// ── Migration 063 — atomic history append + compare-and-set ─────────────────
// Sending the WHOLE history array lets two people who change one machine at
// the same moment (Hold + stage change) race each other. machine_append_history
// appends only the new entries under a row lock, and — when expectedStage is
// given — refuses (stale) if someone else already moved the machine.
// Before 063 is applied (function missing) this falls back to updateMachine
// with the caller's full history, exactly as before.
export const STALE_MACHINE_MSG = "Someone else just changed this machine — refreshed";
let appendRpcMissing = false;
export function _resetAppendRpcCache() { appendRpcMissing = false; }

export function isMissingFunctionError(err) {
  if (!err) return false;
  if (err.code === "PGRST202" || err.code === "42883") return true;
  return /could not find the function|function .* does not exist/i.test(err.message || err.details || err.hint || "");
}

// camelCase updates → the column names the function accepts. Only keys the
// caller actually set are sent (null is kept: it clears the column).
export function toAppendUpdates(updates = {}) {
  const u = {};
  if (updates.stage               != null)      u.stage                 = updates.stage;
  if (updates.status              != null)      u.status                = updates.status;
  if (updates.completedDate       != null)      u.completed_date        = toIsoDate(updates.completedDate);
  if (updates.currentDepartment   !== undefined) u.current_department    = updates.currentDepartment   || null;
  if (updates.departmentEnteredAt !== undefined) u.department_entered_at = updates.departmentEnteredAt || null;
  if (updates.pendingHandoverId   !== undefined) u.pending_handover_id   = updates.pendingHandoverId ?? null;
  if (updates.holdActive          !== undefined) u.hold_active           = !!updates.holdActive;
  if (updates.holdReason          !== undefined) u.hold_reason           = updates.holdReason || "";
  if (updates.trialCertificate    !== undefined) u.trial_certificate     = updates.trialCertificate || null;
  return u;
}

/**
 * Append history entries (and optionally change workflow columns) safely.
 * @param {*} id machine id
 * @param {{ entries: object[], updates?: object, expectedStage?: string|null,
 *           fullHistory: object[], audit?: object|null }} opts
 *   fullHistory — the complete array the old path would have sent (fallback only).
 *   audit — { type, module, action, ref, serialNo, details } written by the
 *           database in the same transaction (result.audited === true).
 * @returns {Promise<{ success: boolean, stale?: boolean, audited?: boolean, rpc?: boolean, machine?: object, error?: string }>}
 */
export async function appendMachineHistory(id, { entries = [], updates = {}, expectedStage = null, fullHistory, audit = null } = {}) {
  const history = Array.isArray(fullHistory) ? fullHistory : null;
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().map((m) => m.id !== id ? m : { ...m, ...updates, history: history || [...(m.history || []), ...entries] }));
    return { success: true };
  }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  const fallback = () => updateMachine(id, history ? { ...updates, history } : { ...updates });
  if (appendRpcMissing) return fallback();
  let data, error;
  try {
    ({ data, error } = await c.rpc("machine_append_history", {
      p_machine_id:     id,
      p_entries:        entries,
      p_updates:        toAppendUpdates(updates),
      p_expected_stage: expectedStage || null,
      p_audit:          audit ? { type: audit.type, module: audit.module || "Machine", action: audit.action,
                                  ref: audit.ref || null, serial_no: audit.serialNo || null, details: audit.details || {} } : null,
    }));
  } catch (e) { error = e; }
  if (error && isMissingFunctionError(error)) {
    console.warn("[machines:append] migration 063 not applied — using the whole-row update");
    appendRpcMissing = true;
    return fallback();
  }
  if (error) { console.error("[machines:append] failed", error); return { success: false, error: error.message || String(error) }; }
  const machine = data && data.machine ? fromRow(data.machine) : undefined;
  if (data && data.stale) {
    console.warn("[machines:append] stale — machine changed by someone else", { id, expectedStage, now: machine?.stage });
    return { success: false, stale: true, error: STALE_MACHINE_MSG, machine };
  }
  if (!data || data.ok !== true) return { success: false, error: "machine not updated" };
  console.info("[machines:append] ok", { id, entries: entries.length });
  return { success: true, rpc: true, audited: data.audited === true, machine };
}

// ── Migration 082 — release from ON HOLD by any user who can see the machine ──
// machine_release_hold(machine, reason, date) is the narrow database path for
// owner rule 49: it checks the caller is active, can see the machine, the
// machine is held and the reason has 3+ letters, then changes only the hold
// columns, appends one history line and writes the audit row itself.
// The old 063 release (appendMachineHistory with the same options) is used
// when: local mode, a reason shorter than 3 letters (the database would refuse
// it), or 082 is not applied yet (function missing, remembered per session).
// So the release behaves exactly as before until 082 is on the database.
let releaseRpcMissing = false;
export function _resetReleaseRpcCache() { releaseRpcMissing = false; }

/**
 * @param {*} id machine id
 * @param {{ reason: string, date?: string, entries?: object[], fullHistory?: object[], updates?: object, audit?: object }} opts
 *   reason / date go to machine_release_hold; the rest is the 063 fallback call.
 * @returns {Promise<{ success: boolean, audited?: boolean, rpc?: boolean, released?: boolean, machine?: object, error?: string }>}
 */
export async function releaseMachineHold(id, { reason, date = null, ...appendOpts } = {}) {
  const why = String(reason == null ? "" : reason).trim();
  if (!isSupabaseEnabled() || releaseRpcMissing || why.length < 3) return appendMachineHistory(id, appendOpts);
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  let data, error;
  try {
    ({ data, error } = await c.rpc("machine_release_hold", { p_machine_id: id, p_reason: why, p_date: date || null }));
  } catch (e) { error = e; }
  if (error && isMissingFunctionError(error)) {
    console.warn("[machines:release] migration 082 not applied — using the 063 release");
    releaseRpcMissing = true;
    return appendMachineHistory(id, appendOpts);
  }
  if (error) { console.error("[machines:release] failed", error); return { success: false, error: error.message || String(error) }; }
  if (!data || data.ok !== true) return { success: false, error: "machine not released" };
  console.info("[machines:release] ok", { id });
  return { success: true, rpc: true, released: true, audited: data.audited === true, machine: data.machine ? fromRow(data.machine) : undefined };
}

// Feature 3: hard-delete a machine row. Used by the rack remove flow when the
// operator wants to cancel a rack build entirely. The App layer is responsible
// for reversing stock + audit logging BEFORE calling this — this is just the
// row-removal primitive.
export async function deleteMachine(id) {
  console.info("[machines:delete] start", { id });
  if (!isSupabaseEnabled()) {
    setLocal(getLocal().filter((m) => m.id !== id));
    return { success: true };
  }
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  // Same zero-row trap as updateMachine: a DELETE matching nothing is not an
  // error to PostgREST. The rack-remove flow reverses stock and deletes the
  // outward row before calling this, so a silent no-op here leaves a ghost
  // machine on the rack with no materials behind it.
  const { data, error } = await c.from("machine_log").delete().eq("id", id).select("id");
  if (error) { console.error("[machines:delete] failed", error); return { success: false, error: error.message }; }
  if (!Array.isArray(data) || data.length === 0) {
    const msg = `machine ${id} was not deleted — no such row, or it is not visible to this user`;
    console.error("[machines:delete] matched no rows", { id });
    return { success: false, error: msg, noRows: true };
  }
  console.info("[machines:delete] ok");
  return { success: true };
}

// Migration 104 (owner 2026-12-14 13:54 / 13:57 IST) — join two Trial machines into one Trial group
// (M + R, later a 3rd) / take one out. The database functions check who may (Trial Finish &
// Transfer, Admin, Super Admin) and write the audit row (machine_pair_joined / _unjoined).
// Local mode: no database; the handler changes the app's own copy.
export async function joinTrialGroup(machineId, partnerId) {
  if (!isSupabaseEnabled()) return { success: true, local: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  let data, error;
  try { ({ data, error } = await c.rpc("join_trial_group", { p_machine_id: machineId, p_partner_id: partnerId })); } catch (e) { error = e; }
  if (error) { console.error("[machines:trial-group] join failed", error); return { success: false, error: error.message || String(error) }; }
  return { success: true, trialGroupId: data || null };
}
export async function leaveTrialGroup(machineId) {
  if (!isSupabaseEnabled()) return { success: true, local: true };
  const c = getSupabase(); if (!c) return { success: false, error: "no client" };
  let data, error;
  try { ({ data, error } = await c.rpc("leave_trial_group", { p_machine_id: machineId })); } catch (e) { error = e; }
  if (error) { console.error("[machines:trial-group] unjoin failed", error); return { success: false, error: error.message || String(error) }; }
  return { success: true, cleared: Number(data) || 0 };
}

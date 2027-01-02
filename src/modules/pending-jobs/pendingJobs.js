// src/modules/pending-jobs/pendingJobs.js — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.


// ── Pending jobs recorded at a hand-over (2026-10-30) ────────────────────────
// One row per unfinished job or missing part on the machine. `description` is
// what the job is (required); part code, quantity and reason are optional and
// make the job traceable in Pending Jobs. Rows that are entirely empty are
// dropped by the caller. Accepts legacy string rows and upgrades them.
// 2026-11-01 (migration 052) — a pending row can name a part that is not in
// the Item Master, and carries the operator's Critical / Normal call plus the
// part's own (optional) serial number.
export const emptyPendingJob = () => ({ description: "", itemCode: "", itemName: "", qty: "", reason: "", critical: false, partSerialNo: "", criticalMode: "both" });

// criticalMode (Critical = Yes only): "checks" | "serial" | "both" — which extra fields the operator uses.
export const CRITICAL_MODES = [["checks", "Check Points"], ["serial", "Serial Number"], ["both", "Both"]];

export const critModeOf = (r) => (r && ["checks", "serial", "both"].includes(r.criticalMode)) ? r.criticalMode : "both";

// (a row may also carry `saved: true` — set by Save in the Add Pending Item form)
export const normalizePendingJob = (r) => typeof r === "string" ? { ...emptyPendingJob(), description: r } : { ...emptyPendingJob(), ...(r || {}) };

export const pendingJobIsBlank = (r) => { const j = normalizePendingJob(r); return !j.description.trim() && !j.itemCode.trim() && !j.itemName.trim() && !j.reason.trim(); };

// Rows worth saving, with a description guaranteed (a part alone is enough).
// 2026-11-03 — a Finish / Accept pending row is either a 📦 Part (item name +
// quantity) or a 💬 Comment (one line of work, e.g. "cover not painted").
// A comment row is saved exactly like any other WORK pending job: a
// description only — no item code, name or quantity (pendingItemIsPart → false).
export const pendingRowIsComment = (j) => !!j && j.pendingType === "comment";

export const cleanPendingJobs = (rows) => (Array.isArray(rows) ? rows : []).map(normalizePendingJob)
  .filter((j) => !pendingJobIsBlank(j))
  .map((j) => pendingRowIsComment(j) ? ({
    description: j.description.trim(), itemCode: "", itemName: "", qty: null, reason: "",
    critical: false, partSerialNo: "", criticalChecks: null,
    ...(j.assignedDepartment ? { assignedDepartment: j.assignedDepartment } : {}),   // 2026-12-31 (owner 17:23): who must do it
  }) : ({
    description: j.description.trim() || `Missing part: ${j.itemName.trim() || j.itemCode.trim()}${j.qty ? ` × ${j.qty}` : ""}`,
    itemCode: j.itemCode.trim(), itemName: j.itemName.trim(),
    qty: j.qty === "" || j.qty == null ? null : Number(j.qty),
    reason: j.reason.trim(),
    critical: !!j.critical,
    partSerialNo: (j.critical && critModeOf(j) === "checks") ? "" : (j.partSerialNo || "").trim(),
    // Critical = Yes keeps the chosen option with its check points: { mode, points }.
    criticalChecks: j.critical
      ? { mode: critModeOf(j), points: critModeOf(j) === "serial" ? [] : ((j.criticalChecks && Array.isArray(j.criticalChecks.points)) ? j.criticalChecks.points : []) }
      : null,
    ...(j.assignedDepartment ? { assignedDepartment: j.assignedDepartment } : {}),   // 2026-12-31 (owner 17:23): who must do it
  }));

// 2026-11-03 — Finish & Transfer and Accept use the same small Add Pending Item
// form as BOM Outward. A row that was started must have an item name and a
// quantity and must be saved with its Save button, so nothing typed is lost.
export const pendingItemsProblem = (rows) => {
  const all = (Array.isArray(rows) ? rows : []).map(normalizePendingJob);
  const comments = all.filter((j) => pendingRowIsComment(j) && (j.description.trim() || j.saved));
  const started = all.filter((j) => !pendingRowIsComment(j))
    .filter((j) => j.itemName.trim() || j.itemCode.trim() || String(j.qty).trim() || j.partSerialNo.trim() || j.saved);
  if (comments.some((j) => !j.description.trim())) return "Each pending comment needs text.";
  if (comments.some((j) => !j.saved)) return "Press Save on each pending item first.";
  if (started.some((j) => !j.itemName.trim() || !(Number(j.qty) > 0))) return "Each pending item needs an item name and a quantity.";
  if (started.some((j) => !j.saved)) return "Press Save on each pending item first.";
  return "";
};

// 2026-11-01 — every Machine Tracker popup gets a visible close control in
// its top-right corner. Several closed only by tapping outside or by a Cancel
// at the very bottom, which on a phone sat below the screen and left people
// stuck. Disabled while the popup is saving, exactly like its Cancel.
// Form mistake: no long message — the box that needs work turns red, shakes,
// and the screen scrolls to it (owner's rule: "only the red box").
export const flagField = (selector) => {
  setTimeout(() => {
    try {
      const el = document.querySelector(selector); if (!el) return;
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.classList.remove("field-bad"); void el.offsetWidth; el.classList.add("field-bad");
      setTimeout(() => el.classList.remove("field-bad"), 2600);
    } catch { /* ignore */ }
  }, 30);
};

// ── 2026-12-06 — pending-job ownership, closing and fit-on-receipt ───────────
// Who may act on a job. Admin: any job.
// 2026-12-07 (owner, restore 950a982) — everyone else: the department the job
// is ASSIGNED to OR the department that HOLDS the machine now (the database
// rule pending_can_act, migration 058), so the receiving department can again
// close an Accept-time job and Assembly can again mark "Part received" on a
// Stores job of its machine. "BOM Issued" (on the rack) counts as Assembly,
// as in the database (eff_dept). A user with no department assignment stays
// unscoped, as everywhere else (the database scopes them). A Stores part job
// may also be received by a user who holds the stock-inward permission.
const effDept = (d) => (d === "BOM Issued" ? "Assembly" : d);
export const pendingJobOwnedBy = (job, machine, myDepartments = []) => {
  const depts = (Array.isArray(myDepartments) ? myDepartments : []).filter(Boolean);
  if (depts.length === 0) return true;
  const assigned = String(job?.assignedDepartment || "").trim();
  if (assigned && depts.includes(effDept(assigned))) return true;
  const now = effDept(machine ? (machine.currentDepartment || machine.stage || "") : "");
  return !!now && depts.includes(now);
};

// 2026-12-07 — fit_pending_part (migration 078) issues a received part to the
// machine only for an admin, a Finish & Transfer user of the job's department
// (or of the machine's department when the job has none), or a Stores job for
// a stock-inward user. Used to hide "Part received" from a non-admin with NO
// department list (the database refuses both the receipt and the fit), and to
// skip a fit call the database would refuse (the part then stays in stock,
// as it did before 6 Dec, with a plain message).
export const fitAllowedByDb = ({ job, machine = null, isAdmin = false, myDepartments = [], canFinish = false, canInward = false, unscoped = false } = {}) => {
  if (!job) return false;
  if (isAdmin) return true;
  if (String(job.assignedDepartment || "") === "Stores" && canInward) return true;
  const depts = (Array.isArray(myDepartments) ? myDepartments : []).filter(Boolean);
  // 2027-01-01 (owner 18:39, migration 124): the Production Head — Finish & Transfer, unscoped (release), NO department of his
  // own — may fit for any department (fit_pending_part: finishTransfer AND dept_unscoped() AND no departments). Without this
  // his Part received booked the part INTO stock and never issued it to the machine (stock too high).
  if (canFinish && unscoped && depts.length === 0) return true;
  const owner = String(job.assignedDepartment || "").trim() || String(machine ? (machine.currentDepartment || "") : "").trim();
  return !!canFinish && !!owner && depts.includes(effDept(owner));
};

export const canActOnPendingJob = ({ job, machine = null, isAdmin = false, myDepartments = [], canFinish = false, canInward = false, unscoped = false, action = "complete", dbScoped = false } = {}) => {
  if (!job) return false;
  if (isAdmin) return true;
  if (action === "receive" && job.assignedDepartment === "Stores" && canInward) return true;
  // 2026-12-07 — with the database, a non-admin without departments cannot
  // receive (pending_can_act / fit_pending_part refuse): hide "Part received".
  // Work completed / Close job likewise. A permission-unscoped user (Machines →
  // updateStage / configDept / release, the database's dept_unscoped) may still
  // receive and complete (receive_pending_part / pending_can_act, 058).
  const noDepts = !(Array.isArray(myDepartments) ? myDepartments : []).filter(Boolean).length;
  if (dbScoped && noDepts && !unscoped) return false;
  return !!canFinish && pendingJobOwnedBy(job, machine, myDepartments);
};

// The department to record on a receipt / completion: the actor's own, never
// the job's assigned department on their behalf. An empty string lets the
// caller fall back.
// 2026-12-07 — an admin without a department is recorded with the machine's
// CURRENT department (as before #408), never a made-up "Admin" department that
// reports grouped separately and the Report Center filter dropped.
// dept_unscoped() (migration 058) for a non-admin: these permissions see every department.
export const dbUnscopedBy = (canDoFn) => typeof canDoFn === "function" && ["updateStage", "configDept", "release"].some((a) => !!canDoFn("machines", a));

export const pendingJobActorDepartment = ({ currentUser, job, machine = null } = {}) => {
  const depts = Array.isArray(currentUser?.departments) ? currentUser.departments.filter(Boolean) : [];
  const assigned = String(job?.assignedDepartment || "").trim();
  const now = machine ? (machine.currentDepartment || machine.stage || "") : "";
  if (assigned && depts.includes(assigned)) return assigned;
  if (now && depts.includes(now)) return now;
  if (depts.length) return depts[0];
  if (currentUser?.role === "super_admin" || currentUser?.role === "Admin") return now || "";
  return "";
};

// A part job whose full quantity has arrived but which is still open (e.g.
// received by a Stores-only user, or the auto-close after the receipt
// failed) needs a "Close job" button.
export const pendingJobNeedsClose = (p) => {
  if (!p || p.status !== "open") return false;
  const isPart = String(p.itemCode || "").trim() !== "" || String(p.itemName || "").trim() !== "";
  if (!isPart) return false;
  if (p.receivedAt) return true;
  const qty = p.qty == null || p.qty === "" ? null : Number(p.qty);
  // 2026-12-11 (owner, E1) — a part job saved with quantity 0 has nothing left
  // to receive (Part received refuses any quantity), so it used to stay open
  // forever. Nothing left = it gets the same "Close job" as a fully received part.
  if (qty != null && Number.isFinite(qty) && qty <= 0) return true;
  return qty != null && Number.isFinite(qty) && qty > 0 && (Number(p.receivedQty) || 0) >= qty;
};

// "Part received" means the part arrived AND was fitted to the machine. The
// database (receive_pending_part, migration 058) books the quantity INTO stock
// (purchase_in); without a matching issue OUT the store shows stock that is
// already inside a machine. This decides whether the receipt must be issued
// out to the machine, and why not when it cannot be.
export const planFitOnReceipt = ({ stockInwarded = false, itemCode = "", category = null, qty = 0, canIssue = false } = {}) => {
  const n = Number(qty);
  if (!stockInwarded) return { fit: false, why: "not-in-stock" };     // nothing was added to stock: nothing to issue
  if (!String(itemCode || "").trim() || !category) return { fit: false, why: "not-in-item-master" };
  if (!Number.isFinite(n) || n <= 0) return { fit: false, why: "no-qty" };
  if (!canIssue) return { fit: false, why: "no-permission" };
  return { fit: true, why: "" };
};

// 2026-12-06 (migration 078) — with the database, fit_pending_part issues the
// part out and is the real permission check, so the client no longer needs
// outward/pending rights there. Local mode keeps the client-side rule.
export const fitCanIssue = ({ supabase = false, hasMachine = false, isAdmin = false, canOutward = false } = {}) =>
  !!hasMachine && (!!supabase || !!isAdmin || !!canOutward);

// Plain-English reason when fit_pending_part refuses. A missing function (the
// migration is not on this database) is the only case left for "ask Stores".
export const fitRpcErrorMessage = (err = {}) => {
  const msg = String(err?.error || err?.message || "").trim();
  const code = String(err?.code || "");
  if (code === "PGRST202" || code === "42883" || (/fit_pending_part/i.test(msg) && /(could not find|does not exist)/i.test(msg)))
    return "the part was added to stock but the database cannot issue it to the machine yet — ask Stores to issue it";
  return `the part was added to stock but was NOT issued to the machine: ${msg || "the database refused it"}`;
};

export const fitToastTitle =(machine) => `Part received · fitted to ${machine?.serialNo || machine?.bomKey || "machine"}`;

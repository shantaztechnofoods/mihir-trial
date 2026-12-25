// src/modules/inventory/OutwardPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useMemo, useRef } from "react";
import { LeadIcon, Glyph } from "../../shared/components/LeadIcon.jsx";
import ItemSearchSelect from "../../shared/components/ItemSearchSelect.jsx";
import { useProgressiveCount } from "../../shared/components/useProgressiveCount.js";
import MoreRowsNote from "../../shared/components/MoreRowsNote.jsx";
import { rackOfBom, rackCapacityFor, slotLabel, setLabel, pairSlotOf, rackBoms } from "../../utils/rackSlots.js";
import { BomPhotoField, DeptDurationFields, RackStatusNote, durationsFormFrom, durationsStoreFrom, validateDurationsForm, bomDroppedMessage, bomDroppedToastMs } from "../bom/index.js";
import { issueUnits } from "../bom/index.js";   // 2026-12-24 (owner ~15:40): 1 serial = 1 machine
// 2026-12-11 (perf WP8, audit 04-5) — the BOM editor parts load after the page draws (same components, same props).
import { BOMDrawer, BOMPasteLines, BomChecklistSlots, BomLineCheckPointsModal } from "./lazyBom.jsx";
import { BomJoinPairSelect, SerialBackGuard } from "./lazyBom.jsx";   // 2026-12-21 (owner 12-18 19:08): "Always joins with BOM" on Create BOM (migration 115), loaded with the BOM editor
// 2026-12-11 (audit 07-6) — a half-filled Manual Outward survives a refresh, like Inward.
import { readOutwardDraft, writeOutwardDraft, clearOutwardDraft, OUTWARD_DRAFT_RESTORED_TEXT } from "./outwardDraft.js";
import { fmtDate, parseStoreQty, roundQty, countOf } from "../../shared/format.js";
import { Btn, SectionHeader, statusConfig } from "../../shared/ui/primitives.jsx";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import ArchivedSection from "../../shared/components/ArchivedSection.jsx";
import { archivedBomEntries } from "../../utils/archive.js";
import { failReason } from "../../utils/failMessage.js";
import SuccessTick from "../../shared/ui/SuccessTick.jsx";
import "./outward.css";
import "./flow-outward.css";   // Flow redesign (2026-12-24): layout, steps and motion for this page
import UndoEntryControl, { UndoneNote } from "../../shared/components/UndoEntryControl.jsx";
import { isEntryUndone } from "../../utils/stockEntryUndo.js";
import { useInFlightLock } from "../../shared/inFlightLock.js";
import { qtyProblem } from "../../shared/qtyRules.js";
import { safeQty } from "../../shared/num.js";
import { flagField } from "../pending-jobs/index.js";
import { activeSerialClash } from "./issueGuards.js";
import { historyQtyLabel } from "./historyQty.js";
import { displayDay } from "../../shared/displayDay.js";
import { toastDurationMs } from "./toastDuration.js";
import { cleanRows, isRow } from "../../utils/safeList.js";
import { PageToastLive } from "../../shared/ui/PageToast.jsx";   // 2026-12-17: toast announced (aria-live) + above the phone bottom bar

const draftStorage = () => { try { return window.localStorage; } catch { return null; } };

// MT audit 2026-12-23 (M11, owner 11:26): a finger-driven phone / tablet (no hover, coarse pointer) gets no autofocus
// on open, so the on-screen keyboard does not cover the quick-pick chips / the sheet button. A laptop keeps it.
const fingerFirst = () => { try { return !!(typeof window !== "undefined" && window.matchMedia && window.matchMedia("(hover: none) and (pointer: coarse)").matches); } catch { return false; } };

// Last "Fill Rack" request the embedded Outward section has acted on.
export let __lastFillRequestN = 0;

export function OutwardPage({ items, handleUpdateStock, bomDefs, onUpdateBOM, onCreateBOM, onRenameBOM, outwardLog, onAddOutward, onAddOutwardAtomic = null, pendingLog, onClearPending, onCreateMachine, onAbortMachine = null, onRaiseNotIssued = null, machineLog = [], canDo = () => true, onRemoveRackMachine, onDuplicateBOM, onDeleteBOM, onRestoreBOM = null, computeBOMDeletionInfo, settings = {},
  // 2026-10-30 — embedded: render only the BOM Outward section (with every
  // modal it opens) so Machine Tracker can issue a BOM through this exact
  // component — same BOM data, serial check, popups and issue logic. The
  // Outward page itself renders with embedded=false and is unchanged.
  embedded = false,
  checklistTemplates = [], onCreateChecklistTemplate, onUpdateChecklistTemplate, onDeleteChecklistTemplate, onSaveBomChecklist = null, onSaveTrialTemplate = null, onSetTrialLinks = null, onSetJoinPair = null,
  // 2026-10-22 — navigate out of Outward (used by BOM Edit → Critical Items
  // "→ Open Inventory" button). Optional; falls back to no-op.
  onNavigate = () => {},
  // Surfaces a rejected stock movement after the issue drawer has closed.
  onStockIssueFailed = () => {},
  // 2026-10-31 — BOM cost & rates (brief §12).
  pos = [], canSetRate = false, onSetItemRate,
  // 2026-10-31 fixed racks: free slot on a BOM's own rack, and Fill requests.
  rackFreeSlotFor = null, rackFreeSlotsFor = null, bomOpenRequest = null,
  // 2026-12-05 — admin Undo of a Manual Outward entry (null = not allowed).
  onUndoEntry = null, undoneEntryMap = null,
  // 2026-12-11 (audit 07-6) — signed-in user id: one Manual Outward draft per user.
  userKey = "" }) {
  // Feature 3: confirm + remove rack machine. The button only appears when a
  // remover prop is provided AND the operator has the permission. Stays in
  // local state so the confirmation persists across re-renders of the modal.
  const [removeRackConfirm, setRemoveRackConfirm] = useState(null); // { machineId, serialNo, bomKey }
  // 2026-06-02d — BOM card actions menu (⋮) state. `actionsKey` is the open
  // card; `confirmDeleteBOM` is the safe-delete confirmation modal.
  const [actionsKey,       setActionsKey]       = useState(null);
  const [actionsUp,        setActionsUp]        = useState(false);
  const [confirmDeleteBOM, setConfirmDeleteBOM] = useState(null); // { key, info }
  const [bomActionToast,   setBomActionToast]   = useState(null);
  // Close the actions menu on any outside click.
  useEffect(() => {
    if (!actionsKey) return;
    const close = () => setActionsKey(null);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [actionsKey]);
  const [openBOM,       setOpenBOM]       = useState(null);
  const [activeSerial,  setActiveSerial]  = useState("");
  const [serialModal,   setSerialModal]   = useState(null); // bomKey waiting for S/N
  const [pendingSerial, setPendingSerial] = useState("");
  const [serialErr,     setSerialErr]     = useState("");
  const [bomUnits,      setBomUnits]      = useState({});
  // 2026-12-11 (audit 07-6) — read the Manual Outward draft once on open (the
  // embedded Machine Tracker strip has no manual form, so it never reads one).
  const [restoredManual] = useState(() => (embedded ? null : readOutwardDraft(draftStorage(), userKey)));
  const [manualCode,    setManualCode]    = useState(() => restoredManual?.manualCode || "");
  const [manualQty,     setManualQty]     = useState(() => restoredManual?.manualQty || "");
  const [manualDept,    setManualDept]    = useState(() => restoredManual?.manualDept || "");
  const [manualNotes,   setManualNotes]   = useState(() => restoredManual?.manualNotes || "");
  const [manualDraftNote, setManualDraftNote] = useState(() => (restoredManual ? OUTWARD_DRAFT_RESTORED_TEXT : ""));
  useEffect(() => {
    if (embedded) return;
    writeOutwardDraft(draftStorage(), userKey, { manualCode, manualQty, manualDept, manualNotes });
  }, [embedded, userKey, manualCode, manualQty, manualDept, manualNotes]);
  const [manualError,   setManualError]   = useState("");
  const [manualBusy,    setManualBusy]    = useState(false);
  // 2026-12-07 (F3) — synchronous lock: 3 clicks in one task all passed the
  // stale stock check and logged 15 Kg issued out of 5.
  const manualLock = useInFlightLock();
  // Hardening H3 (2026-12-09): a double tap on "Create BOM" ran the create twice against the
  // same bomDefs and saved the buffered checklists twice. Held until the screen has re-rendered.
  const createBomLock = useInFlightLock();
  // 2026-12-07 (F2) — serials whose machine is being created right now.
  const creatingSerialsRef = useRef(new Set());
  const [toast,         setToast]         = useState(null);
  // Create BOM modal state
  const [showCreate,    setShowCreate]    = useState(false);
  const [createForm,    setCreateForm]    = useState({ key: "", label: "", rackCapacity: "0" });
  // Migration 041 — durations for the new model, pre-filled from settings.
  const [createDurations, setCreateDurations] = useState(() => durationsFormFrom(null, settings));
  const [createPhoto,     setCreatePhoto]     = useState("");
  const [createJoinPair,  setCreateJoinPair]  = useState("");   // 2026-12-21: "Always joins with BOM" (optional)
  const [createItems,   setCreateItems]   = useState([]); // [{ code, qty, checkPoints }]
  // Which create-BOM line has its per-BOM check points open (migration 037).
  const [cpEditCode,    setCpEditCode]    = useState(null);
  const [createAddCode, setCreateAddCode] = useState("");
  const [createAddQty,  setCreateAddQty]  = useState("1");
  const [createErr,     setCreateErr]     = useState("");
  // Migration 028 — buffered checklist slots during BOM Create (bomKey not known
  // yet). Flushed into checklist_templates after the BOM row is created, so
  // every row lands with the real bomKey set.
  const [createChecklists, setCreateChecklists] = useState([]); // [{ department, stage, name, items, _localId }]
  const canConfigChecklist = canDo("machines","configDept");

  // perf (2026-11-27): the flat item list is derived once per `items` change
  // (it was rebuilt — 2,000+ object copies — on every render and again for the
  // Manual Outward picker). Same rows, same order.
  const allFlat  = useMemo(() => Object.entries(items).flatMap(([cat, list]) => list.map((i) => ({ ...i, category: cat }))), [items]);
  // perf: Outward History draws a slice, the rest on scroll (Print / Show all draw every row).
  const outwardLogRows = useProgressiveCount((outwardLog || []).length, "outward-log");
  const findItem = (code) => allFlat.find((i) => i.code === code);
  const findCat  = (code) => findItem(code)?.category;

  const showToast = (text, sub, ms) => { setToast({ text, sub }); setTimeout(() => setToast(null), toastDurationMs(ms)); };

  const inpCls  = `w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-500 outline-none modal-input`;
  const selStyle = { background: "var(--surface-input)", color: "var(--text)" };

  const OLabel = ({ text, req }) => (
    <div className="fk-label text-[11px] font-medium tracking-tight mb-1.5"
         style={{ color: "var(--fl-ink, #10231C)" }}>
      {text}{req && <span className="text-red-400 ml-0.5">*</span>}
    </div>
  );

  // Current rack occupancy for a model = machines still waiting at the "BOM Issued" stage.
  const rackReadyCount = (key) => machineLog.filter((m) => m.bomKey === key && m.stage === "BOM Issued").length;
  // 2026-12-23 (MT audit M1) — the "Enter serial" sheet closes like every other
  // sheet: Cancel, Esc, a tap on the dimmed backdrop, and the phone's Back
  // (before: Esc and the backdrop did nothing and Back left the ERP).
  // Esc / backdrop close it only while nothing is typed (a typed serial is never
  // lost by a stray tap); Back with a typed serial asks "Discard this entry?".
  const serialOpen = !!(serialModal && bomDefs?.[serialModal]);
  const closeSerialSheet = () => { setSerialModal(null); setPendingSerial(""); setSerialErr(""); setFillTarget(null); };
  const serialEscRef = useRef(null);
  serialEscRef.current = () => { if (!pendingSerial.trim()) closeSerialSheet(); };
  useEffect(() => {
    if (!serialOpen) return undefined;
    // Capture phase + stop: Esc closes only this sheet, never the Machine
    // Tracker popup underneath it (MachinePage listens on window, bubble).
    const onKey = (e) => {
      if (e.key !== "Escape" || document.querySelector("[data-discard-confirm]")) return;   // "Discard this entry?" answers its own Esc
      e.stopPropagation();
      serialEscRef.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [serialOpen]);

  const confirmSerial = () => {
    const sn = pendingSerial.trim();
    if (!sn) { setSerialErr("Serial number is required to proceed."); return; }
    const key = serialModal;
    // 2026-10-31 — rack BOMs (M-10 … R-20) are issued from BOM Outward (the
    // operator then picks an empty rack of that model) or from Rack View →
    // Fill Rack. M and R are independent: each issue takes its own serial.
    const rk = rackOfBom(key);
    if (rk && rk.legacy) { setSerialErr(`${key} is retired — use ${rackBoms(rk.family, rk.tier).primary}.`); return; }
    // Rack-capacity gate moved into handleBOMIssue's rack branch — at this
    // step the operator hasn't yet picked rack vs direct production, so we
    // can no longer block here. A full rack still refuses a Save-To-Rack
    // commit; Direct Production remains available.
    // Block duplicate serials on ANY active machine for this model (rack OR
    // in-production). Active = status !== "completed"; completed builds with
    // the same serial are fine because they're history.
    if (machineLog.some((m) => m.bomKey === key && m.status !== "completed" && (m.serialNo || "").toLowerCase() === sn.toLowerCase())) {
      setSerialErr(`Serial "${sn}" is already active for ${key} (rack or in production).`);
      return;
    }
    // 2026-10-30 — READY is final. Re-issuing a READY machine's serial would
    // put that machine back on the rack, so it is refused.
    if (machineLog.some((m) => m.bomKey === key && (m.status === "completed" || m.stage === "Ready") && (m.serialNo || "").toLowerCase() === sn.toLowerCase())) {
      setSerialErr(`Serial "${sn}" is a READY ${key} machine — a finished machine cannot go back to the rack. Use a new serial.`);
      return;
    }
    setActiveSerial(sn);
    setOpenBOM(serialModal);
    setSerialModal(null);
    setSerialErr("");
  };

  // notIssued lines for the pending jobs a new machine starts with: critical
  // items left unverified (with a reason) at this outward.
  const notIssuedOf = (issued) => (issued || [])
    .filter((it) => it && it.criticalInput && it.criticalInput.notIssued)
    .map((it) => ({ code: it.code, name: it.name, unit: it.unit,
                    qty: Number(it.criticalInput.requiredQty) || Number(it.required) || 0,
                    remark: it.criticalInput.remark || "",
                    critical: (it.criticalInput.unselected || it.criticalInput.short) ? !!it.criticalInput.critical : true }));
  // 2026-11-02 — BOMDrawer calls this BEFORE it moves any stock (Supabase
  // mode: the row is awaited; a refused insert aborts the issue with nothing
  // deducted). The drawer then passes the created machine's id in the issue
  // payload so handleBOMIssue does not create it a second time.
  const handleCreateMachineFirst = async (data) => {
    if (!onCreateMachine) return { success: true, machine: null };
    // 2026-12-07 (F2) — re-check the serial at the moment of create: it was
    // checked only when typed, so a burst of Direct Production clicks made
    // three machines with one serial. Refused here, nothing has moved yet.
    const clash = activeSerialClash(machineLog, data.bomKey, data.serialNo, creatingSerialsRef.current);
    if (clash) return { success: false, error: clash };
    const sk = `${data.bomKey}::${String(data.serialNo || "").trim().toLowerCase()}`;
    if (data.serialNo) creatingSerialsRef.current.add(sk);
    try {
      return await onCreateMachine(data.bomKey, data.label, data.serialNo, data.date, data.issueId, data.destination || "rack", data.deptDurations || null, notIssuedOf(data.issued), data.rackSlot || null, data.extraPending || []);
    } finally {
      // Kept until the new machine is in machineLog (the next render), so a
      // second create in the same moment still sees it.
      setTimeout(() => creatingSerialsRef.current.delete(sk), 1500);
    }
  };

  // The outward entry of one BOM issue (one place, so the atomic save and the old path store the
  // very same row). 2026-12-21 (migration 116): moved out of handleBOMIssue unchanged.
  const bomEntryOf = (data, id) => ({
      id, type: "bom", date: data.date,
      ref: data.bomKey, label: data.label, units: data.units,
      // 2026-10-31 M/R sets — each rack is its own BOM outward: the M fill
      // creates the machine; the R crate is a separate outward of the R BOM
      // under the same serial (ref = R BOM key), and creates no machine.
      note: data.rackSet ? (data.rackSet.mode === "crate" ? `R crate ${data.rackSet.unit} for machine ${data.serialNo} (set ${data.rackSet.label})` : `Rack ${data.rackSet.unit} (set ${data.rackSet.label})`) : (data.note || "—"),
      items: data.issued,
      serialNo: data.serialNo,
      ...(data.rackSet && data.rackSet.mode === "crate" ? { rackCrate: { slotId: data.rackSet.slotId, setId: data.rackSet.setId, machineId: data.rackSet.machineId } } : {}),
  });
  // preSaved (116): the rows the atomic save already stored — handleAddOutward adopts them.
  const handleBOMIssue = (data, preSaved = null) => {
    const id  = data.issueId || Date.now();
    const entry = bomEntryOf(data, id);
    // 2026-12-07 (guard, audit finding 1) — the outward save's answer goes back
    // to BOMDrawer, which stays open with "Not saved — retry" until it is saved.
    const outwardSaved = onAddOutward(entry, data.pending, preSaved);
    if (data.rackSet && data.rackSet.mode === "crate" && onRaiseNotIssued) {
      const notIssuedCrate = notIssuedOf(data.issued);
      const extraCrate = data.extraPending || [];
      if (notIssuedCrate.length || extraCrate.length) onRaiseNotIssued({ machineId: data.rackSet.machineId, notIssued: notIssuedCrate, bomKey: data.bomKey, serialNo: data.serialNo, issueId: id, rackSlot: data.rackSet.slotId || null, extraPending: extraCrate });
    }
    // data.machineId is set when the drawer already created the machine
    // through handleCreateMachineFirst (the normal path); this branch is the
    // legacy order for a caller that did not.
    if (data.serialNo && onCreateMachine && data.machineId == null && !(data.rackSet && data.rackSet.mode === "crate")) {
      // Feature 1: forward the destination so the machine can skip the rack
      // stage when the operator picked Direct Production (R&D / one-off builds).
      // Migration 027 — forward the per-machine duration overrides captured
      // in the Department Durations popup. Null when the operator somehow
      // skipped the popup (shouldn't happen for serial path, but defensive).
      // 2026-10-30 — critical items left unverified at this outward follow the
      // machine as pending jobs (part missing), so they are not forgotten.
      const notIssued = notIssuedOf(data.issued);
      onCreateMachine(data.bomKey, data.label, data.serialNo, data.date, id, data.destination || "rack", data.deptDurations || null, notIssued, data.rackSlot || null, data.extraPending || []);
    }
    const destSuffix = data.destination === "direct" ? " · direct production" : "";
    showToast(data.rackSet ? `${data.rackSet.unit} filled · ${data.bomKey}` : `${data.bomKey} × ${data.units} issued${destSuffix}`, data.serialNo ? `S/N: ${data.serialNo}` : data.label);
    setActiveSerial("");
    setFillTarget(null);
    return outwardSaved;
  };

  // 2026-12-21 (migration 116, weak point 1) — BOMDrawer asks this BEFORE it moves any stock: the
  // lines, the outward row and the shortfall rows are saved in ONE database transaction
  // (App → handleAddOutwardAtomic). { handled:false } (local mode, no 116 yet) → the drawer runs its
  // old one-by-one moves. Saved → the normal handleBOMIssue runs with the stored rows (same toast,
  // same machine / R-crate / pending-job steps, same audit), and its answer goes back to the drawer.
  const handleBOMIssueAtomic = async (moves, data, attempt = null) => {   // attempt: fix/stock-retry-keys-1224
    if (!onAddOutwardAtomic) return { handled: false };
    const id = data.issueId || Date.now();
    const r = await onAddOutwardAtomic(bomEntryOf(data, id), data.pending, moves, attempt);
    if (!r || !r.handled) return { handled: false };
    if (!r.success) return r;
    const saved = handleBOMIssue({ ...data, issueId: id }, r.saved);
    // 2026-12-23 (fix/atomic-retry-key): an earlier press already issued it (its answer was lost).
    if (r.duplicate) showToast(`Already saved · ${data.bomKey}`, "No stock moved again");
    return { handled: true, success: true, saved };
  };

  const handleManualSubmit = async () => {
    if (manualBusy || manualLock.held) return; // duplicate production-issue guard
    if (!canDo("outward","manual")) return; // Enter key / any caller: same gate as the button
    const n   = parseStoreQty(manualQty);
    const inv = findItem(manualCode);
    if (!inv || !(n > 0))     { setManualError("Select an item and enter a valid quantity."); flagField(!inv ? "[data-manual-item]" : "[data-manual-qty]"); return; }
    { const qp = qtyProblem(n, inv.unit); if (qp) { setManualError(qp); flagField("[data-manual-qty]"); return; } }   // F5
    // F3 — the stock is checked inside the lock; the lock opens only after the
    // previous issue has rendered, so this is the stock after that issue.
    if (!manualLock.tryAcquire()) return;
    if (inv.stock < n)        { setManualError(`Insufficient stock. Available: ${inv.stock} ${inv.unit}.`); flagField("[data-manual-qty]"); manualLock.release(); return; }
    setManualError("");
    setManualBusy(true);
    try {
      const res = await handleUpdateStock(findCat(manualCode), manualCode, -n, "Manual Out");
      if (res && res.success === false) return;   // movement rejected — don't log a phantom outward
      const entry = {
        id: Date.now(), type: "manual", date: fmtDate(new Date()),
        ref: "MANUAL", label: "Manual Outward",
        note: manualNotes || "—", dept: manualDept || "—",
        items: [{ code: manualCode, name: inv.name, unit: inv.unit, issueQty: n, pendingQty: 0 }],
      };
      onAddOutward(entry, []);
      showToast(`Issued: ${n} ${inv.unit} of ${inv.name}`, manualDept || "Manual");
      // 2026-12-05 — keep the department for the next issue (fewer repeated taps).
      setManualCode(""); setManualQty(""); setManualNotes("");
      setManualDraftNote(""); clearOutwardDraft(draftStorage(), userKey);
    } finally {
      setManualBusy(false);
      manualLock.releaseAfterRender();
    }
  };

  // Retired BOMs (KM10 / KM15 / KM20, replaced 2026-10-31) stay in bomDefs for
  // history and labels but can no longer be issued.
  const boms = Object.entries(bomDefs || {}).filter(([, b]) => !(b && b.retiredAt)).filter(([, b]) => isRow(b));   // 2026-12-09 (H2): a null BOM def is skipped, not crashed on

  // 2026-10-31 fixed racks — "Fill Rack" on a Machine Tracker slot opens that
  // rack's own BOM (serial first), with the slot reserved for the new set.
  const [fillTarget, setFillTarget] = useState(null); // { key, slotId }
  useEffect(() => {
    if (!embedded || !bomOpenRequest || !bomOpenRequest.key) return;
    // Each Fill click is consumed once — a remount (page switch, Hide/Show)
    // must not reopen the BOM by itself.
    if (bomOpenRequest.n <= __lastFillRequestN) return;
    __lastFillRequestN = bomOpenRequest.n;
    const b = bomDefs?.[bomOpenRequest.key];
    if (!b || b.retiredAt) return;
    const mode = bomOpenRequest.mode || "set";
    setFillTarget({ key: bomOpenRequest.key, mode, slotId: bomOpenRequest.slotId || null, serialNo: bomOpenRequest.serialNo || null, machineId: bomOpenRequest.machineId ?? null });
    if (mode === "crate") {
      // R crate: the machine's serial is already fixed by its M rack — the
      // R BOM opens directly under that serial; no new serial is asked for.
      setSerialModal(null); setActiveSerial(bomOpenRequest.serialNo || ""); setOpenBOM(bomOpenRequest.key);
      return;
    }
    setOpenBOM(null);
    setSerialModal(bomOpenRequest.key); setPendingSerial(""); setSerialErr("");
  }, [bomOpenRequest && bomOpenRequest.n]); // eslint-disable-line react-hooks/exhaustive-deps

  // New BOM popup: Esc closes it (only when it is the top popup), Tab stays inside,
  // and focus goes back to the "+ New BOM" button when it closes.
  const createDialogRef = useRef(null);
  const createOpenerRef = useRef(null);
  useEffect(() => {
    if (!showCreate) return undefined;
    const dlg = createDialogRef.current;
    const focusables = () => dlg ? Array.from(dlg.querySelectorAll(
      'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
    )).filter((el) => el.offsetParent !== null) : [];
    const first = focusables().find((el) => el.tagName === "INPUT") || focusables()[0];
    if (first) first.focus();
    const isTop = () => {
      const all = document.querySelectorAll('[role="dialog"][aria-modal="true"],[role="alertdialog"][aria-modal="true"]');
      return all.length > 0 && all[all.length - 1] === dlg;
    };
    const onKey = (e) => {
      if (!isTop()) return;
      if (e.key === "Escape") { e.preventDefault(); setShowCreate(false); return; }
      if (e.key !== "Tab") return;
      const list = focusables();
      if (!list.length) return;
      const a = list[0], b = list[list.length - 1];
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    };
    window.addEventListener("keydown", onKey);
    const opener = createOpenerRef.current;
    return () => {
      window.removeEventListener("keydown", onKey);
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [showCreate]);

  // ── Create BOM helpers ──
  const openCreateBOM = () => {
    setCreateForm({ key: "", label: "", rackCapacity: "0" });
    setCreateDurations(durationsFormFrom(null, settings));
    setCreatePhoto("");
    setCreateJoinPair("");
    setCreateItems([]);
    setCreateAddCode("");
    setCreateAddQty("1");
    setCreateErr("");
    setCreateChecklists([]);
    setShowCreate(true);
  };
  const addCreateItem = () => {
    const qty = parseFloat(createAddQty);
    if (!createAddCode) { setCreateErr("Select a component to add"); return; }
    if (!qty || qty <= 0) { setCreateErr("Enter a valid quantity"); return; }
    if (createItems.some((i) => i.code === createAddCode)) { setCreateErr("Component already added"); return; }
    // Migration 037 — the line inherits a COPY of the item's check-point
    // template. A copy, not a reference: editing the line later must not write
    // back to Item Master, and editing Item Master must not silently rewrite
    // BOMs that were already built against the old points.
    const inv = findItem(createAddCode);
    const inherited = Array.isArray(inv?.checkPoints) ? [...inv.checkPoints] : [];
    setCreateItems((p) => [...p, { code: createAddCode, qty, checkPoints: inherited }]);
    setCreateAddCode(""); setCreateAddQty("1"); setCreateErr("");
  };
  // Bulk counterpart of addCreateItem — commits the lines BOMPasteLines has
  // already previewed. addCreateItem refuses a code that is already listed
  // ("Component already added"), so a pasted duplicate must not create a
  // second line either: its quantity is added to the line already there.
  // Functional-form setState per CLAUDE.md §8.
  const applyPastedCreateItems = (lines) => {
    setCreateErr("");
    setCreateItems((p) => {
      const next = p.map((i) => ({ ...i }));
      for (const l of lines) {
        const at = next.findIndex((i) => i.code === l.code);
        // Rounded like the parser does: the stored BOM line must not carry a
        // 0.30000000000000004-class float artifact into the database.
        if (at >= 0) next[at].qty = Math.round(((Number(next[at].qty) || 0) + l.qty) * 10000) / 10000;
        else {
          // Same inheritance as addCreateItem (migration 037).
          const inv = findItem(l.code);
          next.push({ code: l.code, qty: l.qty, checkPoints: Array.isArray(inv?.checkPoints) ? [...inv.checkPoints] : [] });
        }
      }
      return next;
    });
  };
  const removeCreateItem = (code) => setCreateItems((p) => p.filter((i) => i.code !== code));
  const submitCreateBOM = async () => {
    if (!createBomLock.tryAcquire()) return;   // a create is still saving
    try { await createBOM(); } finally { createBomLock.releaseAfterRender(); }
  };
  const createBOM = async () => {
    if (!createForm.key.trim()) { setCreateErr("BOM Key is required"); return; }
    if (!createForm.label.trim()) { setCreateErr("Machine Model Name is required"); return; }
    if (createItems.length === 0) { setCreateErr("Add at least one component"); return; }
    const bomKey = createForm.key.trim().toUpperCase().replace(/\s+/g, "-");
    const dErr = validateDurationsForm(createDurations);
    if (dErr) { setCreateErr(dErr); return; }
    // Owner 2026-12-09: name the lines the create drops (blank / 0 qty) instead of dropping them silently.
    const droppedMsg = bomDroppedMessage(createItems, (code) => findItem(code)?.name);
    const res = onCreateBOM(bomKey, {
      label: createForm.label,
      items: createItems,
      rackCapacity: createForm.rackCapacity,
      deptDurations: durationsStoreFrom(createDurations),
      photoUrl: createPhoto || null,
    });
    if (res?.success === false) { setCreateErr(res.error); return; }
    // 2026-12-21 (owner 12-18 19:08): pair with the picked BOM (both BOMs, migration 115). Non-fatal: the BOM is saved;
    // a failed pairing is said in the toast and can be set again in BOM edit → Linked machines.
    let pairNote = "";
    if (createJoinPair && onSetJoinPair) {
      const pr = await onSetJoinPair(bomKey, createJoinPair, { afterCreate: true });
      pairNote = pr && pr.success !== false ? ` · Always joins with ${createJoinPair}` : ` · Pairing with ${createJoinPair} not saved — set it in BOM edit → Linked machines`;
    }
    // Migration 028 — flush buffered checklists after BOM row exists. Each
    // slot gets the real bomKey set. We fire sequentially so an unexpected
    // failure stops at the first and surfaces the error inline. Non-fatal
    // for the BOM itself — the BOM is already saved; this just populates
    // its optional checklists.
    if (onCreateChecklistTemplate && createChecklists.length > 0) {
      for (const slot of createChecklists) {
        try {
          await onCreateChecklistTemplate({ ...slot, bomKey });
        } catch (e) {
          console.warn("[OutwardPage] checklist flush failed", slot, e);
        }
      }
    }
    showToast(`BOM Created: ${bomKey}`, droppedMsg || createForm.label, bomDroppedToastMs(droppedMsg));
    if (pairNote && !pairNote.startsWith(" · Always")) showToast(`BOM Created: ${bomKey} · pairing not saved`, pairNote.replace(/^ · /, ""), 8000);   // only a failed pairing replaces the toast
    setShowCreate(false);
  };

  return (
    <div className={embedded ? "fk fk-outward fk-embed" : "fk fk-outward flex-1 overflow-y-auto"}>

      {/* Serial Number Modal */}
      {serialModal && bomDefs?.[serialModal] && (
        <div className="modal-backdrop fk fixed inset-0 z-[75] flex items-center justify-center" data-serial-sheet="" style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}
             onClick={(e) => { if (e.target === e.currentTarget && !pendingSerial.trim()) closeSerialSheet(); }}>
          <div role="dialog" aria-modal="true" aria-label={`Enter serial for ${serialModal}`} className="bg-white rounded-2xl w-full max-w-md mx-4 overflow-hidden" style={{ border: "1px solid var(--border-rim)", boxShadow: "0 32px 80px rgb(var(--fl-shade, 16 35 28) / 0.18)", animation: "slideUp 0.25s ease both" }}>
            <div className="px-6 py-5" style={{ borderBottom: "1px solid var(--fl-line, #C3CFC7)", background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)" }}>
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-black text-slate-900 flex-shrink-0"
                     style={{ background: `color-mix(in srgb, ${bomDefs[serialModal].color} 19%, transparent)`, border: `1px solid color-mix(in srgb, ${bomDefs[serialModal].color} 47%, transparent)` }}>
                  {serialModal}
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-900">{serialModal} — {bomDefs[serialModal].label}</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">
                    {(() => {
                      const cap = rackCapacityFor(serialModal, bomDefs[serialModal]);
                      const ready = rackReadyCount(serialModal);
                      // Capacity > 0 → rack-tracked, the destination popup at
                      //   commit lets the operator pick Save To Rack vs Direct
                      //   Production.
                      // Capacity = 0 / blank → no rack tracking for this BOM,
                      //   the issue routes straight to Active Builds (Direct
                      //   Production) without prompting.
                      if (fillTarget && fillTarget.key === serialModal && fillTarget.slotId) return `Fill ${slotLabel(fillTarget.slotId)} · enter this machine's serial number`;
                      return cap > 0
                        ? `Enter serial · Rack ${ready} / ${cap} ready · choose destination on commit`
                        : "Enter serial · No rack tracking — goes straight to Active Builds (Direct Production)";
                    })()}
                  </div>
                </div>
              </div>
            </div>
            <div className="px-6 py-5 space-y-4">
              <div>
                <div className="text-[11px] font-medium text-blue-300 mb-2">Serial no. <span className="text-red-600">*</span></div>
                <input
                  autoFocus={!fingerFirst()}   // MT audit 2026-12-23 (M11): no phone keyboard over the sheet on open
                  value={pendingSerial}
                  onChange={(e) => { setPendingSerial(e.target.value); setSerialErr(""); }}
                  onKeyDown={(e) => e.key === "Enter" && confirmSerial()}
                  placeholder="e.g. SHT-KM10-2024-001"
                  className="w-full bg-slate-50 border rounded-xl px-4 py-2.5 text-sm placeholder-slate-400 outline-none transition-all"
                  style={{ borderColor: serialErr ? "color-mix(in srgb, var(--fl-stuck, #B93420) 65%, transparent)" : "var(--fl-line, #C3CFC7)", fontFamily: "'Inter',system-ui,sans-serif" }}
                />
                {serialErr && <div className="text-[11px] text-red-400 mt-1.5">{serialErr}</div>}
                <div className="text-[10px] text-slate-600 mt-1.5">This serial number will track the machine through all production stages.</div>
              </div>
              <div className="flex gap-3 pt-1">
                <button onClick={closeSerialSheet}
                        className="flex-1 py-2.5 rounded-xl text-sm font-bold text-slate-400 border border-slate-200 hover:text-slate-900 hover:border-white/20 transition-all">
                  Cancel
                </button>
                <button onClick={confirmSerial}
                        className="flex-1 py-2.5 rounded-xl text-sm font-bold text-white transition-all"
                        style={{ background: "var(--fl-action, #0B5D44)", boxShadow: "0 1px 2px rgb(var(--fl-shade, 16 35 28) / 0.14)", color: "var(--fl-on-action, #FFFFFF)" }}>
                  Proceed to Issue →
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {serialOpen && <SerialBackGuard dirty={!!pendingSerial.trim()} onLeave={closeSerialSheet} />}{/* phone Back: shared BackGuard, loaded with the BOM editor */}

      {/* 2026-06-02d — BOM action toast (Duplicate / Delete result) */}
      {bomActionToast && (
        <div className="fixed bottom-6 right-6 z-[65] flex items-center gap-3 px-5 py-3.5 rounded-2xl"
             style={{ background: "var(--surface-raised)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 59%, transparent)", boxShadow: "0 20px 60px rgb(var(--fl-shade, 16 35 28) / 0.14)", animation: "slideUp 0.3s ease both" }}>
          <span className="text-lg">📋</span>
          <div>
            <div className="text-xs font-bold text-slate-900">{bomActionToast.text}</div>
            {bomActionToast.sub && <div className="text-[10px] text-slate-500 mt-0.5">{bomActionToast.sub}</div>}
          </div>
          <button onClick={() => setBomActionToast(null)} aria-label="Close message" className="ml-2 text-slate-600 hover:text-slate-500 text-xs">✕</button>
        </div>
      )}

      {/* 2026-06-02d — Safe BOM archive confirmation (2026-11-05: archive, never delete) */}
      {confirmDeleteBOM && (
        <div className="modal-backdrop fk fixed inset-0 z-[85] flex items-center justify-center p-4"
             style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}
             onClick={(e) => e.target === e.currentTarget && setConfirmDeleteBOM(null)}>
          <div className="w-full max-w-md rounded-2xl overflow-hidden"
               style={{ background: "var(--surface-elevated)", border: `1px solid ${confirmDeleteBOM.info.canDelete ? "color-mix(in srgb, var(--fl-stuck, #B93420) 52%, transparent)" : "color-mix(in srgb, var(--fl-amber, #FFB31A) 52%, transparent)"}`, boxShadow: "0 40px 80px rgb(var(--fl-shade, 16 35 28) / 0.22)" }}>
            <div className="px-5 py-4 border-b border-slate-200"
                 style={{ background: confirmDeleteBOM.info.canDelete ? "color-mix(in srgb, var(--fl-stuck, #B93420) 11%, transparent)" : "color-mix(in srgb, var(--fl-amber, #FFB31A) 11%, transparent)" }}>
              <div className={`text-sm font-black ${confirmDeleteBOM.info.canDelete ? "text-red-400" : "text-amber-300"}`}>
                {confirmDeleteBOM.info.canDelete ? `Archive BOM '${confirmDeleteBOM.key}'?` : "⚠ Cannot Archive BOM"}
              </div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {confirmDeleteBOM.key} · {confirmDeleteBOM.label}
              </div>
            </div>
            <div className="px-5 py-4 space-y-3 text-[11px]">
              {!confirmDeleteBOM.info.canDelete ? (
                <>
                  <div className="text-slate-500">
                    This BOM has <span className="font-bold text-slate-900">{confirmDeleteBOM.info.active.length}</span> active production build{confirmDeleteBOM.info.active.length !== 1 ? "s" : ""} past the rack stage. Complete or cancel them first, then archive.
                  </div>
                  <div className="max-h-32 overflow-y-auto rounded-lg" style={{ background: "var(--fl-bg, #E9EEEA)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                    {confirmDeleteBOM.info.active.slice(0, 10).map((m) => (
                      <div key={m.id} className="px-3 py-1.5 text-[10px] flex items-center justify-between border-b border-slate-200 last:border-0">
                        <span className="font-mono font-bold text-slate-900">{m.serialNo || "(no serial)"}</span>
                        <span className="text-slate-500">{m.stage}</span>
                      </div>
                    ))}
                    {confirmDeleteBOM.info.active.length > 10 && (
                      <div className="px-3 py-1.5 text-[10px] text-slate-600 text-center">… and {confirmDeleteBOM.info.active.length - 10} more</div>
                    )}
                  </div>
                </>
              ) : (
                <>
                  {confirmDeleteBOM.info.rack.length > 0 ? (
                    <>
                      <div className="text-slate-500">
                        <span className="font-bold text-slate-900">{confirmDeleteBOM.info.rack.length}</span> rack machine{confirmDeleteBOM.info.rack.length !== 1 ? "s" : ""} will be removed. Materials will be returned to stock.
                      </div>
                      <ul className="space-y-1 ml-1">
                        <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Reverse stock for {confirmDeleteBOM.info.rack.length} rack build{confirmDeleteBOM.info.rack.length !== 1 ? "s" : ""}</span></li>
                        <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Clear pending materials for these issues</span></li>
                        <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Remove outward entries from reports</span></li>
                        <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Archive the BOM — it stays saved with its checklists and can be restored</span></li>
                        {confirmDeleteBOM.info.completed.length > 0 && (
                          <li className="flex gap-2"><span className="text-blue-400">ℹ</span><span className="text-slate-400">{confirmDeleteBOM.info.completed.length} completed build{confirmDeleteBOM.info.completed.length !== 1 ? "s" : ""} stay in history</span></li>
                        )}
                      </ul>
                    </>
                  ) : confirmDeleteBOM.info.completed.length > 0 ? (
                    <div className="text-slate-500">
                      BOM has <span className="font-bold text-slate-900">{confirmDeleteBOM.info.completed.length}</span> completed build{confirmDeleteBOM.info.completed.length !== 1 ? "s" : ""} in history. They stay visible in Machine Tracker. The BOM is archived, not deleted.
                    </div>
                  ) : (
                    <div className="text-slate-500">
                      This BOM has never been issued. It will be archived: hidden from the BOM list and issuing, kept with its checklists, and restorable from Archived.
                    </div>
                  )}
                  <div className="text-[10px] text-slate-500 pt-1">Nothing is deleted. Restore it any time from the Archived list below the BOMs.</div>
                </>
              )}
            </div>
            <div className="px-5 py-4 border-t border-slate-200 flex items-center gap-2" style={{ background: "var(--fl-bg, #E9EEEA)" }}>
              <button autoFocus onClick={() => setConfirmDeleteBOM(null)}
                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg text-slate-400 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all">
                Cancel
              </button>
              <div className="flex-1" />
              {confirmDeleteBOM.info.canDelete && (
                <button onClick={async () => {
                            const cfm = confirmDeleteBOM;
                            setConfirmDeleteBOM(null);
                            if (!onDeleteBOM) return;
                            const res = await onDeleteBOM(cfm.key);
                            if (res?.success) {
                              const parts = [];
                              if (res.rackCount > 0)      parts.push(`${res.rackCount} rack build${res.rackCount !== 1 ? "s" : ""} cleared`);
                              if (res.restored > 0)       parts.push(`${res.restored} component${res.restored !== 1 ? "s" : ""} returned to stock`);
                              if (res.completedCount > 0) parts.push(`${res.completedCount} completed retained in history`);
                              setBomActionToast({ text: `BOM Archived: ${cfm.key}`, sub: parts.join(" · ") || cfm.label });
                              setTimeout(() => setBomActionToast(null), 4500);
                            } else if (res?.stopped) {
                              // A rack removal failed: the BOM was NOT archived. Name the
                              // machines still on its rack; stay up longer so it is read.
                              setBomActionToast({ text: `Archive stopped: ${cfm.key} is still active`, sub: res.error });
                              setTimeout(() => setBomActionToast(null), 9000);
                            } else {
                              setBomActionToast({ text: `Could not archive ${cfm.key}`, sub: failReason(res?.error) });
                              setTimeout(() => setBomActionToast(null), 4500);
                            }
                          }}
                        className="inline-flex items-center gap-1.5 text-[11px] font-bold rounded-lg px-4 py-1.5 text-white border transition-all"
                        style={{ background: "var(--fl-amber, #FFB31A)", borderColor: "color-mix(in srgb, var(--fl-amber, #FFB31A) 65%, transparent)", color: "var(--fl-on-amber, #2B1C00)" }}>
                  <LeadIcon e="🗄" />Archive BOM
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Feature 3: confirm-then-remove rack build modal */}
      {removeRackConfirm && (
        <div className="modal-backdrop fk fixed inset-0 z-[80] flex items-center justify-center p-4"
             style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}
             onClick={(e) => e.target === e.currentTarget && setRemoveRackConfirm(null)}>
          <div className="w-full max-w-sm rounded-2xl overflow-hidden"
               style={{ background: "var(--surface-elevated)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 52%, transparent)", boxShadow: "0 40px 80px rgb(var(--fl-shade, 16 35 28) / 0.22)" }}>
            <div className="px-5 py-4 border-b border-slate-200" style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 11%, transparent)" }}>
              <div className="text-sm font-black text-red-400"><LeadIcon e="🗑" />Remove Machine From Rack?</div>
              <div className="text-[10px] text-slate-500 mt-0.5">
                {removeRackConfirm.bomKey}{removeRackConfirm.serialNo ? ` · S/N ${removeRackConfirm.serialNo}` : ""}
              </div>
            </div>
            <div className="px-5 py-4 space-y-2.5 text-[11px]">
              <div className="text-slate-500">This will:</div>
              <ul className="space-y-1 ml-1">
                <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Restore the issued components to inventory</span></li>
                <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Cancel any pending material requests for this build</span></li>
                <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Remove the outward entry from reports</span></li>
                <li className="flex gap-2"><span className="text-emerald-400">✓</span><span className="text-slate-400">Write an audit log entry</span></li>
              </ul>
              <div className="text-[10px] text-slate-500 pt-1">This action cannot be undone.</div>
            </div>
            <div className="px-5 py-4 border-t border-slate-200 flex gap-2" style={{ background: "var(--fl-bg, #E9EEEA)" }}>
              <button autoFocus
                      onClick={() => setRemoveRackConfirm(null)}
                      className="text-[11px] font-bold px-3 py-1.5 rounded-lg text-slate-400 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all">
                Cancel
              </button>
              <div className="flex-1" />
              <button onClick={async () => {
                          const cfm = removeRackConfirm;
                          setRemoveRackConfirm(null);
                          const res = await onRemoveRackMachine(cfm.machineId);
                          if (res?.success) {
                            showToast(`Removed ${cfm.bomKey}${cfm.serialNo ? ` · ${cfm.serialNo}` : ""}`, `${res.restored || 0} component(s) returned to stock`);
                            // (Outward has no start-production modal to close.
                            // The two lines that used to try were copied from
                            // Machine Tracker and threw a ReferenceError here
                            // after every successful removal.)
                          } else {
                            showToast("Could not remove the machine from the rack", failReason(res?.error), "error");
                          }
                        }}
                      className="inline-flex items-center gap-1.5 text-[11px] font-bold rounded-lg px-4 py-1.5 text-white border transition-all"
                      style={{ background: "var(--fl-stuck, #B93420)", borderColor: "color-mix(in srgb, var(--fl-stuck, #B93420) 65%, transparent)", color: "var(--fl-on-stuck, #FFFFFF)" }}>
                <LeadIcon e="🗑" />Remove
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BOMDrawer overlay */}
      {openBOM && bomDefs?.[openBOM] && (() => {
        // 2026-10-31 M/R sets — a Fill opens that rack's OWN BOM (M and R are
        // never merged): mode "set" = the M BOM under a new serial, placing
        // the machine on the set; mode "crate" = the R BOM under the serial
        // of the machine already on the set.
        const ft = fillTarget && fillTarget.key === openBOM && fillTarget.mode ? fillTarget : null;
        const rackSet = ft ? { mode: ft.mode, key: ft.key, slotId: ft.slotId, setId: ft.slotId, unit: slotLabel(ft.slotId), pairUnit: slotLabel(pairSlotOf(ft.slotId)), label: setLabel(ft.slotId), serialNo: ft.serialNo || null, machineId: ft.machineId ?? null } : null;
        const drawerBom = bomDefs[openBOM];
        return (
        <BOMDrawer
          bomKey={openBOM}
          bom={drawerBom}
          rackSet={rackSet}
          units={issueUnits({ units: bomUnits[openBOM] || 1, serialNo: activeSerial, rackSet })}
          onUnitsChange={(n) => setBomUnits((p) => ({ ...p, [openBOM]: n }))}
          items={items}
          handleUpdateStock={handleUpdateStock}
          onClose={() => { setOpenBOM(null); setActiveSerial(""); setFillTarget(null); }}
          onIssue={handleBOMIssue}
          onIssueAtomic={onAddOutwardAtomic ? handleBOMIssueAtomic : null} userKey={userKey}
          onCreateMachineFirst={handleCreateMachineFirst}
          onAbortMachine={onAbortMachine}
          onUpdateBOM={onUpdateBOM}
          onRenameBOM={onRenameBOM}
          allBomKeys={Object.keys(bomDefs || {})}
          onAfterRename={(newKey) => setOpenBOM(newKey)}
          serialNo={activeSerial}
          rackReady={rackReadyCount(openBOM)}
          rackFreeSlot={rackFreeSlotFor ? rackFreeSlotFor(openBOM) : null}
          rackFreeSlots={rackFreeSlotsFor ? rackFreeSlotsFor(openBOM) : []}
          reservedSlot={fillTarget && fillTarget.key === openBOM ? fillTarget.slotId : null}
          settings={settings}
          checklistTemplates={checklistTemplates}
          onCreateChecklistTemplate={onCreateChecklistTemplate}
          onUpdateChecklistTemplate={onUpdateChecklistTemplate}
          onDeleteChecklistTemplate={onDeleteChecklistTemplate}
          onSaveBomChecklist={onSaveBomChecklist}
          bomDefs={bomDefs} onSaveTrialTemplate={onSaveTrialTemplate} onSetTrialLinks={onSetTrialLinks} onSetJoinPair={onSetJoinPair}
          canConfigChecklist={canConfigChecklist}
          outwardLog={outwardLog}
          onNavigate={onNavigate}
          onStockIssueFailed={onStockIssueFailed}
          pos={pos}
          canSetRate={canSetRate}
          onSetItemRate={onSetItemRate}
          canDo={canDo}
        />
        );
      })()}

      {/* Create BOM Modal */}
      {showCreate && (
        <div className="modal-backdrop fk fixed inset-0 z-[75] flex items-center justify-center p-4"
             style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}
             onClick={(e) => e.target === e.currentTarget && setShowCreate(false)}>
          <div ref={createDialogRef} role="dialog" aria-modal="true" aria-label="Create new BOM" data-create-bom-dialog
               className="bg-white rounded-2xl w-full max-w-2xl overflow-hidden flex flex-col"
               style={{ border: "1px solid var(--border-rim)", boxShadow: "0 32px 80px rgb(var(--fl-shade, 16 35 28) / 0.18)", maxHeight: "90vh", animation: "slideUp 0.25s ease both" }}>
            <div className="px-6 py-4 flex items-center justify-between flex-shrink-0" style={{ borderBottom: "1px solid var(--fl-line, #C3CFC7)" }}>
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl flex items-center justify-center text-base" style={{ background: "color-mix(in srgb, var(--fl-action, #0B5D44) 27%, transparent)" }}>📋</div>
                <div>
                  <div className="text-sm font-black text-slate-900">Create New BOM</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Define a new machine model with components and rack capacity</div>
                </div>
              </div>
              <button onClick={() => setShowCreate(false)} aria-label="Close" className="text-slate-500 hover:text-slate-900 text-lg leading-none">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <OLabel text="BOM Key" req />
                  <input value={createForm.key} onChange={(e) => { setCreateForm((f) => ({ ...f, key: e.target.value.toUpperCase() })); setCreateErr(""); }}
                    aria-label="BOM Key" placeholder="e.g. MIX-100" className={inpCls + " font-mono"} />
                  <div className="text-[10px] text-slate-600 mt-1">Unique short code. Used as machine prefix.</div>
                </div>
                <div>
                  <OLabel text="Machine Model Name" req />
                  <input value={createForm.label} onChange={(e) => { setCreateForm((f) => ({ ...f, label: e.target.value })); setCreateErr(""); }}
                    aria-label="Machine Model Name" placeholder="e.g. Industrial Mixer 100kg" className={inpCls} />
                </div>
                <div className="col-span-2">
                  <OLabel text="Production Rack" />
                  <RackStatusNote bomKey={createForm.key} />
                </div>
              </div>

              {/* Migration 061 — machine photo shown on machine cards. */}
              <BomPhotoField value={createPhoto} onChange={setCreatePhoto} />

              {/* Migration 041 — department durations for this model */}
              <div className="rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-wide mb-1">Department Durations</div>
                <div className="text-[10px] text-slate-600 mb-3">Deadline for each department on every machine of this model. Outward copies these onto the machine without asking again.</div>
                <DeptDurationFields value={createDurations} onChange={(v) => { setCreateDurations(v); setCreateErr(""); }} />
              </div>

              <div className="rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                {/* Paste from Excel sits beside the Components heading; its
                    open panel is w-full so flex-wrap drops it onto its own line. */}
                <div className="flex items-center justify-between gap-2 flex-wrap mb-3">
                  <div className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">Components ({createItems.length})</div>
                  <BOMPasteLines inventory={allFlat} existingLines={createItems} onApply={applyPastedCreateItems} />
                </div>
                {createItems.length === 0 ? (
                  <div className="text-[11px] text-slate-600 italic py-3 text-center">No components added yet. Use the row below to add.</div>
                ) : (
                  <div className="space-y-1.5 mb-3">
                    {createItems.map((ci) => {
                      const inv = findItem(ci.code);
                      return (
                        <div key={ci.code} className="grid items-center gap-2 px-3 py-2 rounded-lg"
                             style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)", gridTemplateColumns: "var(--bom-create-cols, minmax(0,1fr) 120px 100px 40px)" }}>
                          <div>
                            <div className="text-[11px] font-semibold text-slate-900">{inv?.name || ci.code}</div>
                            <div className="flex items-center gap-2 mt-0.5">
                              <div className="text-[9px] font-mono text-slate-600">{ci.code}</div>
                              {/* Migration 037 — per-BOM check points for this line. */}
                              <button type="button" onClick={() => setCpEditCode(ci.code)}
                                      title="Check points for this BOM"
                                      className="text-[9px] font-bold px-1.5 py-0.5 rounded transition-all"
                                      style={{
                                        background: (ci.checkPoints || []).length ? "color-mix(in srgb, var(--fl-amber, #FFB31A) 22%, transparent)" : "color-mix(in srgb, var(--fl-ink, #10231C) 5%, transparent)",
                                        color:      (ci.checkPoints || []).length ? "var(--fl-warn, #8A5A00)" : "var(--fl-muted, #4C6057)",
                                        border:     `1px solid ${(ci.checkPoints || []).length ? "color-mix(in srgb, var(--fl-amber, #FFB31A) 39%, transparent)" : "var(--fl-line, #C3CFC7)"}`,
                                      }}>
                                <LeadIcon e="✅" />{(ci.checkPoints || []).length || "+"}
                              </button>
                            </div>
                          </div>
                          <div className="text-[10px] text-slate-500 text-center">{inv?.category || "—"}</div>
                          <div className="flex items-center gap-1.5 justify-end">
                            <input type="number" min="0.1" step="0.1" value={ci.qty}
                              onChange={(e) => setCreateItems((p) => p.map((i) => i.code === ci.code ? { ...i, qty: safeQty(e.target.value) } : i))}
                              className="w-16 bg-slate-50 border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 text-right outline-none modal-input"
                              style={{ fontFamily: "'Inter',system-ui,sans-serif" }} />
                            <span className="text-[9px] text-slate-600">{inv?.unit || ""}</span>
                          </div>
                          <button onClick={() => removeCreateItem(ci.code)} aria-label={`Remove ${ci.code}`}
                            className="text-red-400 hover:text-red-300 text-[10px] font-bold px-2 py-1 rounded hover:bg-red-500/10 transition-all">✕</button>
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Migration 037 — per-BOM check points for the selected line. */}
                {cpEditCode && (() => {
                  const line = createItems.find((i) => i.code === cpEditCode);
                  if (!line) return null;
                  const inv = findItem(cpEditCode);
                  return (
                    <BomLineCheckPointsModal
                      code={cpEditCode}
                      itemName={inv?.name || cpEditCode}
                      bomLabel={createForm.label || createForm.key}
                      current={line.checkPoints || []}
                      template={inv?.checkPoints || []}
                      onClose={() => setCpEditCode(null)}
                      onSave={(pts) => {
                        setCreateItems((p) => p.map((i) => i.code === cpEditCode ? { ...i, checkPoints: pts } : i));
                        setCpEditCode(null);
                      }}
                    />
                  );
                })()}

                <div className="flex items-center gap-2 flex-wrap pt-2" style={{ borderTop: "1px dashed var(--fl-line, #C3CFC7)" }}>
                  <div className="flex-1 min-w-[200px] mt-2">
                    <ItemSearchSelect
                      items={allFlat}
                      value={createAddCode}
                      onChange={setCreateAddCode}
                      excludeCodes={createItems.map((c) => c.code)}
                      placeholder="Search component by name or code…"
                    />
                  </div>
                  <input type="number" min="0.1" step="0.1" value={createAddQty}
                    onChange={(e) => setCreateAddQty(e.target.value)}
                    onKeyDown={(e) => e.key === "Enter" && addCreateItem()}
                    placeholder="Qty"
                    className="w-20 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none mt-2 modal-input text-right"
                    style={{ fontFamily: "'Inter',system-ui,sans-serif" }} />
                  <button onClick={addCreateItem}
                    className="px-4 py-2 rounded-lg text-xs font-bold text-white mt-2"
                    style={{ background: "var(--fl-action, #0B5D44)", color: "var(--fl-on-action, #FFFFFF)" }}>+ Add</button>
                </div>
              </div>

              {onSetJoinPair && (
                <div className="rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                  <BomJoinPairSelect bomKey={createForm.key.trim().toUpperCase().replace(/\s+/g, "-")} bomDefs={bomDefs} value={createJoinPair} onChange={setCreateJoinPair} id="create-bom-join-pair" />
                </div>
              )}

              {/* Migration 028 — Department Checklists section (optional).
                  Buffered into `createChecklists` and flushed by submitCreateBOM
                  once the BOM row exists so each template lands with the real
                  bomKey. Hidden when the user lacks machines.configDept. */}
              {canConfigChecklist && (
                <div className="rounded-xl p-4" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                  <div className="flex items-center justify-between mb-3">
                    <div className="text-[10px] font-medium text-slate-500 uppercase tracking-wide">
                      Department Checklists (optional) {createChecklists.length ? `· ${createChecklists.length} set` : ""}
                    </div>
                  </div>
                  <BomChecklistSlots
                    bomKey={null}
                    allTemplates={checklistTemplates}
                    pending={createChecklists}
                    setPending={setCreateChecklists}
                  />
                </div>
              )}

              {createErr && (
                <div className="px-3 py-2 rounded-lg text-[11px] text-red-300"
                     style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 18%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 33%, transparent)" }}>
                  <LeadIcon e="⚠" />{createErr}
                </div>
              )}
            </div>

            <div className="px-6 py-4 flex gap-2 flex-shrink-0" style={{ borderTop: "1px solid var(--fl-line, #C3CFC7)", background: "var(--fl-bg, #E9EEEA)" }}>
              <button onClick={() => setShowCreate(false)}
                className="flex-1 py-2.5 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 transition-all"
                style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 4%, transparent)", border: "1px solid var(--border-rim)" }}>
                Cancel
              </button>
              <button onClick={submitCreateBOM}
                className="flex-1 py-2.5 rounded-xl text-xs font-black text-slate-900 transition-all"
                style={{ background: "var(--fl-action, #0B5D44)", boxShadow: "0 1px 2px rgb(var(--fl-shade, 16 35 28) / 0.14)", color: "var(--fl-on-action, #FFFFFF)" }}>
                ✓ Create BOM
              </button>
            </div>
          </div>
        </div>
      )}

      <PageToastLive>{toast && (
        <div className="page-toast fixed bottom-6 right-6 z-[60] flex items-center gap-3 px-5 py-3.5 rounded-2xl"
             style={{ background: "var(--surface-raised)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 59%, transparent)", boxShadow: "0 20px 60px rgb(var(--fl-shade, 16 35 28) / 0.14)", animation: "slideUp 0.3s ease both" }}>
          <span className="text-lg">📤</span>
          <div>
            <div className="text-xs font-black text-slate-900">{toast.text}</div>
            <div className="text-xs text-slate-500 mt-0.5">{toast.sub}</div>
          </div>
          <button onClick={() => setToast(null)} aria-label="Close message" className="ml-2 text-slate-600 hover:text-slate-500 text-xs">✕</button>
        </div>
      )}</PageToastLive>

      {!embedded && <Topbar title="Outward" subtitle="BOM issue & material issue" />}

      <div className={embedded ? "" : "fk-body p-6 space-y-6"}>
        {!embedded && <p className="fk-help fk-rise">Give material out of the store. Open a BOM to issue all parts of one machine, or issue a single item below.</p>}

        {/* ── BOM Cards ── */}
        <div className={embedded ? undefined : "fk-rise"} style={embedded ? undefined : { "--n": 1 }}>
          <div className="fk-sec-head flex items-center gap-2 mb-4">
            <h2 className="fk-h text-sm font-extrabold text-slate-900"><LeadIcon e="📤" />BOM Outward</h2>
            <span className="text-[10px] font-bold text-amber-700 bg-amber-500/10 border border-amber-500/20 px-2 py-0.5 rounded-full">{countOf(boms.length, "BOM")}</span>
            <div className="flex-1" />
            {canDo("outward","editBOM") && onCreateBOM && (
              <button ref={createOpenerRef} onClick={openCreateBOM}
                className="fk-quiet text-[11px] font-bold px-3 py-1.5 rounded-lg transition-all">
                + New BOM
              </button>
            )}
          </div>
          <div className={embedded ? "grid gap-2 grid-cols-[repeat(auto-fill,minmax(210px,1fr))]" : "fk-bomgrid grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4"}>
            {boms.map(([bomKey, bom]) => {
              const units     = bomUnits[bomKey] || 1;
              const bomLines  = cleanRows(bom.items);   // 2026-12-09 (H2): null-safe (missing items / null lines)
              const feasibleN = bomLines.filter(({ code, qty }) => { const inv = findItem(code); return inv && inv.stock >= qty * units; }).length;
              const allFeas   = feasibleN === bomLines.length;
              const noRackTracking = !(rackCapacityFor(bomKey, bom) > 0);
              const openBomFlow = () => { setSerialModal(bomKey); setPendingSerial(""); setSerialErr(""); };
              // 2026-06-02d — ⋮ actions menu. One element, used by both the full
              // Outward card and the compact Machine Tracker row.
              const actionsMenu = (
                      <div className="relative flex-shrink-0" onClick={(e) => e.stopPropagation()}>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            // Open upward when the menu (~190px) would run past the
                            // bottom of the screen (last BOM row on a phone).
                            try { const r = e.currentTarget.getBoundingClientRect(); setActionsUp(window.innerHeight - r.bottom < 200 && r.top > 200); } catch {}
                            setActionsKey(actionsKey === bomKey ? null : bomKey);
                          }}
                          title="BOM actions" aria-label="BOM actions"
                          className="bom-kebab w-7 h-7 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-all"
                          aria-haspopup="menu" aria-expanded={actionsKey === bomKey}>
                          ⋮
                        </button>
                        {actionsKey === bomKey && (
                          <div role="menu" onMouseDown={(e) => e.stopPropagation()}
                               className={`absolute right-0 ${actionsUp ? "bottom-full mb-1" : "top-full mt-1"} z-30 w-44 rounded-lg overflow-hidden`}
                               style={{ background: "var(--surface-elevated)", border: "1px solid var(--border-rim)", boxShadow: "0 24px 60px rgb(var(--fl-shade, 16 35 28) / 0.18)" }}>
                            <button onClick={() => { setActionsKey(null); if (canDo("outward","bom")) openBomFlow(); }}
                                    className="w-full text-left px-3 py-2 text-[11px] font-bold text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-all flex items-center gap-2">
                              <span>📤</span>Open BOM (Issue)
                            </button>
                            {canDo("outward","editBOM") && (
                            <button onClick={() => { setActionsKey(null); setActiveSerial(""); setFillTarget(null); setOpenBOM(bomKey); }}
                                    className="w-full text-left px-3 py-2 text-[11px] font-bold text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-all flex items-center gap-2">
                              <span><Glyph e="✏️" size={14} /></span>Edit BOM
                            </button>
                            )}
                            {onDuplicateBOM && canDo("outward","editBOM") && (
                              <button onClick={() => {
                                        setActionsKey(null);
                                        const res = onDuplicateBOM(bomKey);
                                        if (res?.success) {
                                          setBomActionToast({ text: `Duplicated → ${res.newKey}`, sub: bom.label });
                                          setTimeout(() => setBomActionToast(null), 3000);
                                        } else {
                                          setBomActionToast({ text: `Could not duplicate ${bomKey}`, sub: failReason(res?.error) });
                                          setTimeout(() => setBomActionToast(null), 4500);
                                        }
                                      }}
                                      className="w-full text-left px-3 py-2 text-[11px] font-bold text-slate-500 hover:bg-slate-50 hover:text-slate-900 transition-all flex items-center gap-2">
                                <span>📑</span>Duplicate BOM
                              </button>
                            )}
                            {/* Archive BOM (was Delete BOM; 2026-11-05 nothing is
                                ever deleted — the BOM gets retired_at). Gating mirrors Duplicate so the
                                two destructive/configuration actions follow
                                the same permission rule. handleDeleteBOM in
                                App.jsx enforces:
                                  never issued     → direct delete + audit
                                  rack machines    → confirm + reverse stock
                                                     via handleRemoveRackMachine
                                                     + delete BOM definition
                                  active production → block, list blocking
                                                       serials in the modal
                                  completed builds  → retained (denormalised
                                                       bomKey on machine_log)
                                The action is ALWAYS rendered when the operator
                                has bom-edit permission; the destructive rules
                                are enforced by the confirm modal that follows. */}
                            {onDeleteBOM && computeBOMDeletionInfo && canDo("outward","editBOM") && (
                              <button onClick={() => {
                                        setActionsKey(null);
                                        const info = computeBOMDeletionInfo(bomKey);
                                        setConfirmDeleteBOM({ key: bomKey, label: bom.label, info });
                                      }}
                                      className="w-full text-left px-3 py-2 text-[11px] font-bold text-red-400 hover:bg-red-500/10 transition-all flex items-center gap-2 border-t border-slate-200">
                                <span><Glyph e="🗄" size={14} /></span>Archive BOM
                              </button>
                            )}
                          </div>
                        )}
                      </div>
              );
              // 2026-10-30 — Machine Tracker shows a compact row: the BOM name,
              // Open BOM and the same ⋮ menu. Same openBomFlow, so the serial
              // check, issue popups and stock updates are exactly Outward's.
              if (embedded) return (
                <div key={bomKey} title={bom.label}
                     onClick={() => canDo("outward","bom") && openBomFlow()}
                     // Keyboard: Tab to the row, Enter/Space fires the same onClick (not from the row's own buttons).
                     role="button" tabIndex={canDo("outward","bom") ? 0 : -1} aria-disabled={!canDo("outward","bom") || undefined}
                     aria-label={`Open BOM ${bomKey}`} data-bom-card={bomKey}
                     onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.currentTarget.click(); } }}
                     className={`section-card relative flex items-center gap-1.5 pl-3 pr-1.5 py-1.5 transition-all ${canDo("outward","bom") ? "cursor-pointer hover:bg-slate-50" : "opacity-60 cursor-not-allowed"}`}
                     // The open ⋮ menu hangs over the rows below. Lift this row
                     // above them, or a click on "Edit BOM" lands on the row
                     // underneath and opens the wrong BOM.
                     style={{ fontWeight: "inherit", borderLeft: `4px solid ${bom.color}`, zIndex: actionsKey === bomKey ? 40 : undefined }}>
                  <span className="flex-1 min-w-0 truncate text-[13px] font-bold text-slate-900">{bomKey}</span>
                  <button type="button"
                          onClick={(e) => { e.stopPropagation(); if (canDo("outward","bom")) openBomFlow(); }}
                          disabled={!canDo("outward","bom")}
                          className="text-[11px] font-bold text-blue-500 hover:text-blue-700 hover:bg-blue-50 px-2 py-1 rounded-md whitespace-nowrap flex-shrink-0 disabled:opacity-50">
                    Open BOM →
                  </button>
                  {actionsMenu}
                </div>
              );
              return (
                // 2026-06-05h — overflow-hidden REMOVED. The actions menu
                // (Open / Edit / Duplicate / Delete BOM) is absolutely positioned
                // inside the card and is taller than what fits within the card
                // bounds. With overflow-hidden on, the bottom items — Delete
                // BOM specifically — were clipped invisibly, which is why
                // operators reported "Delete BOM is missing from the ⋮ menu"
                // even though the JSX renders it. The rack-card menu on
                // Machine Tracker doesn't have overflow-hidden and shows all
                // items fine; this aligns the BOM card with that pattern.
                // The card has no descendants that would visually overflow
                // its rounded corners, so removing overflow-hidden has no
                // visual side effect.
                <div key={bomKey} onClick={() => canDo("outward","bom") && openBomFlow()}
                     // Keyboard: Tab to the card, Enter/Space fires the same onClick (not from the ⋮ menu inside).
                     role="button" tabIndex={canDo("outward","bom") ? 0 : -1} aria-disabled={!canDo("outward","bom") || undefined}
                     aria-label={`Open BOM ${bomKey}`} data-bom-card={bomKey}
                     onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.currentTarget.click(); } }}
                     className={`fk-bomcard section-card transition-all duration-200 group relative ${canDo("outward","bom") ? "cursor-pointer hover:bg-slate-50" : "opacity-60 cursor-not-allowed"}`}
                     style={{ fontWeight: "inherit", borderLeft: `4px solid ${bom.color}` }}
                     onMouseEnter={(e) => { e.currentTarget.style.boxShadow = `0 4px 16px color-mix(in srgb, ${bom.color} 13%, transparent)`; }}
                     onMouseLeave={(e) => { e.currentTarget.style.boxShadow = "none"; }}>
                  <div className="p-4">
                    <div className="flex flex-wrap items-center gap-3">
                      <div className="fk-tile w-10 h-10 rounded-xl flex items-center justify-center text-[11px] font-black text-slate-900 flex-shrink-0"
                           style={{ background: `color-mix(in srgb, ${bom.color} 19%, transparent)`, border: `1px solid color-mix(in srgb, ${bom.color} 44%, transparent)` }}>{bomKey}</div>
                      <div className="flex-1 min-w-[7rem] break-words">
                        <div className="text-sm font-bold text-slate-900">{bomKey}</div>
                        <div className="text-[10px] text-slate-500">{bom.label}</div>
                      </div>
                      <span className="text-[9px] font-bold px-2 py-0.5 rounded-full flex-shrink-0"
                            style={{ background: allFeas ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 22%, transparent)" : "color-mix(in srgb, var(--fl-stuck, #B93420) 22%, transparent)", color: allFeas ? "var(--fl-ok, #0B5D44)" : "var(--fl-stuck, #B93420)", border: `1px solid ${allFeas ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 33%, transparent)" : "color-mix(in srgb, var(--fl-stuck, #B93420) 33%, transparent)"}` }}>
                        {feasibleN}/{bomLines.length} ready
                      </span>
                      {actionsMenu}
                    </div>
                    <div className="flex flex-wrap gap-1 mt-3">
                      {bomLines.slice(0, 4).map(({ code, qty }) => {
                        const inv = findItem(code); const ok = inv && inv.stock >= qty * units;
                        return (
                          <span key={code} className="text-[9px] font-semibold px-1.5 py-0.5 rounded-full"
                                style={{ background: ok ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 18%, transparent)" : "color-mix(in srgb, var(--fl-stuck, #B93420) 18%, transparent)", color: ok ? "var(--fl-ok, #0B5D44)" : "var(--fl-stuck, #B93420)", border: `1px solid ${ok ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)" : "color-mix(in srgb, var(--fl-stuck, #B93420) 30%, transparent)"}` }}>
                            {code} {inv ? `(${inv.stock})` : ""}
                          </span>
                        );
                      })}
                      {bomLines.length > 4 && <span className="text-[9px] text-slate-600">+{bomLines.length - 4} more</span>}
                    </div>
                    <div className="mt-3 pt-3 border-t border-slate-200 flex items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-600">{countOf(bomLines.length, "component")}</span>
                      {/* Capacity-blank BOMs skip the rack entirely. Surface
                          that on the card so operators know the destination
                          popup won't appear and the issue lands directly in
                          Active Builds. */}
                      {noRackTracking && (
                        <span className="text-[8.5px] font-bold px-1.5 py-0.5 rounded-full"
                              style={{ background: "color-mix(in srgb, var(--fl-info, #0F4C5C) 22%, transparent)", color: "#6d28d9", border: "1px solid color-mix(in srgb, var(--fl-info, #0F4C5C) 39%, transparent)" }}>
                          ▶ Direct production
                        </span>
                      )}
                      <span className="fk-go text-[10px] font-bold text-blue-400 group-hover:text-blue-300 transition-colors ml-auto">Open BOM →</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {/* 2026-11-05 — archived BOMs (never deleted): collapsed, Restore guarded
              by the same permission as Archive. Not on the embedded Machine
              Tracker strip. KM10/KM15/KM20 (replaced by M-10/M-15/M-20) are
              listed for reference but not restorable.
              2026-12-11 — the gate is editBOM (as Archive uses): bom_update needs
              outward.editBOM, so Store Manager / Production saw Restore and the
              database refused it (owner yes 11:47, item 4). */}
          {!embedded && (
            <ArchivedSection kind="BOM" testId="boms" rows={archivedBomEntries(bomDefs)}
                             getKey={([k]) => k} getName={([k, b]) => `${k}${b?.label && b.label !== k ? ` · ${b.label}` : ""}`}
                             getMeta={([, b]) => `${b?.replacedBy ? `Replaced by ${b.replacedBy} · ` : ""}Archived ${b?.retiredAt ? fmtDate(new Date(b.retiredAt)) : ""} · ${countOf((b?.items || []).length, "component")}`}
                             canRestore={!!onRestoreBOM && canDo("outward","editBOM")} canRestoreRow={([, b]) => !b?.replacedBy}
                             onRestore={async ([k]) => {
                               const res = await onRestoreBOM(k);
                               if (res?.success) { setBomActionToast({ text: `BOM Restored: ${k}`, sub: "Back in the BOM list" }); setTimeout(() => setBomActionToast(null), 3500); }
                               return res;
                             }} />
          )}
        </div>

        {/* ── Pending Stock banner ── */}
        {!embedded && pendingLog && pendingLog.length > 0 && (
          <div className="fk-note fk-rise flex items-center gap-4 px-5 py-3.5 rounded-xl"
               style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 11%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 30%, transparent)" }}>
            <span className="text-xl flex-shrink-0">⏳</span>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-bold text-amber-700">{pendingLog.length} item{pendingLog.length !== 1 ? "s" : ""} moved to Pending Stock</div>
              <div className="text-[11px] text-slate-500 mt-0.5">Partially-issued BOM materials are tracked in the Pending Stock module.</div>
            </div>
            {canDo("pending","clear") && (
            <button onClick={onClearPending} data-pending-clear=""
                    className="text-[10px] font-bold text-slate-500 hover:text-red-400 transition-colors flex-shrink-0">
              Clear
            </button>
            )}
          </div>
        )}

        {/* ── Manual Outward ── */}
        {!embedded && (
        <div className="fk-card fk-form fk-rise bg-white border border-slate-200 rounded-xl p-6" style={{ "--n": 2 }}>
          <div className="fk-card-head flex items-center gap-2 mb-5">
            <h2 className="text-sm font-extrabold text-slate-900"><LeadIcon e="✋" />Manual Outward</h2>
            <span className="text-[10px] font-bold text-blue-700 bg-blue-50 border border-blue-200 px-2 py-0.5 rounded-full">Ad-hoc Issue</span>
          </div>
          {manualDraftNote && (
            <div data-outward-draft-restored="" className="mb-4 px-3 py-2 rounded-lg text-[11px] font-semibold"
                 style={{ background: "color-mix(in srgb, var(--fl-action, #0B5D44) 14%, transparent)", color: "var(--fl-action-ink, #0B5D44)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 33%, transparent)" }}>
              {manualDraftNote}
            </div>
          )}
          <div className="fk-steps">
            <div className="fk-step" style={{ "--n": 3 }}>
            <div className="fk-step-n" aria-hidden="true">1</div>
            <div className="fk-step-t">What are you giving?<span>Choose the item, then type how many go out.</span></div>
            <div className="fk-step-f fk-two">
            <div data-manual-item="">
              <OLabel text="Select Item" req />
              <ItemSearchSelect ariaLabel="Item"
                items={allFlat}
                value={manualCode}
                onChange={setManualCode}
                showStock={true}
                placeholder="Search inventory item by name or code…"
              />
            </div>
            <div data-manual-qty="">
              <OLabel text="Quantity" req />
              <input type="number" min="0" step="any" value={manualQty} onChange={(e) => setManualQty(e.target.value)}
                     onKeyDown={(e) => e.key === "Enter" && canDo("outward","manual") && handleManualSubmit()}
                     aria-label="Quantity" placeholder="Enter quantity" className={inpCls}
                     style={{ fontVariantNumeric: "tabular-nums", fontFamily: "'Inter',system-ui,sans-serif" }} />
            </div>
            </div>
            </div>
            <div className="fk-step" style={{ "--n": 4 }}>
            <div className="fk-step-n" aria-hidden="true">2</div>
            <div className="fk-step-t">Who is it for?<span>Write the department or machine, and a short reason.</span></div>
            <div className="fk-step-f fk-two fk-even">
            <div>
              <OLabel text="Department / Machine" />
              <input value={manualDept} onChange={(e) => setManualDept(e.target.value)} aria-label="Department or machine" placeholder="e.g. Production, M-04" className={inpCls} />
            </div>
            <div>
              <OLabel text="Notes" />
              <input value={manualNotes} onChange={(e) => setManualNotes(e.target.value)} aria-label="Notes" placeholder="e.g. Breakdown repair" className={inpCls} />
            </div>
            </div>
            </div>
          </div>

          {manualCode && (() => {
            const inv = findItem(manualCode); const n = parseStoreQty(manualQty);
            if (!inv) return null;
            const newS = n > 0 ? roundQty(Math.max(0, inv.stock - n)) : null;
            const sufficient = !n || inv.stock >= n;
            return (
              <div className="fk-preview fk-preview-nums mt-4 p-4 rounded-xl grid grid-cols-3 gap-3"
                   style={{ background: sufficient ? "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)" : "color-mix(in srgb, var(--fl-stuck, #B93420) 8%, transparent)", border: sufficient ? "1px solid var(--fl-line, #C3CFC7)" : "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 39%, transparent)" }}>
                <div>
                  <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.06em] mb-1">Current</div>
                  <div className={`text-xl font-black font-mono ${statusConfig[inv.status].text}`} style={{ fontFamily: "'Inter',system-ui,sans-serif" }}>
                    {inv.stock} <span className="text-xs text-slate-500">{inv.unit}</span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.06em] mb-1">Issuing</div>
                  <div className="text-xl font-black font-mono text-amber-700" style={{ fontFamily: "'Inter',system-ui,sans-serif" }}>
                    −{n > 0 ? n : 0} <span className="text-xs text-slate-500">{inv.unit}</span>
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.06em] mb-1">Remaining</div>
                  <div className={`text-xl font-black font-mono ${sufficient ? "text-slate-900" : "text-red-400"}`} style={{ fontFamily: "'Inter',system-ui,sans-serif" }}>
                    {newS !== null ? newS : inv.stock} <span className="text-xs text-slate-500">{inv.unit}</span>
                  </div>
                </div>
              </div>
            );
          })()}

          {manualError && (
            <div className="mt-3 p-3 rounded-xl text-[10px] text-red-400 font-bold"
                 style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 11%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 39%, transparent)" }}>
              <LeadIcon e="⚠" />{manualError}
            </div>
          )}

          <div className="fk-actions mt-5 flex justify-end gap-2">
            <Btn variant="ghost" size="sm" onClick={() => { setManualCode(""); setManualQty(""); setManualDept(""); setManualNotes(""); setManualError(""); setManualDraftNote(""); clearOutwardDraft(draftStorage(), userKey); }}>Clear</Btn>
            {canDo("outward","manual") && (
              <button onClick={handleManualSubmit} disabled={manualBusy}
                      className="fk-primary relative inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold text-white border transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{ background: "var(--fl-action, #0B5D44)", borderColor: "var(--fl-action, #0B5D44)", color: "var(--fl-on-action, #FFFFFF)" }}>
                {manualBusy ? <><LeadIcon e="⏳" />Issuing…</> : <><LeadIcon e="📤" />Issue Stock</>}
                {/* motion3: ✓ after a manual issue (its "Issued: …" toast) */}
                <SuccessTick on={toast && /^Issued: /.test(toast.text) ? toast : null} />
              </button>
            )}
          </div>
        </div>

        )}

        {/* ── Outward History ── */}
        {!embedded && outwardLog && outwardLog.length > 0 && (
          <div className="fk-card fk-log fk-rise section-card p-5" style={{ "--n": 5 }}>
            <div className="fk-card-head"><SectionHeader><LeadIcon e="📋" />Outward History</SectionHeader></div>
            <div className="overflow-x-auto">
              <table className="fk-table fk-stack w-full">
                <thead><tr className="border-b border-slate-200">
                  {["Date","Type","Ref","Details","Qty","Note"].map((h) => (
                    <th key={h} className="text-left text-[10px] font-bold text-slate-600 uppercase tracking-wide px-4 py-2">{h}</th>
                  ))}
                </tr></thead>
                <tbody>
                  {outwardLog.slice(0, outwardLogRows.shown).map((entry) => { const undone = isEntryUndone("outward", entry, undoneEntryMap); return (
                    <tr key={entry.id} data-undone={undone ? "1" : undefined} style={undone ? { textDecoration: "line-through", opacity: 0.6 } : undefined}
                        className="border-b border-slate-200 hover:bg-transparent transition-colors">
                      <td className="px-4 py-2 text-[10px] text-slate-500 font-mono">{displayDay(entry.date)}</td>
                      <td className="px-4 py-2">
                        <span className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                              style={{ background: entry.type === "bom" ? "color-mix(in srgb, var(--fl-amber, #FFB31A) 18%, transparent)" : "color-mix(in srgb, var(--fl-action, #0B5D44) 18%, transparent)", color: entry.type === "bom" ? "var(--fl-warn, #8A5A00)" : "var(--fl-action-ink, #0B5D44)", border: `1px solid ${entry.type === "bom" ? "color-mix(in srgb, var(--fl-amber, #FFB31A) 30%, transparent)" : "color-mix(in srgb, var(--fl-action, #0B5D44) 30%, transparent)"}` }}>
                          {entry.type === "bom" ? "BOM" : "Manual"}
                        </span>
                      </td>
                      <td className="px-4 py-2 text-[10px] font-bold font-mono text-slate-900">{entry.ref}</td>
                      <td className="px-4 py-2 text-[10px] text-slate-400">
                        {entry.type === "bom" ? `${entry.label} × ${entry.units}` : entry.items?.[0]?.name || "—"}
                        {(() => {
                          const crit = (entry.items || []).filter((i) => i && i.criticalInput);
                          if (!crit.length) return null;
                          const title = crit.map((i) => {
                            if (i.criticalInput.notIssued) return `${i.name}: not issued — ${i.criticalInput.remark || "no reason"}`;
                            if (i.criticalInput.type === "serial") return `${i.name}: ${(i.criticalInput.serials || []).join(", ")}`;
                            return `${i.name}: confirmed`;
                          }).join(" | ");
                          return (
                            <span title={title}
                                  className="ml-2 text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                                  style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 18%, transparent)", color: "var(--fl-warn, #8A5A00)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 39%, transparent)" }}>
                              <LeadIcon e="🔒" />{crit.length} critical
                            </span>
                          );
                        })()}
                      </td>
                      <td className="px-4 py-2 text-[10px] font-bold font-mono text-amber-700">
                        {(() => { const q = historyQtyLabel(entry.items); return q ? <span title={q.title}>{q.text}</span> : "—"; })()}
                      </td>
                      <td className="px-4 py-2 text-[10px] text-slate-500">
                        {entry.note}
                        <UndoEntryControl kind="outward" entry={entry} onUndo={onUndoEntry} undoneMap={undoneEntryMap} />
                        <div style={{ textDecoration: "none", display: "inline-block" }}><UndoneNote kind="outward" entry={entry} undoneMap={undoneEntryMap} /></div>
                      </td>
                    </tr>
                  ); })}
                  {outwardLogRows.more > 0 && (
                    <tr ref={outwardLogRows.sentinelRef} data-more-rows={outwardLogRows.more}>
                      <td colSpan={6} className="px-4 py-3 text-center text-[11px] text-slate-500"><MoreRowsNote rows={outwardLogRows} /></td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}

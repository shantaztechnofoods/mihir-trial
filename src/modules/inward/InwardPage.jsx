// src/modules/inventory/InwardPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useMemo, useEffect, useRef } from "react";
import { LeadIcon, LeadLabel, Glyph } from "../../shared/components/LeadIcon.jsx";
import ItemSearchSelect from "../../shared/components/ItemSearchSelect.jsx";
import VendorSearchSelect from "../../shared/components/VendorSearchSelect.jsx";
import { useProgressiveCount } from "../../shared/components/useProgressiveCount.js";
import MoreRowsNote from "../../shared/components/MoreRowsNote.jsx";
import { fmtDate, parseStoreQty, recomputeStatus, roundQty } from "../../shared/format.js";
import { loadXLSX } from "../../shared/loadXlsx.js";
import { Btn, SaveLabel, SectionHeader, StatusBadge, statusConfig } from "../../shared/ui/primitives.jsx";
import SuccessTick from "../../shared/ui/SuccessTick.jsx";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import "./inward.css";
import "./flow-inward.css";   // Flow redesign (2026-12-24): layout, steps and motion for this page
import { localIsoDate } from "../../stores/localDate.js";
import { inwardPrefillVendor } from "./inwardVendor.js";
import UndoEntryControl, { UndoneNote } from "../../shared/components/UndoEntryControl.jsx";
import { isEntryUndone } from "../../utils/stockEntryUndo.js";
import { inwardDisplayDate, inwardExportRows, sortInwardNewestFirst } from "./inwardLog.js";
import { readInwardDraft, writeInwardDraft, clearInwardDraft, INWARD_DRAFT_RESTORED_TEXT } from "./inwardDraft.js";
import { initialInwardAttempt, newInwardAttemptId, writeInwardAttempt } from "./inwardAttempt.js";   // fix/stock-retry-keys-1224
import { useInFlightLock } from "../../shared/inFlightLock.js";
import { qtyProblem } from "../../shared/qtyRules.js";
import { flagField } from "../pending-jobs/index.js";
import { PageToastLive } from "../../shared/ui/PageToast.jsx";   // 2026-12-17: toast announced (aria-live) + above the phone bottom bar

const draftStorage = () => { try { return window.localStorage; } catch { return null; } };
// 2026-12-23 (fix/atomic-retry-key): Clear = a new save, so the next Submit gets a new retry key
// (stores/stockSaveAttempt.js, loaded on first use; a failed load leaves nothing to clear in memory).
const clearInwardSaveKey = () => import("../../stores/stockSaveAttempt.js").then((m) => m.clearInwardSaveKey()).catch(() => {});

// ─── INWARD PAGE ──────────────────────────────────────────────────────────────

export function InwardPage({ items, handleUpdateStock, vendorList, onInwardComplete, onAddInward, onInwardSave = null, appInwardLog = [], canDo = () => true, onUndoEntry = null, undoneEntryMap = null, userKey = "" }) {
  // 2026-12-07 (F1) — a half-filled entry survives a refresh: read once on open.
  const [restored] = useState(() => readInwardDraft(draftStorage(), userKey));
  const [vendor,       setVendor]       = useState(() => restored?.vendor || "");
  const [selectedCode, setSelectedCode] = useState(() => restored?.selectedCode || "");
  const [qty,          setQty]          = useState(() => restored?.qty || "");
  const [notes,        setNotes]        = useState(() => restored?.notes || "");
  const [draftNote,    setDraftNote]    = useState(() => (restored ? INWARD_DRAFT_RESTORED_TEXT : ""));
  const [toast,        setToast]        = useState(null);
  const [errors,       setErrors]       = useState({});
  const [submitting,   setSubmitting]   = useState(false);
  // 2026-12-07 (F4) — synchronous lock: clicks fired in one task all saw
  // submitting=false and booked the inward N times.
  const submitLock = useInFlightLock();
  // 2026-12-07 (F7) — vendor text typed but not picked from the list.
  const [vendorTyped,  setVendorTyped]  = useState("");
  useEffect(() => { writeInwardDraft(draftStorage(), userKey, { vendor, selectedCode, qty, notes }); }, [userKey, vendor, selectedCode, qty, notes]);
  // 2026-12-24 (fix/stock-retry-keys-1224) — one form-fill attempt = one retry key (inwardAttempt.js):
  // the same id for every retry of this unsaved entry (kept across a reload with the draft); a new id
  // after a confirmed save, Clear, or when the entry is emptied to start a new one.
  const [saveAttempt, setSaveAttempt] = useState(() => initialInwardAttempt(draftStorage(), userKey, !!restored));
  const attemptSentRef = useRef(false);
  const newSaveAttempt = () => { attemptSentRef.current = false; setSaveAttempt(newInwardAttemptId()); };
  useEffect(() => { writeInwardAttempt(draftStorage(), userKey, saveAttempt); }, [userKey, saveAttempt]);
  useEffect(() => { if (attemptSentRef.current && !selectedCode && !qty && !notes) newSaveAttempt(); }, [selectedCode, qty, notes]);

  // 2026-11-04 (fix/perf-1) — flatten once per items change, not on every keystroke.
  const allFlatItems = useMemo(() => Object.entries(items).flatMap(([cat, list]) =>
    list.map((item) => ({ ...item, category: cat }))
  ), [items]);
  const selectedItem = allFlatItems.find((i) => i.code === selectedCode);
  const inwardLogRows = useProgressiveCount(appInwardLog.length, "inward-log");
  const parsedQty    = parseStoreQty(qty);
  const newStock     = selectedItem && parsedQty > 0 ? roundQty(selectedItem.stock + parsedQty) : null;

  const inpCls = (err) =>
    `w-full bg-slate-50 border ${err ? "border-red-500/60" : "border-slate-200"} rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-500 outline-none modal-input`;
  const selStyle = { background: "var(--surface-input)", color: "var(--text)" };

  const ILabel = ({ text, req }) => (
    <div className="fk-label text-[11px] font-medium tracking-tight mb-1.5"
         style={{ color: "var(--fl-ink, #10231C)" }}>
      {text}{req && <span className="text-red-400 ml-0.5">*</span>}
    </div>
  );

  const handleSubmit = async () => {
    if (submitting || submitLock.held) return; // duplicate-inward guard
    if (!canDo("inward", "submit")) return; // 2026-12-06 — Enter in Qty must not bypass the permission
    const n = parseStoreQty(qty);
    const e = {};
    // F7 — a vendor typed but not picked used to be saved as "—". (A typed name
    // that exactly matches a vendor is picked as you type — onQueryChange.)
    if (!vendor && vendorTyped.trim()) e.vendor = "Pick a vendor from the list or add a new one";
    if (!selectedCode || !selectedItem) e.item = "Select an item";
    if (!(n > 0))                  e.qty  = "Enter a valid quantity";
    else if (selectedItem) { const qp = qtyProblem(n, selectedItem.unit); if (qp) e.qty = qp; }   // F5
    setErrors(e);
    if (Object.keys(e).length > 0) {
      flagField(e.vendor ? "[data-inward-vendor]" : e.item ? "[data-inward-item]" : "[data-inward-qty]");
      return;
    }
    if (!submitLock.tryAcquire()) return;

    setSubmitting(true);
    try {
      // 2026-12-21 (migration 116) — the row is built first so onInwardSave can store it in the
      // same database save as the stock; the fields are exactly the ones built here before.
      const entryDraft = {
        id: Date.now(), createdAt: new Date().toISOString(), date: fmtDate(new Date()),
        vendor: vendor || "—", item: selectedItem.name,
        code: selectedItem.code, unit: selectedItem.unit, qty: n, notes: notes || "—",
      };
      attemptSentRef.current = true;   // this attempt's key may now exist: emptying the form starts a new one
      const res = onInwardSave
        ? await onInwardSave({ category: selectedItem.category, code: selectedItem.code, qty: n, entry: entryDraft, attempt: saveAttempt })
        : await handleUpdateStock(selectedItem.category, selectedItem.code, n, "Inward");
      if (res && res.success === false) return;   // movement rejected — error toast already shown, don't log a phantom inward
      if (onInwardComplete) onInwardComplete(selectedItem.code, selectedItem.category, n);
      const entry = {
        // Temporary id until the DB row comes back (App swaps in the real id);
        // createdAt is the creation time the undo marker keys on.
        ...entryDraft,
      };
      if (onAddInward) onAddInward(entry, (res && res.saved) || null);
      // 2026-12-23 (fix/atomic-retry-key): the database answered "already saved" (an earlier press
      // saved it and its answer was lost) — no stock moved now; the toast says so.
      setToast(res && res.duplicate ? { ...entry, alreadySaved: true } : entry);
      setTimeout(() => setToast(null), 3500);
      // 2026-12-05 — keep the vendor for the next line (fewer repeated taps);
      // only the item, qty and notes clear. The Clear button still clears all.
      setSelectedCode(""); setQty(""); setNotes(""); setErrors({}); setDraftNote("");
      clearInwardDraft(draftStorage(), userKey);
      newSaveAttempt();   // confirmed (saved or "Already saved"): the next entry is a new attempt
    } finally {
      setSubmitting(false);
      submitLock.releaseAfterRender();
    }
  };

  return (
    <div className="fk fk-inward flex-1 overflow-y-auto">
      <PageToastLive>{toast && (
        <div className="page-toast fixed bottom-6 right-6 z-[60] flex items-center gap-3 px-5 py-3.5 rounded-2xl"
             style={{ background: "var(--surface-raised)", border: "1px solid color-mix(in srgb, var(--fl-ok, #0B5D44) 59%, transparent)", boxShadow: "0 20px 60px rgb(var(--fl-shade, 16 35 28) / 0.14)", animation: "slideUp 0.3s ease both" }}>
          <span className="text-lg"><Glyph e="📥" size={18} /></span>
          <div>
            <div className="text-xs font-black text-slate-900">{toast.alreadySaved ? <span data-inward-already-saved="">Already saved · </span> : null}+{toast.qty} {toast.unit} — {toast.item}</div>
            <div className="text-xs text-slate-500 mt-0.5">{toast.alreadySaved ? "No stock added again · " : ""}From: {toast.vendor}</div>
          </div>
          <button onClick={() => setToast(null)} aria-label="Close message" className="ml-2 text-slate-600 hover:text-slate-500 text-xs">✕</button>
        </div>
      )}</PageToastLive>

      <Topbar title="Inward" subtitle="Goods receipt & stock addition">
        <Btn variant="ghost" size="sm" onClick={async () => {
          // Was a dead button.
          if (!appInwardLog.length) { alert("No inward entries to export yet."); return; }
          const XLSX = await loadXLSX();
          // ISO dates (Excel sorts them) + Status "Undone by X · reason" for undone rows.
          const ws = XLSX.utils.json_to_sheet(inwardExportRows(sortInwardNewestFirst(appInwardLog), undoneEntryMap));
          const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Inward");
          XLSX.writeFile(wb, `inward-log-${localIsoDate()}.xlsx`);
        }}><LeadIcon e="⬇️" />Export Log</Btn>
      </Topbar>

      <div className="fk-body p-6 space-y-6">
        <p className="fk-help fk-rise">Write down goods that reached the store. Stock goes up as soon as you press Submit Inward.</p>
        {/* ── Entry Form ── */}
        <div className="fk-card fk-form fk-rise section-card p-6" style={{ "--n": 1 }}>
          <div className="fk-card-head flex items-center gap-2.5 mb-5">
            <div className="sec-icon" style={{ background: "color-mix(in srgb, var(--fl-ok, #0B5D44) 18%, transparent)", color: "var(--fl-ok, #0B5D44)" }}><Glyph e="📥" size={16} /></div>
            <h2 className="text-[14px] font-bold" style={{ color: "var(--text-strong)" }}>New Inward Entry</h2>
            <span className="sp-pill sp-pill-green">GRN</span>
          </div>
          {draftNote && (
            <div data-inward-draft-restored="" className="mb-4 px-3 py-2 rounded-lg text-[11px] font-semibold"
                 style={{ background: "color-mix(in srgb, var(--fl-action, #0B5D44) 14%, transparent)", color: "var(--fl-action-ink, #0B5D44)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 33%, transparent)" }}>
              {draftNote}
            </div>
          )}

          <div className="fk-steps">
            {/* Vendor */}
            <div className="fk-step" style={{ "--n": 2 }}>
            <div className="fk-step-n" aria-hidden="true">1</div>
            <div className="fk-step-t">Who sent it?<span>Pick the vendor. Leave it empty if you do not know.</span></div>
            <div className="fk-step-f">
            <div data-inward-vendor="">
              <ILabel text="Vendor" />
              <VendorSearchSelect ariaLabel="Vendor"
                vendors={vendorList}
                value={vendor}
                onChange={(name) => { setVendor(name); setVendorTyped(""); setErrors((p) => (p.vendor ? { ...p, vendor: undefined } : p)); }}
                unmatchedText={vendorTyped}
                onQueryChange={(t) => {
                  const hit = t.trim() ? (vendorList || []).find((v) => String(v?.name || "").trim().toLowerCase() === t.trim().toLowerCase()) : null;
                  if (hit) { setVendor(hit.name); setVendorTyped(""); } else setVendorTyped(t);
                  if (hit || !t.trim()) setErrors((p) => (p.vendor ? { ...p, vendor: undefined } : p));
                }}
                placeholder="Search vendor by name, phone or city…"
              />
              {errors.vendor && <div className="fk-err text-[10px] text-red-600 mt-1" role="alert">{errors.vendor}</div>}
            </div>
            </div>
            </div>

            {/* Item */}
            <div className="fk-step" style={{ "--n": 3 }}>
            <div className="fk-step-n" aria-hidden="true">2</div>
            <div className="fk-step-t">What came in?<span>Choose the item, then type how many arrived.</span></div>
            <div className="fk-step-f fk-two">
            <div data-inward-item="">
              <ILabel text="Select Item" req />
              <ItemSearchSelect ariaLabel="Item"
                items={allFlatItems}
                value={selectedCode}
                onChange={(code) => {
                  setSelectedCode(code);
                  // 2026-12-05 — vendor empty → pre-fill the item's preferred vendor.
                  if (!vendor) {
                    const it = allFlatItems.find((i) => i.code === code);
                    const pref = vendorTyped.trim() ? "" : inwardPrefillVendor(it, vendorList);
                    if (pref) setVendor(pref);
                  }
                }}
                showStock={true}
              />
              {errors.item && <div className="fk-err text-[10px] text-red-600 mt-1">{errors.item}</div>}
            </div>

            {/* Qty */}
            <div data-inward-qty="">
              <ILabel text="Quantity" req />
              <input type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)}
                     onKeyDown={(e) => e.key === "Enter" && canDo("inward", "submit") && handleSubmit()}
                     aria-label="Quantity" placeholder="Enter quantity" className={inpCls(errors.qty)}
                     style={{ fontVariantNumeric: "tabular-nums", fontFamily: "'Inter',system-ui,sans-serif" }} />
              {errors.qty && <div className="fk-err text-[10px] text-red-600 mt-1" role="alert">{errors.qty}</div>}
            </div>
            </div>
            </div>

            {/* Notes */}
            <div className="fk-step" style={{ "--n": 4 }}>
            <div className="fk-step-n" aria-hidden="true">3</div>
            <div className="fk-step-t">Bill or note<span>Type the invoice number if you have it.</span></div>
            <div className="fk-step-f">
            <div>
              <ILabel text="Notes / Invoice No." />
              <input value={notes} onChange={(e) => setNotes(e.target.value)}
                     aria-label="Notes or invoice number" placeholder="e.g. INV-2026-0421" className={inpCls(false)} />
            </div>
            </div>
            </div>
          </div>

          {/* Live preview */}
          {selectedItem && (() => {
            const newS       = parsedQty > 0 ? roundQty(selectedItem.stock + parsedQty) : selectedItem.stock;
            const newStatus  = recomputeStatus(newS, selectedItem.min);
            const statusUp   = newStatus === "safe" && selectedItem.status !== "safe";
            const fillPctNow = selectedItem.min > 0 ? Math.min(100, Math.round((selectedItem.stock / selectedItem.min) * 100)) : 0;
            const fillPctNew = selectedItem.min > 0 ? Math.min(100, Math.round((newS / selectedItem.min) * 100)) : 0;
            const newCfg     = statusConfig[newStatus];
            return (
              <div className="fk-preview mt-4 rounded-xl overflow-hidden"
                   style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)" }}>
                {/* Status header */}
                <div className="flex items-center justify-between px-4 py-2 border-b border-slate-200"
                     style={{ background: "color-mix(in srgb, var(--fl-ok, #0B5D44) 8%, transparent)" }}>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] font-semibold text-slate-500 uppercase tracking-wide">Stock Preview</span>
                    <span className="text-[10px] font-mono text-slate-500">· {selectedItem.code}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <StatusBadge status={selectedItem.status} />
                    {parsedQty > 0 && newStatus !== selectedItem.status && (
                      <>
                        <span className="text-slate-600 text-xs">→</span>
                        <StatusBadge status={newStatus} />
                        {statusUp && <span className="text-[10px] font-bold text-green-400">▲ Status improved!</span>}
                      </>
                    )}
                  </div>
                </div>

                <div className="fk-preview-nums grid grid-cols-3 gap-0 divide-x divide-white/[0.06]">
                  <div className="p-4">
                    <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.06em] mb-1">Current Stock</div>
                    <div className={`text-xl font-black font-mono ${statusConfig[selectedItem.status].text}`}
                         style={{ fontFamily: "'Inter',system-ui,sans-serif" }}>
                      {selectedItem.stock} <span className="text-xs text-slate-500">{selectedItem.unit}</span>
                    </div>
                    <div className="mt-2 h-1 bg-slate-50 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${fillPctNow}%`, background: statusConfig[selectedItem.status].dot || "var(--fl-action, #0B5D44)" }} />
                    </div>
                    <div className="text-[9px] text-slate-600 mt-1">Min: {selectedItem.min} {selectedItem.unit}</div>
                  </div>
                  <div className="p-4">
                    <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.06em] mb-1">Adding</div>
                    <div className="text-xl font-black font-mono text-green-400"
                         style={{ fontFamily: "'Inter',system-ui,sans-serif" }}>
                      +{parsedQty > 0 ? parsedQty : 0} <span className="text-xs text-slate-500">{selectedItem.unit}</span>
                    </div>
                  </div>
                  <div className="p-4">
                    <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.06em] mb-1">After Inward</div>
                    <div className={`text-xl font-black font-mono ${newCfg.text}`}
                         style={{ fontFamily: "'Inter',system-ui,sans-serif" }}>
                      {newS} <span className="text-xs text-slate-500">{selectedItem.unit}</span>
                    </div>
                    <div className="mt-2 h-1 bg-slate-50 rounded-full overflow-hidden">
                      <div className="h-full rounded-full" style={{ width: `${fillPctNew}%`, background: newCfg.dot || "var(--fl-action, #0B5D44)" }} />
                    </div>
                    <div className="text-[9px] text-slate-600 mt-1">{fillPctNew}% of min level</div>
                  </div>
                </div>
              </div>
            );
          })()}

          <div className="fk-actions mt-5 flex justify-end gap-2">
            <Btn variant="ghost" size="sm" onClick={() => { setSelectedCode(""); setQty(""); setNotes(""); setVendor(""); setVendorTyped(""); setErrors({}); setDraftNote(""); newSaveAttempt(); clearInwardDraft(draftStorage(), userKey); clearInwardSaveKey(); }}>Clear</Btn>
            {canDo("inward","submit") && (
              <button onClick={handleSubmit} disabled={submitting}
                      className="fk-primary relative inline-flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-bold text-slate-900 border transition-all duration-200 disabled:opacity-50 disabled:cursor-not-allowed"
                      style={{ background: "var(--fl-action, #0B5D44)", borderColor: "color-mix(in srgb, var(--fl-ok, #0B5D44) 65%, transparent)", boxShadow: "0 1px 2px rgb(var(--fl-shade, 16 35 28) / 0.14)", color: "var(--fl-on-action, #FFFFFF)" }}>
                {/* big-ui: spinner + "Submitting…" while it saves, "Saved ✓" for 1.2 s after (done = the existing success toast) */}
                <SaveLabel busy={submitting} busyLabel="Submitting…" done={toast}><LeadLabel text="📥 Submit Inward" /></SaveLabel>
                <SuccessTick on={toast} />
              </button>
            )}
          </div>
        </div>

        {/* ── Log ── */}
        {appInwardLog.length > 0 && (() => {
          const combined = sortInwardNewestFirst(appInwardLog);
          return (
            <div className="fk-card fk-log fk-rise section-card p-5" style={{ "--n": 5 }}>
              <div className="fk-card-head flex items-center gap-2 mb-4">
                <SectionHeader><LeadIcon e="📋" />Inward Log</SectionHeader>
                {combined.filter(e => e.fromPO).length > 0 && (
                  <span className="text-[9px] font-bold px-2 py-0.5 rounded-full bg-green-500/10 text-green-400 border border-green-500/20">
                    {combined.filter(e => e.fromPO).length} auto-received
                  </span>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="fk-table fk-stack w-full">
                  <thead>
                    <tr className="border-b border-slate-200">
                      {["Date","Vendor","Code","Item","Qty","Notes"].map((h) => (
                        <th key={h} className="text-left text-[10px] font-bold text-slate-600 uppercase tracking-wide px-4 py-2">{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {combined.slice(0, inwardLogRows.shown).map((entry) => { const undone = isEntryUndone("inward", entry, undoneEntryMap); return (
                      <tr key={entry.id} data-undone={undone ? "1" : undefined} style={undone ? { textDecoration: "line-through", opacity: 0.6 } : undefined}
                          className={`border-b border-slate-200 hover:bg-transparent transition-colors ${entry.fromPO ? "bg-green-500/[0.02]" : ""}`}>
                        <td className="px-4 py-2 text-[10px] text-slate-500 font-mono">{inwardDisplayDate(entry)}</td>
                        <td className="px-4 py-2 text-[10px] text-slate-400">
                          {entry.vendor}
                          {entry.fromPO && <span className="ml-1.5 text-[8px] font-bold text-green-500 bg-green-500/10 border border-green-500/20 px-1 py-0.5 rounded">AUTO</span>}
                        </td>
                        <td className="px-4 py-2 text-[10px] font-mono font-bold text-blue-400">{entry.code}</td>
                        <td className="px-4 py-2 text-[10px] text-slate-900">{entry.item}</td>
                        <td className="px-4 py-2 text-[10px] font-bold font-mono text-green-400">+{entry.qty} {entry.unit}</td>
                        <td className="px-4 py-2 text-[10px] text-slate-500">
                          {entry.notes}
                          <UndoEntryControl kind="inward" entry={entry} onUndo={onUndoEntry} undoneMap={undoneEntryMap} />
                          <div style={{ textDecoration: "none", display: "inline-block" }}><UndoneNote kind="inward" entry={entry} undoneMap={undoneEntryMap} /></div>
                        </td>
                      </tr>
                    ); })}
                    {inwardLogRows.more > 0 && (
                      <tr ref={inwardLogRows.sentinelRef} data-more-rows={inwardLogRows.more}>
                        <td colSpan={6} className="px-4 py-3 text-center text-[11px] text-slate-500"><MoreRowsNote rows={inwardLogRows} /></td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          );
        })()}
      </div>
    </div>
  );
}

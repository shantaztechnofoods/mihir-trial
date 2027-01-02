// src/modules/inventory/InventoryPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useRef, useMemo, useDeferredValue, startTransition, lazy, Suspense } from "react";
import { useRowMotion } from "../../shared/motion/useRowMotion.js";
import { LeadIcon, Glyph } from "../../shared/components/LeadIcon.jsx";
import { useProgressiveCount } from "../../shared/components/useProgressiveCount.js";
import MoreRowsNote from "../../shared/components/MoreRowsNote.jsx";
import { AddItemModal } from "./AddItemModal.jsx";
import { ItemDetailModal } from "./ItemDetailModal.jsx";
import { ItemImportModal } from "./ItemImportModal.jsx";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { countOf, fmtDate, parseStoreQty, recomputeStatus, roundQty, rupees } from "../../shared/format.js";
import { loadXLSX } from "../../shared/loadXlsx.js";
import { Btn, MetricCard, StatusBadge, statusConfig } from "../../shared/ui/primitives.jsx";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import ArchivedSection from "../../shared/components/ArchivedSection.jsx";
import { archiveConfirmTitle } from "../../utils/archive.js";
import { failMessage } from "../../utils/failMessage.js";
import SuccessTick from "../../shared/ui/SuccessTick.jsx";
import EmptyArt from "../../shared/ui/EmptyArt.jsx";
import "./item-master.css";
import { PriceChangesSheet } from "./PriceChangesSheet.jsx";
import { LineChart } from "lucide-react";
import { localIsoDate } from "../../stores/localDate.js";
import { IDLE_DAYS, idleStatus, idleSummary, lastMovementByCode } from "../../utils/idleStock.js";
import { itemVendorName } from "./itemVendor.js";
import { PageToastLive } from "../../shared/ui/PageToast.jsx";   // 2026-12-17: toast announced (aria-live) + above the phone bottom bar
import { qtyProblem, qtyStepFor } from "../../shared/qtyRules.js";   // 2026-12-31 (bug hunt C)
import { toast as appToast } from "../../shared/ui/toast.js";   // hunt A7 (2026-12-25): in-app message instead of window.alert
import { itemMasterTransferAllowed } from "./itemMasterAccess.js";
import { displayItemCode, NO_CODE_LABEL } from "../../utils/itemCode.js";   // owner 2027-01-02 16:36: "No code yet"
import { importWithReload } from "../../utils/lazyImport.js";
import { createItemImportHandlers } from "./importHandlers.js";
// 2027-01-01 (owner 15:16–15:37): Admin "Export sheet" / "Import sheet" — own lazy chunk, loaded on first tap.
const isLiveSheetHold = () => { try { return String(import.meta.env.VITE_SUPABASE_URL || "").includes("nwjlbrwqwdmrijnqeojy"); } catch { return false; } };   // ERP LIVE Supabase ref
const ItemSheetDialog = lazy(() => importWithReload(() => import("./ItemSheetIO.jsx")));
// 2027-01-01 (owner 18:11): the ONE Export dialog (presets) — own lazy chunk too.
const ItemExportDialog = lazy(() => importWithReload(() => import("./ItemExportDialog.jsx")));

// ─── QUICK STOCK MODAL ───────────────────────────────────────────────────────

export function QuickStockModal({ item, mode, onConfirm, onClose }) {
  const [qty, setQty] = useState("");
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);

  const isAdd = mode === "add";

  const parsedN  = parseStoreQty(qty);
  // Removing more than is on hand used to clamp to 0 silently and log the
  // full (wrong) amount — refuse it instead.
  const overRemove = !isAdd && parsedN > item.stock;
  // 2026-12-31 (bug hunt C): whole numbers for "Nos" and the same 1,000,000 cap as Inward / Outward (qtyRules).
  const qtyBad = parsedN > 0 ? qtyProblem(parsedN, item.unit) : "";
  const newStock = (() => {
    if (!(parsedN > 0) || overRemove || qtyBad) return null;
    return roundQty(Math.max(0, item.stock + (isAdd ? parsedN : -parsedN)));
  })();
  const previewStatus = newStock !== null ? recomputeStatus(newStock, item.min) : null;

  const confirm = () => {
    if (!(parsedN > 0) || overRemove || qtyBad) return;
    onConfirm(isAdd ? parsedN : -parsedN);
    onClose();
  };

  const accentBorder = isAdd ? "rgba(34,197,94,0.4)"  : "rgba(217, 119, 6,0.4)";
  const accentGlow   = isAdd ? "rgba(34,197,94,0.18)" : "rgba(217, 119, 6,0.18)";
  const accentText   = isAdd ? "#15803d" : "#B45309";
  const accentShadow = isAdd ? "rgba(74,222,128,0.5)" : "rgba(251,146,60,0.5)";
  const btnGrad      = isAdd ? "linear-gradient(135deg,#16a34a,#15803d)" : "linear-gradient(135deg,#B45309,#B45309)";
  const btnGlow      = isAdd ? "0 0 14px rgba(34,197,94,0.35)" : "0 0 14px rgba(217, 119, 6,0.35)";

  return (
    <div className="modal-backdrop fixed inset-0 z-[55] flex items-center justify-center p-4"
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(14px)" }}
         onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-xs flex flex-col rounded-2xl overflow-hidden"
           style={{
             background: "var(--surface-elevated)",
             border: `1px solid ${accentBorder}`,
             boxShadow: `0 32px 80px rgba(17,24,39,0.18), 0 0 40px ${accentGlow}`,
             animation: "slideUp 0.2s ease both",
           }}>

        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between"
             style={{ background: isAdd ? "rgba(34,197,94,0.06)" : "rgba(217, 119, 6,0.06)" }}>
          <div className="min-w-0 pr-2">
            <div className="text-[10px] font-black uppercase tracking-[0.08em] mb-0.5"
                 style={{ color: accentText, textShadow: `0 0 8px ${accentShadow}` }}>
              {isAdd ? "Add Stock" : "Remove Stock"}
            </div>
            <div className="text-xs font-semibold text-slate-900 truncate">{item.name}</div>
          </div>
          <button onClick={onClose}
                  className="w-7 h-7 rounded-lg bg-slate-50 hover:bg-red-500/20 hover:text-red-400 text-slate-500 transition-all duration-200 flex items-center justify-center text-xs font-bold flex-shrink-0">
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="px-5 py-5 space-y-3.5">

          {/* Current stock chip */}
          <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl"
               style={{ background: "rgba(17,24,39,0.03)", border: "1px solid rgba(17,24,39,0.06)" }}>
            <span className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.08em]">Current Stock</span>
            <span className={`text-sm font-black ${statusConfig[item.status].text}`}
                  style={{ fontFamily: "'Inter','SF Pro Text',system-ui,sans-serif", fontVariantNumeric: "tabular-nums" }}>
              {item.stock} <span className="text-xs font-semibold text-slate-500">{item.unit}</span>
            </span>
          </div>

          {/* Quantity input */}
          <div>
            <div className="text-[11px] font-medium tracking-tight mb-1.5"
                 style={{ color: "#2640B0" }}>
              Quantity
            </div>
            <input ref={inputRef} type="number" min="0" step={qtyStepFor(item.unit)} value={qty} aria-invalid={qtyBad || overRemove ? true : undefined}
                   onChange={(e) => setQty(e.target.value)}
                   onKeyDown={(e) => e.key === "Enter" && confirm()}
                   placeholder="Enter quantity"
                   className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-sm font-bold placeholder-slate-400 outline-none leading-relaxed modal-input"
                   style={{ fontVariantNumeric: "tabular-nums", fontFamily: "'Inter','SF Pro Text',system-ui,sans-serif" }} />
            {overRemove && <div data-qs-err className="text-[10px] text-red-600 mt-1.5">Only {item.stock} {item.unit} in stock — cannot remove {parsedN}.</div>}
            {!overRemove && qtyBad && <div data-qs-err role="alert" className="text-xs text-red-600 mt-1.5">{qtyBad}</div>}
          </div>

          {/* Live preview */}
          {previewStatus && (
            <div className="flex items-center justify-between px-3.5 py-2.5 rounded-xl transition-all"
                 style={{
                   background: previewStatus === "critical" ? "rgba(239,68,68,0.06)" : previewStatus === "warning" ? "rgba(217, 119, 6,0.06)" : "rgba(46, 80, 214,0.06)",
                   border: `1px solid ${previewStatus === "critical" ? "rgba(239,68,68,0.3)" : previewStatus === "warning" ? "rgba(217, 119, 6,0.3)" : "rgba(46, 80, 214,0.3)"}`,
                 }}>
              <div>
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.06em] mb-0.5">New Stock</div>
                <div className="text-sm font-black font-mono"
                     style={{ color: previewStatus === "critical" ? "#b91c1c" : previewStatus === "warning" ? "#b45309" : "#2640B0", fontFamily: "'Inter',system-ui,sans-serif", fontVariantNumeric: "tabular-nums" }}>
                  {newStock} <span className="text-xs font-semibold text-slate-500">{item.unit}</span>
                </div>
              </div>
              <StatusBadge status={previewStatus} />
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-4 border-t border-slate-200 flex gap-2 flex-shrink-0"
             style={{ background: "#f8f9fb" }}>
          <Btn variant="ghost" size="sm" onClick={onClose}>Cancel</Btn>
          <button onClick={confirm}
                  className="flex-1 py-1.5 rounded-lg text-xs font-bold text-slate-900 border transition-all duration-200"
                  style={{ background: btnGrad, borderColor: accentBorder, boxShadow: btnGlow }}>
            {isAdd ? "＋ Confirm Add" : "－ Confirm Remove"}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── INVENTORY PAGE ───────────────────────────────────────────────────────────

// ─── CLEAR DEMO DATA MODAL (Super Admin / Admin only) ────────────────────────
// 2026-11-05: on ERP LIVE this button wiped all 6 BOMs (both boxes were ticked
// by default) — the owner's "nothing may ever disappear" incident. Now:
//   • owner decision 2026-12-06: the button exists in BOTH Trial and Live (same
//     code, no ERP_INSTANCE gate) but renders ONLY for Super Admin and Admin
//     role users (isAdminUser in App.jsx → canClearDemoData prop) who also
//     hold canDo("inventory","delete");
//   • it ARCHIVES (BOM → retired_at, item → is_active=false); everything comes
//     back from the "Archived (N)" sections — the database refuses DELETE
//     anyway (migration 070);
//   • the BOMs box starts UNticked; already-archived BOMs are skipped.
//
// Loops the SAME per-row handlers a manual archive uses (onDeleteItem /
// onDeleteBOM — names kept, they archive): every row keeps its audit entry,
// its rack stock return and its Supabase round-trip.
//
// Order is load-bearing: BOMs first, because handleDeleteBOM returns rack
// stock onto the item rows.
export function ClearDemoDataModal({ items = {}, bomDefs = {}, onDeleteItem, onDeleteBOM, onClose, onDone }) {
  const flatItems = useMemo(
    () => Object.entries(items).flatMap(([cat, arr]) => (arr || []).map((i) => ({ category: cat, code: i.code, name: i.name }))),
    [items],
  );
  const bomKeys = useMemo(() => Object.entries(bomDefs || {}).filter(([, d]) => !(d && d.retiredAt)).map(([k]) => k), [bomDefs]);

  const [wipeItems, setWipeItems] = useState(true);
  const [wipeBoms,  setWipeBoms]  = useState(false);   // 2026-11-05: BOMs never ticked by default
  const [confirm,   setConfirm]   = useState("");
  const [busy,      setBusy]      = useState(false);
  const [progress,  setProgress]  = useState(null);   // { done, total, label }
  const [result,    setResult]    = useState(null);   // { items, boms, failed: [] }

  useEffect(() => {
    const h = (e) => { if (e.key === "Escape" && !busy) onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose, busy]);

  const total = (wipeBoms ? bomKeys.length : 0) + (wipeItems ? flatItems.length : 0);
  const armed = confirm.trim().toUpperCase() === "ARCHIVE" && total > 0 && !busy;

  const run = async () => {
    if (!armed) return;
    setBusy(true);
    const failed = [];
    let doneCount = 0, bomsDeleted = 0, itemsDeleted = 0;

    // Step 1 — BOMs first (restores rack stock back onto item rows).
    if (wipeBoms) {
      for (const key of bomKeys) {
        setProgress({ done: doneCount, total, label: `BOM ${key}` });
        try {
          const res = onDeleteBOM ? await onDeleteBOM(key) : { success: false, error: "not wired" };
          if (res?.success) bomsDeleted++;
          else failed.push(`BOM ${key}: ${res?.error || "failed"}`);
        } catch (e) {
          failed.push(`BOM ${key}: ${e?.message || String(e)}`);
        }
        doneCount++;
      }
    }

    // Step 2 — items.
    if (wipeItems) {
      for (const it of flatItems) {
        setProgress({ done: doneCount, total, label: it.name || it.code });
        try {
          const res = onDeleteItem ? await onDeleteItem(it.category, it.code) : { success: false, error: "not wired" };
          if (res?.success === false) failed.push(`${it.code}: ${res?.error || "failed"}`);
          else itemsDeleted++;
        } catch (e) {
          failed.push(`${it.code}: ${e?.message || String(e)}`);
        }
        doneCount++;
      }
    }

    setProgress(null);
    setBusy(false);
    setResult({ items: itemsDeleted, boms: bomsDeleted, failed });
    if (onDone) onDone();
  };

  const row = "flex items-start gap-3 px-4 py-3 rounded-xl border";

  return (
    <div className="modal-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(14px)" }}
         onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="w-full max-w-lg rounded-2xl overflow-hidden"
           style={{ background: "var(--surface-elevated)", border: "1px solid rgba(239,68,68,0.35)",
                    boxShadow: "0 40px 100px rgba(17,24,39,0.22)" }}>

        <div className="px-6 py-5 border-b border-slate-200"
             style={{ background: "linear-gradient(90deg,rgba(239,68,68,0.10),rgba(239,68,68,0.04))" }}>
          <div className="text-[15px] font-semibold text-slate-900"><LeadIcon e="🧹" />Clear Demo Data</div>
          <div className="text-[11px] text-slate-500 mt-0.5">Archive old demo data — nothing is deleted, everything can be restored</div>
        </div>
        <div role="alert" className="mx-6 mt-4 rounded-lg px-3 py-2 text-[12px] font-semibold"
             style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.35)", color: "#b91c1c" }}>
          Warning: this runs on the live ERP too. It archives REAL items and BOMs — they disappear from every list until restored (Item Master → Archived).
        </div>

        <div className="px-6 py-5 space-y-4">
          {!result && (
            <>
              <label className={row} style={{ borderColor: wipeBoms ? "rgba(239,68,68,0.35)" : "rgba(17,24,39,0.12)", background: "rgba(17,24,39,0.02)", cursor: busy ? "not-allowed" : "pointer" }}>
                <input type="checkbox" checked={wipeBoms} disabled={busy}
                       onChange={(e) => setWipeBoms(e.target.checked)} className="mt-0.5" />
                <div>
                  <div className="text-[13px] font-bold text-slate-900">Archive all BOMs ({bomKeys.length})</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Material of machines on the rack returns to stock. BOMs in active production are skipped. Restore from Outward → Archived.</div>
                </div>
              </label>

              <label className={row} style={{ borderColor: wipeItems ? "rgba(239,68,68,0.35)" : "rgba(17,24,39,0.12)", background: "rgba(17,24,39,0.02)", cursor: busy ? "not-allowed" : "pointer" }}>
                <input type="checkbox" checked={wipeItems} disabled={busy}
                       onChange={(e) => setWipeItems(e.target.checked)} className="mt-0.5" />
                <div>
                  <div className="text-[13px] font-bold text-slate-900">Archive all items ({flatItems.length})</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">They leave Item Master; stock, rates and history are kept. Restore from Item Master → Archived.</div>
                </div>
              </label>

              <div className="px-4 py-3 rounded-xl" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.25)" }}>
                <div className="text-[11px] font-bold text-amber-700"><LeadIcon e="⚠️" />Everything ticked leaves the lists</div>
                <div className="text-[11px] text-slate-600 mt-1">Type <b>ARCHIVE</b> below to confirm.</div>
              </div>

              <input value={confirm} onChange={(e) => setConfirm(e.target.value)} disabled={busy}
                     placeholder="ARCHIVE" aria-label="Type ARCHIVE to confirm"
                     className="w-full bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 text-[13px] font-bold tracking-widest text-slate-900 outline-none modal-input" />

              {busy && progress && (
                <div>
                  <div className="h-2 rounded-full overflow-hidden" style={{ background: "rgba(17,24,39,0.08)" }}>
                    <div className="h-full transition-all" style={{ width: `${Math.round((progress.done / Math.max(1, progress.total)) * 100)}%`, background: "#b45309" }} />
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1.5">
                    {progress.done} / {progress.total} — {progress.label}
                  </div>
                </div>
              )}
            </>
          )}

          {result && (
            <div className="space-y-3">
              <div className="px-4 py-3 rounded-xl" style={{ background: "rgba(16,185,129,0.07)", border: "1px solid rgba(16,185,129,0.3)" }}>
                <div className="text-[13px] font-bold text-emerald-700"><LeadIcon e="✅" />Done</div>
                <div className="text-[12px] text-slate-700 mt-1">
                  {countOf(result.boms, "BOM")} and {countOf(result.items, "item")} archived.
                </div>
              </div>
              {result.failed.length > 0 && (
                <div className="px-4 py-3 rounded-xl max-h-44 overflow-y-auto" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.25)" }}>
                  <div className="text-[11px] font-bold text-red-700 mb-1">{result.failed.length} failed:</div>
                  {result.failed.map((f, i) => (
                    <div key={i} className="text-[10px] text-slate-600 leading-relaxed">• {f}</div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-2">
          <Btn variant="ghost" size="sm" autoFocus onClick={onClose} disabled={busy}>{result ? "Close" : "Cancel"}</Btn>
          {!result && (
            <button onClick={run} disabled={!armed}
                    className="text-xs font-bold px-4 py-2 rounded-lg text-white transition-all disabled:opacity-40 disabled:cursor-not-allowed"
                    style={{ background: "#b45309" }}>
              {busy ? "Archiving…" : `Archive ${total} item/BOM`}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// perf (2026-11-27): one Item Master row, memoised. A row re-renders only when its own
// item / flags change, so adding the next slice of rows, typing in the search box or any
// other page state change no longer re-renders every row already on screen.
// Phone card status chip: an icon and a plain word (warning = "Low").
const imIcon = (d) => <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const IM_CHIP = {
  safe:     <>{imIcon("M3.5 8.5l3 3 6-7")}Safe</>,
  warning:  <>{imIcon("M8 3.5v5.5M8 12.2v.3")}Low</>,
  critical: <>{imIcon("M8 2.5L14 13H2L8 2.5zM8 6.5v3M8 11.4v.2")}Critical</>,
};
const catColors = { Electrical: "#D97706", Mechanical: "#2E50D6", "R&D": "#a78bfa", Other: "#6b7280" };
const ItemMasterRow = React.memo(function ItemMasterRow({ item, idleDays = null, isNew, canAdjust, canEdit, setSelectedItem, setQuickAdjust, setEditingItem }) {
  const cfg      = statusConfig[item.status];
  const stockPct = item.min > 0 ? Math.min((item.stock / item.min) * 100, 100) : 0;
  const barColor = item.status === "critical" ? "#ef4444" : item.status === "warning" ? "#D97706" : "#22c55e";
  const catColor = catColors[item.category] || "#6b7280";
  const isCrit   = item.status === "critical";
  return (
    <tr onClick={() => setSelectedItem({ item: { ...item }, category: item.category })} data-im-status={item.status}
        // Keyboard: Tab to the row, Enter/Space fires the same onClick (not from the row's own buttons).
        // style fontWeight "inherit": index.css gives [role="button"] font-weight 600; keeps the row text as it was.
        role="button" tabIndex={0} aria-label={`${displayItemCode(item.code) || NO_CODE_LABEL} ${item.name}: open item details`} style={{ fontWeight: "inherit" }}
        onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.currentTarget.click(); } }}
        className={`wu-imrow border-b border-slate-200 cursor-pointer hover:bg-slate-50 transition-colors ${isCrit ? "bg-red-500/[0.025]" : ""} ${isNew ? "bg-blue-500/[0.08]" : ""}`}>
      <td className="im-c-code px-4 py-4 text-xs font-mono font-bold text-blue-600 whitespace-nowrap">{displayItemCode(item.code) || <span className="font-sans font-semibold" style={{ color: "var(--text-muted)" }} data-no-code="">{NO_CODE_LABEL}</span>}</td>
      <td className="im-c-name px-4 py-4 text-xs font-semibold max-w-[160px]" style={{ color: "var(--text-strong)" }}>
        <div className="truncate">{item.name}</div>
        {/* Idle stock (show-only): stock on hand, nothing in or out for 90+ days. */}
        {idleDays != null && (
          <span className="im-idle" data-im-idle="" title={`No stock movement for ${idleDays} days`}>
            No movement {IDLE_DAYS}d+
          </span>
        )}
      </td>
      <td className="im-c-cat px-4 py-4">
        <span className="wu-cat text-[10px] font-bold px-2 py-0.5 rounded-md whitespace-nowrap"
              style={{ background: `${catColor}14`, color: catColor, border: `1px solid ${catColor}28` }}>
          {item.category}
        </span>
      </td>
      <td className="im-c-unit px-4 py-4 text-xs" style={{ color: "var(--text-dim)" }}>{item.unit}</td>
      <td className="im-c-stock px-4 py-4">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold font-mono tabular-nums" style={{ color: cfg.dot || cfg.style?.color || "var(--text)" }}>{item.stock}</span>
          <div className="w-14 h-1 bg-slate-50 rounded-full overflow-hidden flex-shrink-0">
            <div className="h-full rounded-full" style={{ width: `${stockPct}%`, background: barColor }} />
          </div>
        </div>
      </td>
      <td className="im-c-min px-4 py-4 text-xs font-mono tabular-nums" style={{ color: "var(--text-muted)" }}>{item.min}</td>
      <td className="im-c-rate px-4 py-4 text-xs font-mono tabular-nums" style={{ color: "var(--text-muted)" }}>
        {item.lastPurchaseRate ? `₹${Number(item.lastPurchaseRate).toLocaleString("en-IN")}` : <span style={{ color: "var(--text-faint)" }}>—</span>}
      </td>
      <td className="im-c-status px-4 py-4">
        <StatusBadge status={item.status} />
        {/* Phone card (<768): the status as a chip with an icon and a plain word. */}
        <span className="im-chip" data-im-chip={item.status} aria-hidden="true">{IM_CHIP[item.status] || IM_CHIP.safe}</span>
      </td>
      <td className="im-c-vendor px-4 py-4 text-[10px] max-w-[120px]" style={{ color: "var(--text-muted)" }}>
        <div className="truncate">{item.vendor || <span style={{ color: "var(--text-faint)" }}>—</span>}</div>
      </td>
      <td className="im-c-loc px-4 py-4 text-[10px] max-w-[100px]" style={{ color: "var(--text-muted)" }}>
        <div className="truncate">{item.location || <span style={{ color: "var(--text-faint)" }}>—</span>}</div>
      </td>
      <td className="im-c-act px-4 py-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex gap-1 items-center">
          {canAdjust && (
            <button onClick={() => setQuickAdjust({ item: { ...item }, category: item.category, mode: "add" })}
                    title="Add Stock" aria-label={`Add Stock: ${item.name}`}
                    className="wu-rowbtn w-6 h-6 rounded flex items-center justify-center text-xs font-black text-green-700 hover:text-green-900 transition-colors"
                    style={{ background: "rgba(34,197,94,0.1)", border: "1px solid rgba(34,197,94,0.22)" }}>＋</button>
          )}
          {canAdjust && (
            <button onClick={() => setQuickAdjust({ item: { ...item }, category: item.category, mode: "remove" })}
                    title="Remove Stock" aria-label={`Remove Stock: ${item.name}`}
                    className="wu-rowbtn w-6 h-6 rounded flex items-center justify-center text-xs font-black text-amber-700 hover:text-amber-900 transition-colors"
                    style={{ background: "rgba(217, 119, 6,0.1)", border: "1px solid rgba(217, 119, 6,0.22)" }}>－</button>
          )}
          {canEdit && (
            <button onClick={() => setEditingItem({ item: { ...item }, category: item.category })}
                    title="Edit" aria-label={`Edit item: ${item.name}`}
                    className="wu-rowbtn w-6 h-6 rounded flex items-center justify-center text-[11px] text-slate-500 hover:text-slate-900 transition-colors"
                    style={{ background: "rgba(17,24,39,0.04)", border: "1px solid rgba(17,24,39,0.10)" }}><Glyph e="✏" size={13} /></button>
          )}
          {/* Phone card only: ⋯ opens the item (details, Edit, Archive) — the same handler as tapping the row. */}
          <button type="button" onClick={() => setSelectedItem({ item: { ...item }, category: item.category })}
                  title="More" aria-label={`More: ${item.name}`} className="im-more">
            <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor" /><circle cx="12" cy="12" r="2" fill="currentColor" /><circle cx="19" cy="12" r="2" fill="currentColor" /></svg>
          </button>
          {item.status !== "safe" && (
            <span className="wu-rowflag text-[9px] font-black text-red-700 px-1.5 py-0.5 rounded whitespace-nowrap"
                  style={{ background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.2)" }}><Glyph e="🚨" size={13} /></span>
          )}
        </div>
      </td>
    </tr>
  );
});

export function InventoryPage({ items, setItems, handleUpdateStock, pos = [], inwardLog = [], outwardLog = [], pendingLog = [], bomDefs = {}, machineLog = [], onLogAudit = () => {}, canDo = () => true, vendorList = [], onCreateItem, onUpdateItem, onDeleteItem, onDeleteBOM, onBulkAddItems, onCorrectStock = null, archivedItems = [], onRestoreItem = null, currentUser = null, setArchivedItems = null, canClearDemoData = false }) {
  const [search,        setSearch]        = useState("");
  // Search input ref so we can auto-focus on page mount (Tally-style: land
  // the cursor in search so the operator types straight away). Same pattern
  // on VendorsPage and InwardPage where applicable.
  const searchRef = useRef(null);
  const [statusFilter,  setStatusFilter]  = useState("all");
  const [catFilter,     setCatFilter]     = useState("all");
  const [sortCol,       setSortCol]       = useState("name");
  const [sortDir,       setSortDir]       = useState("asc");
  const [showModal,     setShowModal]     = useState(false);
  const [showImport,    setShowImport]    = useState(false);
  // 2026-12-10 (fix batch #5) — true while an item import is writing rows; the
  // Import buttons are disabled so the same sheet cannot run twice at once.
  const [importBusy,    setImportBusy]    = useState(false);
  const importBusyRef = useRef(false);
  const [showClearDemo, setShowClearDemo] = useState(false);
  const [sheetDialog,   setSheetDialog]   = useState(null);   // "export" | "import" (Admin sheet import / export)
  // 2027-01-01 (owner 15:16–15:37): Admin sheet import / export writes (own in-flight lock; DB 122 checks the role again).
  const { handleApplyItemImport, handleUndoItemImport, handleListItemImports, itemSheetAllowed: itemSheetRoleAllowed } =
    createItemImportHandlers({ canDo, currentUser, items, logAudit: onLogAudit, setItems, setArchivedItems });
  // 2027-01-01 18:43 (owner 17:43 "import excel live me mat dalo abhi me check karunga khud"): the sheet Import / Export
  // stays OFF on the ERP LIVE build until the owner approves it (Live also has no migration 122 yet). Trial + local keep it.
  const itemSheetAllowed = itemSheetRoleAllowed && !isLiveSheetHold();
  const [toast,         setToast]         = useState(null);
  const [lastAddedCode, setLastAddedCode] = useState(null);
  const [selectedItem,  setSelectedItem]  = useState(null);
  const [showPriceChanges, setShowPriceChanges] = useState(false);
  const [editingItem,   setEditingItem]   = useState(null);
  const [quickAdjust,   setQuickAdjust]   = useState(null);
  const [deleteModal,   setDeleteModal]   = useState(null); // { item, category, blocks }

  // Auto-focus the search input on mount. Skips if any modal is open or if
  // focus already landed somewhere meaningful (e.g. operator tabbed away).
  useEffect(() => {
    if (showModal || showImport || selectedItem || editingItem || quickAdjust || deleteModal) return;
    const t = setTimeout(() => {
      if (searchRef.current && document.activeElement === document.body) {
        searchRef.current.focus();
      }
    }, 50);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Esc on the inline delete-confirm modal — without this, the operator has to
  // reach for the mouse or click the backdrop to dismiss a destructive prompt.
  useEffect(() => {
    if (!deleteModal) return;
    const h = (e) => { if (e.key === "Escape") setDeleteModal(null); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [deleteModal]);

  // ATTENTION panel — collapsed by default so the main table stays above the
  // fold. On desktop we honour the user's persisted preference; on mobile we
  // ALWAYS start collapsed (narrow viewports can't afford the chip strip).
  const ATTENTION_KEY = "erp_inventory_attention_open";
  const [attentionOpen, setAttentionOpen] = useState(() => {
    if (typeof window === "undefined") return false;
    if (window.matchMedia && window.matchMedia("(max-width: 768px)").matches) return false;
    try {
      const v = localStorage.getItem(ATTENTION_KEY);
      return v === "1";
    } catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem(ATTENTION_KEY, attentionOpen ? "1" : "0"); } catch {}
  }, [attentionOpen]);
  // perf/inp-modal-order: the toggle's words / arrow change in the next frame; the
  // list of up to 10 items opens right after (it pushes the table down, a big restyle).
  const attentionListOpen = useDeferredValue(attentionOpen);

  const machines = useMemo(() => Object.keys(items), [items]);
  // Every code in use (archived rows included — the code stays taken), for the
  // Add / Edit item duplicate-code check.
  const allCodes = useMemo(() => [
    ...Object.values(items).flatMap((arr) => (arr || []).map((i) => String(i.code || "").toUpperCase())),
    ...(archivedItems || []).map((r) => String(r?.item?.code || "").toUpperCase()),   // archived → code stays taken (restore it instead)
  ], [items, archivedItems]);
  // Flatten + filter archived in a single useMemo so we don't reallocate the
  // array on every keystroke in the search box. With 1000+ items the unmemoised
  // version reflowed all four downstream metric calcs and the sort/filter on
  // every render.
  const allItems = useMemo(
    () => Object.entries(items).flatMap(([cat, arr]) => arr.map((item) => ({ ...item, category: cat, vendor: itemVendorName(item, vendorList) }))).filter((i) => !i.archived),
    [items, vendorList]
  );

  const { criticalCount, warningCount, safeCount, totalSKUs } = useMemo(() => {
    let critical = 0, warning = 0, safe = 0;
    for (const i of allItems) {
      if (i.status === "critical") critical++;
      else if (i.status === "warning") warning++;
      else if (i.status === "safe") safe++;
    }
    return { criticalCount: critical, warningCount: warning, safeCount: safe, totalSKUs: allItems.length };
  }, [allItems]);

  // Idle stock (show-only, owner 5 Dec 2026): stock > 0 and no inward/outward
  // movement for 90+ days. key → days idle, for idle items only.
  const idleByKey = useMemo(() => {
    const last = lastMovementByCode(inwardLog, outwardLog);
    const today = localIsoDate();
    const out = new Map();
    for (const i of allItems) {
      const r = idleStatus(i, last.get(i.code), today);
      if (r.idle) out.set(`${i.category}-${i.code}`, r.days);
    }
    return out;
  }, [allItems, inwardLog, outwardLog]);
  const idle = useMemo(
    () => idleSummary(allItems.filter((i) => idleByKey.has(`${i.category}-${i.code}`))),
    [allItems, idleByKey]
  );

  // Compute all blocking reasons that prevent permanent deletion
  const computeBlocks = (item) => {
    const code   = item.code;
    const blocks = [];
    if (item.stock > 0)
      blocks.push({ reason: "Has stock in inventory", detail: `${item.stock} ${item.unit} currently held` });
    const txHistory = (item.history || []).filter(h => h.event !== "Opening");
    if (txHistory.length > 0)
      blocks.push({ reason: "Has purchase / movement history", detail: `${txHistory.length} transaction${txHistory.length !== 1 ? "s" : ""} on record` });
    const bomRefs = Object.entries(bomDefs).filter(([, def]) => (def.items || []).some(m => m.code === code));
    if (bomRefs.length > 0)
      blocks.push({ reason: "Referenced in BOM definitions", detail: `Used in: ${bomRefs.map(([k]) => k).join(", ")}` });
    const pendingRefs = pendingLog.filter(p => p.code === code);
    if (pendingRefs.length > 0)
      blocks.push({ reason: "Has pending material requests", detail: `${pendingRefs.length} open pending issue${pendingRefs.length !== 1 ? "s" : ""}` });
    const activePOs = pos.filter(p => !["rejected","received"].includes(p.status) && (p.lineItems || []).some(li => li.code === code));
    if (activePOs.length > 0)
      blocks.push({ reason: "Exists in active purchase orders", detail: `${activePOs.map(p => p.id).join(", ")}` });
    const inwardRefs  = inwardLog.filter(e => e.code === code);
    const outwardRefs = outwardLog.filter(e => (e.items || []).some(i => i.code === code));
    if (inwardRefs.length > 0 || outwardRefs.length > 0)
      blocks.push({ reason: "Has inventory transactions", detail: `${inwardRefs.length} inward, ${outwardRefs.length} outward` });
    return blocks;
  };

  // Memoize the filter + sort pipeline. 1000+ items × N keystrokes per second
  // was the bottleneck the audit flagged: every render walked the full list
  // four times (filter, sort, alerts, filteredVal). Now each only re-runs when
  // its real dependencies change.
  // 2026-11-04 (fix/perf-1) — the box shows every key at once; the table
  // follows a moment later (useDeferredValue) so typing never waits for it.
  const deferredSearch = useDeferredValue(search);
  // perf/inp-item-master (2026-11-27): the same for the status chips, the
  // Category select and the sort headers — the chip / select / arrow show the
  // new choice in the very next frame, the rows re-order a moment later
  // (React renders them in the background, so the tap never waits for them).
  // Same filter, same sort, same rows.
  const listStatus = useDeferredValue(statusFilter);
  const listCat    = useDeferredValue(catFilter);
  const listSortCol = useDeferredValue(sortCol);
  const listSortDir = useDeferredValue(sortDir);
  // motion3: rows fade in / out when the (deferred) search or a filter changes
  // — keyed on the values the rows are rendered from, so it lands with them.
  const rowsRef = useRef(null);
  useRowMotion(rowsRef, `${deferredSearch}|${listStatus}|${listCat}`);
  const filtered = useMemo(() => {
    const q = deferredSearch.trim().toLowerCase();
    return allItems.filter((i) => {
      if (listStatus === "idle") { if (!idleByKey.has(`${i.category}-${i.code}`)) return false; }
      else if (listStatus !== "all" && i.status !== listStatus) return false;
      if (listCat !== "all" && i.category !== listCat)    return false;
      if (q && !i.name.toLowerCase().includes(q) && !i.code.toLowerCase().includes(q) &&
               !(i.vendor   || "").toLowerCase().includes(q) &&
               !(i.location || "").toLowerCase().includes(q) &&
               !(i.nickname || "").toLowerCase().includes(q)) return false;   // 2027-01-01: Nickname is searchable too
      return true;
    });
  }, [allItems, deferredSearch, listStatus, listCat, idleByKey]);

  const sorted = useMemo(() => {
    return [...filtered].sort((a, b) => {
      let av, bv;
      switch (listSortCol) {
        case "code":     av = a.code;     bv = b.code;     break;
        case "category": av = a.category; bv = b.category; break;
        case "unit":     av = a.unit;     bv = b.unit;     break;
        case "stock":    av = a.stock;    bv = b.stock;    break;
        case "min":      av = a.min;      bv = b.min;      break;
        case "rate":     av = a.lastPurchaseRate || 0; bv = b.lastPurchaseRate || 0; break;
        case "status":   av = ["critical","warning","safe"].indexOf(a.status); bv = ["critical","warning","safe"].indexOf(b.status); break;
        case "vendor":   av = a.vendor || ""; bv = b.vendor || ""; break;
        // 2026-12-15 (fix) — the Location header showed a sort arrow but sorted by name.
        case "location": av = a.location || ""; bv = b.location || ""; break;
        default:         av = a.name;    bv = b.name;
      }
      if (typeof av === "number") return listSortDir === "asc" ? av - bv : bv - av;
      return listSortDir === "asc" ? String(av).localeCompare(String(bv)) : String(bv).localeCompare(String(av));
    });
  }, [filtered, listSortCol, listSortDir]);

  const toggleSort = (col) => {
    if (sortCol === col) setSortDir((d) => d === "asc" ? "desc" : "asc");
    else { setSortCol(col); setSortDir("asc"); }
  };

  const alerts      = useMemo(() => allItems.filter((i) => i.status !== "safe"), [allItems]);
  // 2026-11-04 (fix/perf-1) — draw the table in slices (150 rows, more on scroll).
  const canAdjust = canDo("inventory","adjust");
  const canEdit = canDo("inventory","edit");
  // perf (2026-11-27): smaller slices (60 first, 80 per scroll step, was 150/300)
  // so each batch's style recalculation and paint stays short. Same rows, same
  // order; Show all and Print still draw every row.
  // perf/inp-item-master: 30 first, 40 per step, next slice drawn 600 px before it
  // scrolls into view (was 1200 px). A row is 41 elements; every tap that restyles
  // the page (theme switch, sort, chips) paid for ~60 rows, now ~30 — about a
  // screen and a half. Still every row on scroll / Show all / Print.
  const masterRows = useProgressiveCount(sorted.length, `${deferredSearch}|${listStatus}|${listCat}|${listSortCol}|${listSortDir}`, { initial: 30, step: 40, margin: "600px 0px" });
  const filteredVal = useMemo(() => sorted.reduce((s, i) => s + (i.stock * (i.lastPurchaseRate || 0)), 0), [sorted]);
  // perf/list-render (04-speed 04-2): the row elements are built once per list change.
  // Opening a popup, a toast or any other page state no longer walks the drawn rows
  // (up to 400 with Show all): React sees the same row elements and skips them at once.
  // Same rows, same order, same props (setters from useState never change).
  const masterRowsShown = masterRows.shown;
  const masterRowEls = useMemo(() => sorted.slice(0, masterRowsShown).map((item) => (
    <ItemMasterRow key={`${item.category}-${item.code}`} item={item} idleDays={idleByKey.get(`${item.category}-${item.code}`) ?? null}
      isNew={lastAddedCode === item.code} canAdjust={canAdjust} canEdit={canEdit}
      setSelectedItem={setSelectedItem} setQuickAdjust={setQuickAdjust} setEditingItem={setEditingItem} />
  )), [sorted, masterRowsShown, idleByKey, lastAddedCode, canAdjust, canEdit]);
  const filtersActive = search || statusFilter !== "all" || catFilter !== "all";
  const clearFilters  = () => { setSearch(""); setStatusFilter("all"); setCatFilter("all"); };


  // perf/list-render (04-speed 04-2): a plain function, not a component made inside the page.
  // A component created on every render is a NEW type each time, so React threw away and
  // re-created all 10 header arrows on every page render (e.g. "+ Add Item"). Same arrows.
  const sortIcon = (col) =>
    sortCol !== col
      ? <span className="ml-0.5 text-slate-700 text-[9px]">⇅</span>
      : <span className="ml-0.5 text-blue-600 text-[9px]">{sortDir === "asc" ? "↑" : "↓"}</span>;

  const handleAddItem = async (machine, newItem) => {
    if (onCreateItem) {
      const res = await onCreateItem(machine, newItem);
      if (!res?.success) { appToast.error(failMessage("save the new item", res?.error)); return; }
    } else {
      // Legacy in-place fallback (only hit if InventoryPage rendered without onCreateItem)
      const itemWithHistory = { ...newItem, history: [{ date: fmtDate(new Date()), event: "Opening", change: 0, qty: newItem.stock }] };
      setItems((prev) => ({ ...prev, [machine]: [...(prev[machine] || []), itemWithHistory] }));
    }
    // onCreateItem (handleCreateItemRow) writes its own "item_created" audit
    // row — logging here as well put every new item in the Audit Trail twice.
    if (!onCreateItem) onLogAudit({
      type: "inventory_add", module: "Inventory",
      action: `Item Added: ${newItem.name} (${newItem.code})`,
      ref: newItem.code, itemCode: newItem.code, itemName: newItem.name,
      qty: newItem.stock || 0,
      newValue: { code: newItem.code, name: newItem.name, stock: newItem.stock, min: newItem.min, unit: newItem.unit, category: machine },
    });
    setShowModal(false);
    setLastAddedCode(newItem.code);
    setToast({ status: newItem.status, name: newItem.name, machine });
    setTimeout(() => { setToast(null); setLastAddedCode(null); }, 4000);
  };

  const handleDeleteRequest = (category, code) => {
    const item = items[category]?.find(i => i.code === code);
    if (!item) return;
    const blocks = computeBlocks(item);
    setDeleteModal({ item, category, blocks });
    setSelectedItem(null);
  };

  const handleConfirmDelete = async (category, code) => {
    const item = items[category]?.find(i => i.code === code);
    if (!item) return;
    if (onDeleteItem) {
      const res = await onDeleteItem(category, code);
      if (!res?.success) { appToast.error(failMessage("archive this item", res?.error)); return; }
    } else {
      setItems(prev => ({ ...prev, [category]: prev[category].filter(i => i.code !== code) }));
    }
    // onDeleteItem (handleDeleteItemRow) archives the item and logs "item_archived".
    if (!onDeleteItem) onLogAudit({ type: "item_archived", module: "Inventory", action: `Item Archived: ${item.name}`, ref: code, itemCode: code, details: { name: item.name, category } });
    setDeleteModal(null);
  };

  useEffect(() => {
    if (!selectedItem) return;
    const fresh = items[selectedItem.category]?.find((i) => i.code === selectedItem.item.code);
    if (fresh && fresh !== selectedItem.item) setSelectedItem({ item: fresh, category: selectedItem.category });
  }, [items]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSaveEdit = async (category, updatedItem) => {
    const origCode     = editingItem.item.code;
    const origCategory = editingItem.category;
    const existing     = items[origCategory]?.find((i) => i.code === origCode) || {};
    const merged       = { history: existing.history || [], trend: existing.trend || [], ...updatedItem };
    if (onUpdateItem) {
      const res = await onUpdateItem(origCode, origCategory, merged, category);
      if (!res?.success) { appToast.error(failMessage("save the item changes", res?.error)); return; }
    } else {
      setItems((prev) => {
        const next = { ...prev };
        next[origCategory] = prev[origCategory].filter((i) => i.code !== origCode);
        next[category]     = [...(next[category] || []), merged];
        return next;
      });
    }
    // onUpdateItem (handleUpdateItemRow) already logs "item_updated".
    if (!onUpdateItem) onLogAudit({
      type: "inventory_edit", module: "Inventory",
      action: `Item Updated: ${updatedItem.name} (${updatedItem.code})`,
      ref: updatedItem.code, itemCode: updatedItem.code, itemName: updatedItem.name,
      oldValue: { code: existing.code, name: existing.name, stock: existing.stock, min: existing.min, unit: existing.unit, category: origCategory },
      newValue: { code: updatedItem.code, name: updatedItem.name, stock: updatedItem.stock, min: updatedItem.min, unit: updatedItem.unit, category },
    });
    setEditingItem(null);
  };

  const cols = [
    { col: "code",     label: "Code"     },
    { col: "name",     label: "Item Name" },
    { col: "category", label: "Category" },
    { col: "unit",     label: "Unit"     },
    { col: "stock",    label: "Stock"    },
    { col: "min",      label: "Min"      },
    { col: "rate",     label: "Rate ₹"   },
    { col: "status",   label: "Status"   },
    { col: "vendor",   label: "Vendor"   },
    { col: "location", label: "Location" },
    { col: null,       label: "Actions"  },
  ];

  return (
    <div className="flex-1 overflow-y-auto" data-page="item-master">

      <Topbar title="Item Master" subtitle="Unified inventory across all categories">
        {/* Price changes report (owner 2026-12-05) — purchase/admin roles only. Read-only. */}
        {canDo("pipeline","approve") && (
          <Btn variant="ghost" size="sm" onClick={() => setShowPriceChanges(true)}><LineChart size={14} aria-hidden style={{ marginRight: 4 }} />Price changes</Btn>
        )}
        {/* 2027-01-01 (owner 09:57): a store login (issues BOMs, no purchase approval, no item add) may not
            export or import the Item Master. itemMasterTransferAllowed in ./itemMasterAccess.js.
            2027-01-01 (owner 18:08–18:11 "ek import or ek export"): ONE Export and ONE Import, same gates as before.
            Export = every login that had the old Export. Super Admin / Admin get the Export dialog (presets; its
            "Full item list" is the old Export, and the rest is the former "Export sheet"); every other login keeps the
            old one-tap Export below, unchanged.
            Import = every login that had the old "Import Items" or the Admin "Import sheet": Admin opens the sheet
            import (with an "Old format import" link to the old Import Items); any other login with item add opens
            the old Import Items directly, exactly as before. */}
        {itemMasterTransferAllowed(canDo) && <Btn variant="ghost" size="sm" onClick={async () => {
          // Super Admin / Admin: the Export dialog (presets; "Full item list" = this same old export).
          if (itemSheetAllowed) { setSheetDialog("export"); return; }
          // Every other login: the old one-tap Export, unchanged. Exports what the table shows (filters + sort applied).
          if (!sorted.length) { appToast.info("Nothing to export for current filters."); return; }
          const XLSX = await loadXLSX();
          const ws = XLSX.utils.json_to_sheet(sorted.map((i) => ({ Code: displayItemCode(i.code), Name: i.name, Category: i.category, Unit: i.unit, Stock: i.stock, Min: i.min, "Rate ₹": i.lastPurchaseRate || 0, Status: i.status, Critical: i.isCritical ? "Yes" : "", Vendor: i.vendor || "", Location: i.location || "" })));
          const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Items");
          XLSX.writeFile(wb, `item-master-${localIsoDate()}.xlsx`);
        }}><LeadIcon e="⬇️" />Export</Btn>}
        {(itemSheetAllowed || (canDo("inventory","add") && itemMasterTransferAllowed(canDo))) && (
          <button onClick={() => (itemSheetAllowed ? setSheetDialog("import") : setShowImport(true))} disabled={importBusy} aria-busy={importBusy}
                  className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-slate-900 hover:border-slate-300 transition-all flex items-center gap-1.5">
            <LeadIcon e="⬆" />{importBusy ? "Importing…" : "Import"}
          </button>
        )}
        {/* Trial AND Live, Super Admin / Admin only. Archives (restorable), never deletes;
            BOMs box starts unticked; already-archived rows are skipped.
            Desktop/tablet only (hidden < 640px) so "+ Add Item" keeps its room on phones. */}
        {canClearDemoData && canDo("inventory","delete") && (
          <button onClick={() => setShowClearDemo(true)}
                  title="Archive demo items and BOMs together (Super Admin / Admin only)"
                  className="text-xs font-bold px-3 py-1.5 rounded-lg border transition-all hidden sm:flex items-center gap-1.5"
                  style={{ borderColor: "rgba(217,119,6,0.35)", color: "#b45309" }}>
            <LeadIcon e="🧹" />Clear Demo Data
          </button>
        )}
        {canDo("inventory","add") && <Btn variant="primary" size="sm" onClick={() => startTransition(() => setShowModal(true))}>+ Add Item<SuccessTick on={toast} /></Btn>}
      </Topbar>

      <div className="p-6 space-y-4">
        {/* Metric cards */}
        <div className="im-metrics grid grid-cols-2 lg:grid-cols-5 gap-4">
          <MetricCard label="Total SKUs"    value={totalSKUs.toLocaleString("en-IN")} barPct={totalSKUs ? Math.round((safeCount / totalSKUs) * 100) : 0} barColor="#2E50D6" icon="📦" />
          <MetricCard label="Critical"      value={String(criticalCount)} valueColor="#dc2626" icon="🚨"
                      barPct={totalSKUs ? Math.round((criticalCount / totalSKUs) * 100) : 0} barColor="#ef4444" />
          <MetricCard label="Low Stock"     value={String(warningCount)}  valueColor="#d97706" icon="⚠️"
                      barPct={totalSKUs ? Math.round((warningCount / totalSKUs) * 100) : 0} barColor="#D97706" />
          <MetricCard label="Safe"          value={String(safeCount)} valueColor="#15803d" icon="✅"
                      barPct={totalSKUs ? Math.round((safeCount / totalSKUs) * 100) : 0} barColor="#22c55e" />
          {/* Idle stock — tap to show only idle items (tap again for all). Show-only. */}
          <button type="button" data-im-idle-card="" aria-pressed={statusFilter === "idle"}
                  title={`Items with stock and no movement for ${IDLE_DAYS}+ days`}
                  onClick={() => setStatusFilter((f) => (f === "idle" ? "all" : "idle"))}
                  className="text-left rounded-2xl">
            <MetricCard label="Idle stock" value={String(idle.count)} valueColor="#475569" icon="⏸" highlight={statusFilter === "idle"}
                        delta={idle.value == null ? "Value —" : `Value ${rupees(idle.value)}`}
                        barPct={totalSKUs ? Math.round((idle.count / totalSKUs) * 100) : 0} barColor="#64748b" />
          </button>
        </div>

        {/* ATTENTION panel — collapsible. Default collapsed so the inventory
            table stays visible above the fold. Summary always shows the
            critical/warning counts; the chip list is only revealed when the
            operator chooses to expand. State persists in localStorage. */}
        {alerts.length > 0 && (() => {
          const critCount = alerts.filter((i) => i.status === "critical").length;
          const warnCount = alerts.filter((i) => i.status === "warning").length;
          const summary   = critCount > 0 && warnCount > 0
            ? `${critCount} Critical · ${warnCount} Low Stock`
            : critCount > 0
              ? `${critCount} Critical Item${critCount !== 1 ? "s" : ""}`
              : `${warnCount} Low Stock Item${warnCount !== 1 ? "s" : ""}`;
          const chipFor = (i) => (
            <button key={i.code}
                    onClick={() => setSelectedItem({ item: { ...i }, category: i.category })}
                    className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-lg transition-all hover:opacity-80 flex-shrink-0"
                    style={{
                      background: i.status === "critical" ? "rgba(220,38,38,0.08)" : "rgba(217,119,6,0.08)",
                      border: i.status === "critical" ? "1px solid rgba(220,38,38,0.22)" : "1px solid rgba(217,119,6,0.22)",
                      color: i.status === "critical" ? "#dc2626" : "#b45309",
                    }}>
              {displayItemCode(i.code) || i.nickname || NO_CODE_LABEL} · {i.stock} {i.unit}
            </button>
          );
          return (
            <div className="wu-attn rounded-xl"
                 style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.18)" }}>
              {/* Header row — clickable, ~60px tall. Always visible. */}
              <button
                onClick={() => setAttentionOpen((v) => !v)}
                aria-expanded={attentionOpen}
                aria-controls="erp-attention-body"
                className="w-full flex items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-transparent rounded-xl"
                style={{ minHeight: 48 }}>
                <span className="text-[10px] font-black text-red-600 uppercase tracking-[0.08em] flex-shrink-0"><LeadIcon e="⚠" />Attention</span>
                <span className="text-[11px] font-bold" style={{ color: "var(--text-strong)" }}>({summary})</span>
                {/* Preview: first 10 chips inline when collapsed, +N more badge */}
                {!attentionOpen && (
                  <div className="hidden md:flex items-center gap-1.5 overflow-hidden flex-1 min-w-0">
                    {/* Preview chips are labels, not buttons: they sit inside the
                        header toggle and a <button> may not contain a <button>. */}
                    {alerts.slice(0, 10).map((i) => (
                      <span key={i.code} className="wu-attn-chip text-[10px] font-bold font-mono px-2 py-0.5 rounded-lg flex-shrink-0" data-status={i.status}
                            style={{ background: i.status === "critical" ? "rgba(220,38,38,0.08)" : "rgba(217,119,6,0.08)", border: i.status === "critical" ? "1px solid rgba(220,38,38,0.22)" : "1px solid rgba(217,119,6,0.22)", color: i.status === "critical" ? "#dc2626" : "#b45309" }}>
                        {displayItemCode(i.code) || i.nickname || NO_CODE_LABEL} · {i.stock} {i.unit}
                      </span>
                    ))}
                    {alerts.length > 10 && (
                      <span className="text-[10px] font-bold text-slate-400 px-2 py-0.5 rounded-lg flex-shrink-0"
                            style={{ background: "rgba(17,24,39,0.04)", border: "1px solid var(--border-rim)" }}>
                        +{alerts.length - 10} more
                      </span>
                    )}
                  </div>
                )}
                <span className="ml-auto text-[10px] font-bold text-slate-400 flex items-center gap-1 flex-shrink-0">
                  {attentionOpen ? "▲ Hide Items" : "▼ Show Items"}
                </span>
              </button>
              {/* Body — only mounted when expanded. Internal scroll caps the
                  height so 83 chips can't push the table off the page. */}
              {attentionListOpen && (
                <div id="erp-attention-body"
                     className="px-4 pb-3 pt-1 flex flex-wrap gap-1.5 overflow-y-auto"
                     style={{ maxHeight: 180, borderTop: "1px solid rgba(239,68,68,0.12)" }}>
                  {alerts.map(chipFor)}
                </div>
              )}
            </div>
          );
        })()}

        {/* Filter bar */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex gap-0.5 bg-slate-50 rounded-lg p-0.5 border border-slate-200">
            {[
              { key: "all",      label: `All (${totalSKUs})`,              active: "bg-blue-50 text-blue-700 border border-blue-200"       },
              { key: "critical", label: `Critical (${criticalCount})`,     active: "bg-red-50 text-red-700 border border-red-200"             },
              { key: "warning",  label: `Low (${warningCount})`,           active: "bg-amber-50 text-amber-700 border border-amber-200"   },
              { key: "safe",     label: `Safe (${safeCount})`,             active: "bg-green-50 text-green-700 border border-green-200"      },
              { key: "idle",     label: `Idle (${idle.count})`,            active: "bg-slate-100 text-slate-700 border border-slate-300"     },
            ].map(({ key, label, active }) => (
              <button key={key} onClick={() => setStatusFilter(key)}
                      className={`px-3 py-1.5 rounded-md text-[11px] font-bold transition-all ${statusFilter === key ? active : "text-slate-600 hover:text-slate-900"}`}>
                {label}
              </button>
            ))}
          </div>

          <select aria-label="Category" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}
                  className="border border-slate-200 rounded-lg px-3 py-1.5 text-xs outline-none"
                  style={{ background: "#ffffff", color: "#111827" }}>
            <option value="all">All Categories</option>
            {machines.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>

          <div className="relative ml-auto">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 text-[11px] pointer-events-none"><Glyph e="🔍" size={13} /></span>
            <input ref={searchRef} value={search} onChange={(e) => setSearch(e.target.value)}
                   aria-label="Search items" placeholder="Search code, name, vendor, location..."
                   className="bg-slate-50 border border-slate-200 rounded-lg pl-7 pr-3 py-1.5 text-xs placeholder-slate-400 outline-none focus:border-blue-500/40 w-72 transition-all"
                   style={{ color: "var(--text-strong)" }} />
          </div>

          {filtersActive && (
            <button onClick={clearFilters}
                    className="text-[10px] font-bold text-slate-500 hover:text-red-600 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-red-500/40 transition-all">
              ✕ Clear
            </button>
          )}
        </div>

        {/* Master table (phones: drawn as cards — item-master.css) */}
        <div className="wu-imtable-box bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            {/* data-pin-actions: same test the B6 pinned-Actions CSS used to make with :has()
                (a button in the last body cell), now said by the page — see glass.css B6. */}
            <table className="w-full" data-pin-actions={((sorted.length > 0 && masterRows.shown > 0 && (canAdjust || canEdit)) || masterRows.more > 0 || (sorted.length === 0 && filtersActive)) ? "" : undefined}>
              <thead>
                <tr className="border-b border-slate-200" style={{ background: "rgba(17,24,39,0.03)" }}>
                  {cols.map(({ col, label }) => (
                    // fix/ui-a11y-hunt-17dec (owner 2026-12-17 16:40): a sortable header is a real <button>
                    // (Tab + Enter / Space) and the <th> says the sort order (aria-sort). Same look.
                    <th key={label} aria-sort={col ? (sortCol === col ? (sortDir === "asc" ? "ascending" : "descending") : "none") : undefined}
                        className={`text-left text-[10px] font-semibold text-slate-600 uppercase tracking-[0.06em] px-4 py-3 ${col ? "cursor-pointer hover:text-slate-900 select-none" : ""}`}>
                      {col ? (
                        <button type="button" onClick={() => toggleSort(col)} className="text-left cursor-pointer select-none"
                                style={{ font: "inherit", color: "inherit", letterSpacing: "inherit", textTransform: "inherit" }}>
                          {label}{col && sortIcon(col)}
                        </button>
                      ) : label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody ref={rowsRef}>
                {sorted.length === 0 ? (
                  <tr>
                    <td colSpan={11} className="px-4 py-12 text-center text-xs text-slate-600">
                      <EmptyArt />
                      No items match your filters.
                      {filtersActive && <button onClick={clearFilters} className="text-blue-600 font-bold ml-1 hover:underline">Clear filters</button>}
                    </td>
                  </tr>
                ) : masterRowEls}
                {masterRows.more > 0 && (
                  <tr ref={masterRows.sentinelRef} data-more-rows={masterRows.more}>
                    <td colSpan={11} className="px-4 py-3 text-center text-[11px]" style={{ color: "var(--text-muted)" }}>
                      <MoreRowsNote rows={masterRows} />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between"
               style={{ background: "#f8f9fb" }}>
            <div className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              Showing <span className="font-bold" style={{ color: "var(--text-strong)" }}>{sorted.length}</span> of <span className="font-bold" style={{ color: "var(--text-strong)" }}>{totalSKUs}</span> items
            </div>
            <div className="text-[11px] tabular-nums" style={{ color: "var(--text-muted)" }}>
              Inventory Value:{" "}
              <span className="font-bold" style={{ color: "#2E50D6" }}>{rupees(filteredVal)}</span>
              {filtersActive && <span className="ml-1" style={{ color: "var(--text-dim)" }}>(filtered)</span>}
            </div>
          </div>
        </div>

        {/* 2026-11-05 — archived items (never deleted): collapsed, Restore guarded
            by the same permission as Archive. */}
        <ArchivedSection kind="item" testId="items" rows={archivedItems || []}
                         getKey={(r) => r.item?.code} getName={(r) => `${r.item?.name || r.item?.code} (${r.item?.code})`}
                         getMeta={(r) => `${r.category} · stock ${r.item?.stock ?? 0} ${r.item?.unit || ""}`}
                         canRestore={!!onRestoreItem && canDo("inventory","delete")} onRestore={onRestoreItem} />
      </div>

      {/* perf/inp-modal-order (2026-11-27): popups, the archive confirm and the toast are
          drawn AFTER the page instead of before it. Inserting a node in front of the page
          made the browser restyle every following element (Tailwind space-y / divide-y
          rules use "~"): ~1,150 elements per popup. Same popups, same layers (fixed, z-index).
          "+ Add Item" mounts its form as a React transition: the button answers in the next
          frame, the form (≈150 elements) is drawn right after. */}
      {showModal && <AddItemModal machines={machines} onSave={handleAddItem} onClose={() => setShowModal(false)} vendorList={vendorList} existingCodes={allCodes} />}
      {showClearDemo && canClearDemoData && canDo("inventory","delete") && (
        <ClearDemoDataModal
          items={items}
          bomDefs={bomDefs}
          onDeleteItem={onDeleteItem}
          onDeleteBOM={onDeleteBOM}
          onClose={() => setShowClearDemo(false)}
          onDone={() => setToast({ status: "safe", name: "Demo data archived", machine: "Cleanup" })}
        />
      )}

      {showImport && (
        <SafeBoundary name="item-import" overlay message="Something went wrong, close and try again" onClose={() => setShowImport(false)}>
        <ItemImportModal
          items={items}
          busy={importBusy}
          onImport={async (importRows /* , readyCount, updateCount */) => {
            if (importBusyRef.current) return;   // already running: never double-run
            importBusyRef.current = true;
            setImportBusy(true);
            try {
            // Delegate to App-side handler (per-row, mirrors handleBulkAddVendors so a
            // single bad row never kills the batch). Falls back to a no-op summary if
            // the parent didn't pass onBulkAddItems (e.g. legacy render).
            const res = onBulkAddItems
              ? await onBulkAddItems(importRows)
              : { imported: 0, updated: 0, failed: 0 };
            const r = res || { imported: 0, updated: 0, failed: 0 };
            // Spec format: "Imported X · Updated Y · Failed Z" — always show all
            // three counters so the operator can see at a glance what happened.
            const summary = `Imported ${r.imported} · Updated ${r.updated}${r.skipped ? ` · ${r.skipped} skipped (already exist)` : ""}${r.unitMissing ? ` · Unit missing on ${r.unitMissing}` : ""} · Failed ${r.failed}`;
            setToast({ status: r.failed > 0 ? "warning" : "safe", name: summary, machine: "Import" });
            setTimeout(() => setToast(null), 4500);
            } finally {
              importBusyRef.current = false;
              setImportBusy(false);
              setShowImport(false);
            }
          }}
          onClose={() => { if (!importBusyRef.current) setShowImport(false); }}
        />
        </SafeBoundary>
      )}
      {sheetDialog && itemSheetAllowed && (
        <SafeBoundary name="item-sheet-io" overlay message="Something went wrong, close and try again" onClose={() => setSheetDialog(null)}>
          <Suspense fallback={null}>
            {sheetDialog === "export" ? (
              <ItemExportDialog items={items} tableItems={sorted} onClose={() => setSheetDialog(null)} onDone={appToast.info} canSheet={itemSheetAllowed} />
            ) : (
            <ItemSheetDialog mode={sheetDialog} items={items} tableItems={sorted} archivedItems={archivedItems} onApply={handleApplyItemImport} onUndo={handleUndoItemImport}
                             onListImports={handleListItemImports} onClose={() => setSheetDialog(null)} onDone={appToast.info}
                             onOldImport={canDo("inventory","add") && itemMasterTransferAllowed(canDo) ? () => { setSheetDialog(null); setShowImport(true); } : null} />
            )}
          </Suspense>
        </SafeBoundary>
      )}
      {showPriceChanges && canDo("pipeline","approve") && (
        <PriceChangesSheet pos={pos} onClose={() => setShowPriceChanges(false)}
          onOpenItem={(code) => {
            for (const [category, arr] of Object.entries(items || {})) {
              const it = (arr || []).find((x) => x.code === code);
              if (it) { setShowPriceChanges(false); setSelectedItem({ item: { ...it }, category, focus: "price" }); return; }
            }
          }} />
      )}

      {selectedItem && (
        <ItemDetailModal
          item={selectedItem.item} category={selectedItem.category} focusSection={selectedItem.focus}
          onClose={() => setSelectedItem(null)}
          onDelete={canDo("inventory","delete") ? () => handleDeleteRequest(selectedItem.category, selectedItem.item.code) : undefined}
          onUpdateStock={canDo("inventory","adjust") ? (delta) => handleUpdateStock(selectedItem.category, selectedItem.item.code, delta) : undefined}
          onEdit={canDo("inventory","edit") ? () => { setEditingItem(selectedItem); setSelectedItem(null); } : undefined}
          onCorrectStock={onCorrectStock && canDo("inventory","adjust") ? onCorrectStock : undefined}
          vendorList={vendorList}
          outwardLog={outwardLog}
          bomDefs={bomDefs}
          machineLog={machineLog}
          inwardLog={inwardLog}
          pos={pos}
        />
      )}
      {editingItem && canDo("inventory","edit") && (
        <AddItemModal machines={machines} onSave={handleSaveEdit} onClose={() => setEditingItem(null)}
                      initialValues={{ ...editingItem.item, machine: editingItem.category }} vendorList={vendorList} existingCodes={allCodes}
                      codeLockReason={(() => {
                        const code = editingItem.item.code;
                        const boms = Object.entries(bomDefs).filter(([, d]) => (d.items || []).some((m) => m.code === code)).map(([k]) => k);
                        if (boms.length) return `used in BOM ${boms.join(", ")}`;
                        if (pendingLog.some((p) => p.code === code)) return "it has open pending stock";
                        const po = pos.find((p) => !["rejected", "received"].includes(p.status) && (p.lineItems || []).some((li) => li.code === code));
                        if (po) return `it is on open purchase order ${po.id}`;
                        return "";
                      })()} />
      )}
      {quickAdjust && (
        <QuickStockModal item={quickAdjust.item} mode={quickAdjust.mode}
                         onConfirm={(delta) => handleUpdateStock(quickAdjust.category, quickAdjust.item.code, delta)}
                         onClose={() => setQuickAdjust(null)} />
      )}

      {/* ── Archive Confirmation Modal (2026-11-05: archive, never delete) ── */}
      {deleteModal && (
        <div className="modal-backdrop fixed inset-0 z-[60] flex items-center justify-center p-4"
             style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
             onClick={e => e.target === e.currentTarget && setDeleteModal(null)}>
          <div className="w-full max-w-sm rounded-2xl overflow-hidden"
               style={{ background: "var(--surface-elevated)", border: "1px solid rgba(239,68,68,0.4)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)", animation: "slideUp 0.25s ease both" }}>

            {/* Header */}
            <div className="px-5 py-4 border-b border-slate-200" style={{ background: "rgba(239,68,68,0.06)" }}>
              <div className="text-sm font-black text-amber-700">{archiveConfirmTitle("item", deleteModal.item.name)}</div>
              <div className="text-[10px] text-slate-500 mt-0.5">{deleteModal.item.name} · {deleteModal.item.code}</div>
            </div>

            {/* Body */}
            <div className="px-5 py-4 space-y-3">
              {deleteModal.blocks.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold text-yellow-400 uppercase tracking-[0.06em] mb-2"><LeadIcon e="⚠" />Warning — this item has active data</div>
                  {deleteModal.blocks.map((b, i) => (
                    <div key={i} className="flex items-start gap-2.5 px-3 py-2 rounded-xl"
                         style={{ background: "rgba(234,179,8,0.05)", border: "1px solid rgba(234,179,8,0.15)" }}>
                      <span className="text-yellow-500 flex-shrink-0 text-xs mt-0.5">⚠</span>
                      <div>
                        <div className="text-[10px] font-bold text-yellow-300">{b.reason}</div>
                        <div className="text-[10px] text-slate-500 mt-0.5">{b.detail}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
              <div className="text-[11px] text-slate-400 leading-relaxed">
                <span className="text-slate-900 font-semibold">{deleteModal.item.name}</span> will be hidden from Item Master and selectors. Its stock, rates and history are kept — restore it any time from Archived at the bottom of Item Master.
              </div>
            </div>

            {/* Footer — Cancel autofocuses so Enter on an accidental open
                dismisses the destructive action by default. */}
            <div className="px-5 py-4 border-t border-slate-200 flex gap-2" style={{ background: "#f8f9fb" }}>
              <Btn variant="ghost" size="sm" autoFocus onClick={() => setDeleteModal(null)}>Cancel</Btn>
              <div className="flex-1" />
              <button onClick={() => handleConfirmDelete(deleteModal.category, deleteModal.item.code)}
                      className="inline-flex items-center gap-1.5 text-xs font-semibold rounded-lg px-4 py-1.5 text-white border transition-all"
                      style={{ background: "#b45309", borderColor: "rgba(217,119,6,0.5)", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
                <LeadIcon e="🗄" />Archive item
              </button>
            </div>
          </div>
        </div>
      )}

      <PageToastLive>{toast && (
        <div className="page-toast fixed bottom-6 right-6 z-[60] flex items-center gap-3 px-5 py-3.5 rounded-2xl"
             style={{ background: "var(--surface-raised)", border: `1px solid ${toast.status === "critical" ? "rgba(239,68,68,0.45)" : toast.status === "warning" ? "rgba(217, 119, 6,0.45)" : "rgba(34,197,94,0.45)"}`, boxShadow: "0 20px 60px rgba(17,24,39,0.14)", animation: "slideUp 0.3s ease both" }}>
          <span className="text-lg">{toast.status === "critical" ? "🔴" : toast.status === "warning" ? "🟠" : "✅"}</span>
          <div>
            <div className="text-xs font-black text-slate-900">{toast.name} added</div>
            <div className="text-xs text-slate-500 mt-0.5">Category: {toast.machine}</div>
          </div>
          <StatusBadge status={toast.status} />
          <button onClick={() => setToast(null)} aria-label="Close message" className="ml-1 w-5 h-5 rounded flex items-center justify-center text-slate-600 hover:text-slate-500 text-[10px]">✕</button>
        </div>
      )}</PageToastLive>
    </div>
  );
}

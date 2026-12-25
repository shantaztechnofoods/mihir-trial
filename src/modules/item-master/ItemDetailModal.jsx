// src/modules/inventory/ItemDetailModal.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useMemo, useRef } from "react";
import { PriceHistoryPanel } from "../../shared/components/PriceHistory.jsx";
import { buildPriceHistory } from "../../utils/priceHistory.js";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { monthIndex } from "../../utils/parseDate.js";
import { parseStoreQty, roundQty, rupees } from "../../shared/format.js";
import { Btn, StatusBadge, statusConfig } from "../../shared/ui/primitives.jsx";
import { stockCorrectionPreview } from "./stockCorrection.js";
import { monthKeyOf, compareDateDesc, displayItemDate, inCustomDayRange } from "./itemDates.js";
import { mergeItemHistory } from "./itemHistory.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { fetchItemHistory } from "../../stores/itemsStore.js";
import { vendorRankLabel } from "../../utils/vendorPreference.js";
import { safeMediaHref, safeImageSrc } from "../../utils/safeUrl.js";

// Rows fetched per item; when this many come back there may be older ones.
const HISTORY_LIMIT = 200;

// ─── ITEM DETAIL MODAL ───────────────────────────────────────────────────────

export function ItemDetailModal({ item, category, onClose, onDelete, onUpdateStock, onCorrectStock, onEdit, vendorList = [], outwardLog = [], bomDefs = {}, machineLog = [], inwardLog = [], pos = [], focusSection = null }) {
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  const [adjustMode, setAdjustMode] = useState(null);
  const [adjustQty,  setAdjustQty]  = useState("");
  const [corrOpen,   setCorrOpen]   = useState(false);
  const [corrQty,    setCorrQty]    = useState("");
  const [corrReason, setCorrReason] = useState("");
  const [corrBusy,   setCorrBusy]   = useState(false);
  const [corrErr,    setCorrErr]    = useState("");
  const [mvFilter,   setMvFilter]   = useState("all");
  const [mvDateFrom, setMvDateFrom] = useState("");
  const [mvDateTo,   setMvDateTo]   = useState("");

  // Purchase price history — read-only, from the PO lines for this item code.
  const priceHist = useMemo(() => buildPriceHistory(pos, item.code), [pos, item.code]);
  // Opened from Item Master → Price changes: land on the Price history section.
  useEffect(() => {
    if (focusSection !== "price") return;
    const t = setTimeout(() => document.querySelector("[data-price-history]")?.scrollIntoView({ block: "start", behavior: "smooth" }), 120);
    return () => clearTimeout(t);
  }, [focusSection]);
  const cfg      = statusConfig[item.status];
  const stockPct = item.min > 0 ? Math.min(Math.round((item.stock / item.min) * 100), 150) : 0;

  // Supabase items load with history: [] — fetch item_history (read-only) when
  // the popup opens. Rows added in this session (item.history) come first.
  const [loadedHistory, setLoadedHistory] = useState(null);
  const [histLoading,   setHistLoading]   = useState(false);
  // item.history length when the fetch returned; newer session rows are not in it.
  const [sessionAtFetch, setSessionAtFetch] = useState(0);
  const sessionLenRef = useRef(0);
  sessionLenRef.current = (item?.history || []).length;
  useEffect(() => {
    if (!isSupabaseEnabled() || !item?.id) return undefined;
    let alive = true;
    setHistLoading(true);
    fetchItemHistory(item.id, { limit: HISTORY_LIMIT })
      .then((rows) => { if (alive) { setSessionAtFetch(sessionLenRef.current); setLoadedHistory(Array.isArray(rows) ? rows : []); } })
      .catch((e) => { console.warn("[item_history:fetch] failed", e); if (alive) setLoadedHistory([]); })
      .finally(() => { if (alive) setHistLoading(false); });
    return () => { alive = false; };
  }, [item?.id]);
  // Session rows are also in the DB fetch — merge without showing them twice.
  const history     = mergeItemHistory(item.history, loadedHistory, item.code, { freshCount: (item.history || []).length - sessionAtFetch });
  const historyCapped = (loadedHistory || []).length >= HISTORY_LIMIT;
  const lastUpdated = history.length > 0 ? history[0].date : (histLoading ? "Loading…" : "—");
  const invValue    = item.lastPurchaseRate ? (item.stock * item.lastPurchaseRate) : 0;

  const adjustParsed = parseStoreQty(adjustQty);
  const adjustOver   = adjustMode === "remove" && adjustParsed > item.stock;
  const handleAdjust = () => {
    const qty = adjustParsed;
    if (!(qty > 0) || adjustOver) return;
    onUpdateStock(adjustMode === "add" ? qty : -qty);
    setAdjustMode(null);
    setAdjustQty("");
  };

  const corrPreview = stockCorrectionPreview(item.stock, corrQty, corrReason);
  const closeCorrection = () => { setCorrOpen(false); setCorrQty(""); setCorrReason(""); setCorrErr(""); };
  const handleCorrect = async () => {
    if (!onCorrectStock || corrBusy || !corrPreview.valid) return;
    setCorrBusy(true); setCorrErr("");
    try {
      const res = await onCorrectStock(category, item.code, corrPreview.newQty, corrReason.trim());
      if (res?.success) { closeCorrection(); onClose(); }
      else setCorrErr(res?.error || "Stock correction failed.");
    } catch (e) {
      setCorrErr(e?.message || "Stock correction failed.");
    } finally {
      setCorrBusy(false);
    }
  };

  const glowColor = item.status === "critical" ? "color-mix(in srgb, var(--fl-stuck, #B93420) 30%, transparent)" : item.status === "warning" ? "color-mix(in srgb, var(--fl-amber, #FFB31A) 30%, transparent)" : "color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)";
  const barGrad   = item.status === "critical" ? "var(--fl-stuck, #B93420)" : item.status === "warning" ? "var(--fl-warn, #8A5A00)" : "var(--fl-ok, #0B5D44)";

  return (
    <div className="modal-backdrop fk fixed inset-0 z-50 flex items-center justify-center p-4"
         style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}
         onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg flex flex-col rounded-2xl overflow-hidden"
           style={{
             maxHeight: "90vh",
             background: "var(--surface-elevated)",
             border: `1px solid ${glowColor}`,
             boxShadow: `0 40px 100px rgb(var(--fl-shade, 16 35 28) / 0.22), 0 0 0 1px rgb(var(--fl-shade, 16 35 28) / 0.04)`,
             animation: "slideUp 0.25s ease both",
           }}>

        {/* Header */}
        <div className="fk-dlg-head px-6 py-5 border-b border-slate-200 flex items-start justify-between flex-shrink-0">
          <div className="flex-1 min-w-0 pr-3 flex items-start gap-3">
            {/* Optional item photo (Phase 1 item media) */}
            {safeImageSrc(item.photo) && (
              <a href={safeMediaHref(item.photo) || undefined} target="_blank" rel="noopener noreferrer" title="Open photo"
                 className="w-12 h-12 rounded-lg overflow-hidden flex-shrink-0"
                 style={{ border: "1px solid var(--fl-line, #C3CFC7)" }}>
                <img src={safeImageSrc(item.photo)} alt={item.name} className="w-full h-full object-cover" />
              </a>
            )}
            <div className="flex-1 min-w-0">
              <div className="fk-dlg-title text-[15px] font-semibold text-slate-900 leading-snug truncate">{item.name}</div>
              <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                <span className="text-[10px] font-mono font-bold text-blue-400">{item.code}</span>
                <span className="text-slate-700">·</span>
                <StatusBadge status={item.status} />
                <span className="text-slate-700">·</span>
                <span className="text-[10px] text-slate-500">{category}</span>
                {item.designFile && (
                  <a href={safeMediaHref(item.designFile) || undefined} target="_blank" rel="noopener noreferrer" title={item.designName || "Open design"}
                     className="text-[10px] font-bold text-violet-300 bg-violet-500/10 border border-violet-500/30 px-2 py-0.5 rounded-full hover:bg-violet-500/20 transition-all">
                    <LeadIcon e="📐" />View Design
                  </a>
                )}
              </div>
            </div>
          </div>
          <button onClick={onClose} aria-label="Close"
                  className="modal-x w-8 h-8 rounded-lg bg-slate-50 hover:bg-red-500/20 hover:text-red-400 text-slate-500 transition-all duration-200 flex items-center justify-center text-sm font-bold flex-shrink-0">
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">

          {/* Stock level card */}
          <div className="fk-stockcard p-4 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: `1px solid ${glowColor}` }}>
            <div className="flex items-end justify-between mb-3">
              <div>
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.08em] mb-1">Current Stock</div>
                <div className="text-4xl font-black leading-none"
                     style={{ fontFamily: "'Inter','SF Pro Text',system-ui,sans-serif", fontVariantNumeric: "tabular-nums", color: cfg.dot || cfg.style?.color || "var(--text-strong)" }}>
                  {item.stock}
                  <span className="text-sm font-bold text-slate-500 ml-1.5">{item.unit}</span>
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.08em] mb-1">Min Level</div>
                <div className="text-xl font-black text-slate-400"
                     style={{ fontFamily: "'Inter','SF Pro Text',system-ui,sans-serif", fontVariantNumeric: "tabular-nums" }}>
                  {item.min} <span className="text-xs text-slate-600">{item.unit}</span>
                </div>
              </div>
            </div>
            <div className="h-1.5 bg-slate-50 rounded-full overflow-hidden">
              <div className="h-full rounded-full"
                   style={{ width: `${Math.min(stockPct, 100)}%`, background: barGrad }} />
            </div>
            <div className="flex justify-between mt-1.5">
              <span className="text-[10px] text-slate-700">0</span>
              <span className="text-[10px] text-slate-700">Min: {item.min} {item.unit}</span>
            </div>

            {/* Reserved / Available — live from the inventory engine (Supabase mode) */}
            {item.reservedStock != null && (
              <div className="grid grid-cols-2 gap-2 mt-3">
                <div className="px-3 py-2 rounded-lg text-center" style={{ background: "rgba(124,58,237,0.07)", border: "1px solid rgba(124,58,237,0.20)" }}>
                  <div className="text-[9px] font-black uppercase tracking-[0.06em] text-violet-600 mb-0.5">Reserved</div>
                  <div className="text-sm font-black text-violet-700" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {item.reservedStock} <span className="text-[10px] text-slate-500">{item.unit}</span>
                  </div>
                </div>
                <div className="px-3 py-2 rounded-lg text-center" style={{ background: "color-mix(in srgb, var(--fl-ok, #0B5D44) 13%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)" }}>
                  <div className="text-[9px] font-black uppercase tracking-[0.06em] text-emerald-600 mb-0.5">Available</div>
                  <div className="text-sm font-black text-emerald-700" style={{ fontVariantNumeric: "tabular-nums" }}>
                    {item.availableStock} <span className="text-[10px] text-slate-500">{item.unit}</span>
                  </div>
                </div>
              </div>
            )}

            {/* Reorder warning — available has dropped to/below the reorder level */}
            {item.reorderLevel > 0 && (item.availableStock ?? item.stock) <= item.reorderLevel && (
              <div className="mt-3 px-3 py-2 rounded-lg flex items-center gap-2" style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 14%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 39%, transparent)" }}>
                <span className="text-sm">⚠️</span>
                <span className="text-[11px] font-bold text-red-700">Below reorder level ({item.reorderLevel} {item.unit}) — reorder recommended</span>
              </div>
            )}
          </div>

          {/* Details grid */}
          <div className="grid grid-cols-2 gap-2">
            {[
              { label: "Item Code",        value: item.code,              mono: true  },
              { label: "Category",         value: category                            },
              { label: "Min Stock",        value: `${item.min} ${item.unit}`, mono: true },
              { label: "Last Updated",     value: lastUpdated                         },
              { label: "Storage Location", value: item.location || "—",  full: true  },
              { label: "Last Rate",        value: item.lastPurchaseRate ? `₹ ${Number(item.lastPurchaseRate).toLocaleString("en-IN")} / ${item.unit}` : "—", mono: true },
              { label: "Inventory Value",  value: invValue ? rupees(invValue) : "—", mono: true, highlight: true },
            ].map(({ label, value, mono, full, highlight }) => (
              <div key={label} className={`px-3.5 py-3 rounded-xl ${full ? "col-span-2" : ""}`}
                   style={{ background: highlight ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 8%, transparent)" : "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: highlight ? "1px solid color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)" : "1px solid var(--fl-line, #C3CFC7)" }}>
                <div className="text-[9px] font-black uppercase tracking-[0.06em] mb-1" style={{ color: highlight ? "var(--fl-ok, #0B5D44)" : "var(--fl-muted, #4C6057)" }}>{label}</div>
                <div className={`text-xs font-semibold ${highlight ? "text-green-700" : ""} ${mono ? "font-mono" : ""}`}
                     style={{ ...(mono ? { fontFamily: "'Inter','SF Pro Text',system-ui,sans-serif", letterSpacing: "0.04em" } : {}), ...(!highlight ? { color: "var(--text-strong)" } : {}) }}>
                  {value}
                </div>
              </div>
            ))}
          </div>

          {/* Linked Vendors */}
          {(() => {
            const roleColor = (r) => r === "Preferred" ? "var(--fl-warn, #8A5A00)" : r === "Approved" ? "var(--fl-ok, #0B5D44)" : "var(--fl-muted, #4C6057)";
            const roleIcon  = (r) => r === "Preferred" ? "⭐" : r === "Approved" ? "✅" : "🔘";
            const links = item.vendorLinks?.length
              ? [...item.vendorLinks].sort((a, b) => {
                  const o = { Preferred: 0, Approved: 1, Backup: 2 };
                  return (o[a.role] ?? 3) - (o[b.role] ?? 3);
                })
              : (item.vendor ? [{ vendorId: item.vendorId || "", vendorName: item.vendor, role: "Preferred" }] : []);
            if (links.length === 0) return null;
            return (
              <div>
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.08em] mb-2">
                  Linked Vendors ({links.length})
                </div>
                <div className="space-y-1.5">
                  {links.map((link, i) => {
                    const v = vendorList.find((x) => x.id === link.vendorId);
                    const rc = roleColor(link.role);
                    return (
                      <div key={i} className="flex items-start gap-2.5 px-3 py-2.5 rounded-xl border" data-item-vendor-rank={link.role}
                           style={{ background: `color-mix(in srgb, ${rc} 4%, transparent)`, borderColor: `color-mix(in srgb, ${rc} 19%, transparent)` }}>
                        <span className="text-[12px] mt-0.5 flex-shrink-0">{roleIcon(link.role)}</span>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-xs font-bold" style={{ color: "var(--text-strong)" }}>{link.vendorName}</span>
                            <span className="text-[8px] font-black px-1.5 py-0.5 rounded-full"
                                  style={{ color: rc, background: `color-mix(in srgb, ${rc} 13%, transparent)`, border: `1px solid color-mix(in srgb, ${rc} 26%, transparent)` }}>
                              {vendorRankLabel(link.role) ? `${vendorRankLabel(link.role)} · ${link.role}` : link.role}
                            </span>
                          </div>
                          {v && (
                            <div className="text-[9px] text-slate-500 flex flex-wrap gap-2 mt-0.5">
                              {v.contactPerson && <span><LeadIcon e="👤" />{v.contactPerson}</span>}
                              {v.phone && <span><LeadIcon e="📞" />{v.phone}</span>}
                              {v.leadDays ? <span><LeadIcon e="🕐" />{v.leadDays}d lead</span> : null}
                              {v.paymentTerms && <span><LeadIcon e="💳" />{v.paymentTerms}</span>}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })()}

          {/* Price history (read-only) */}
          <div data-price-history>
            <div className="flex items-baseline justify-between mb-2.5">
              <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.08em]">Price history</div>
              <div className="text-[10px] text-slate-500">{priceHist.length ? `${priceHist.length} purchase${priceHist.length !== 1 ? "s" : ""} · rate per ${item.unit}` : ""}</div>
            </div>
            <PriceHistoryPanel history={priceHist} unit={item.unit} />
          </div>

          {/* Stock adjustment panel */}
          {adjustMode && (
            <div className="p-4 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-action, #0B5D44) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 39%, transparent)" }}>
              <div className="text-[9px] font-black text-blue-600 uppercase tracking-[0.08em] mb-3">
                {adjustMode === "add" ? "Add Stock" : "Remove Stock"}
              </div>
              <div className="flex gap-2">
                <input type="number" min="0" step="any" value={adjustQty} autoFocus
                       onChange={e => setAdjustQty(e.target.value)}
                       onKeyDown={e => e.key === "Enter" && handleAdjust()}
                       placeholder="Enter quantity"
                       className="flex-1 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-500 outline-none modal-input"
                       style={{ fontVariantNumeric: "tabular-nums" }} />
                <button onClick={handleAdjust}
                        className="px-4 py-2 rounded-xl text-xs font-bold text-white transition-all duration-200"
                        style={{ background: "var(--fl-action, #0B5D44)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 65%, transparent)", boxShadow: "0 1px 2px rgb(var(--fl-shade, 16 35 28) / 0.14)", color: "var(--fl-on-action, #FFFFFF)" }}>
                  {adjustMode === "add" ? "Add stock" : "Remove stock"}
                </button>
                <button onClick={() => { setAdjustMode(null); setAdjustQty(""); }}
                        className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-50 border border-slate-200 transition-all">
                  Cancel
                </button>
              </div>
              {adjustOver && <div data-adjust-err className="text-[10px] text-red-600 mt-2">Only {item.stock} {item.unit} in stock — cannot remove {adjustParsed}.</div>}
            </div>
          )}


          {/* Super Admin stock correction → handleInventoryCorrection */}
          {onCorrectStock && corrOpen && (
            <div data-stock-correct className="p-4 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 9%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 46%, transparent)" }}>
              <div className="text-[9px] font-black text-amber-700 uppercase tracking-[0.08em] mb-3">Correct stock (Super Admin)</div>
              <div className="flex gap-2 flex-wrap">
                <label className="flex flex-col gap-1 text-[10px] font-medium text-slate-500 w-28">
                  New qty
                  <input type="number" min="0" step="any" value={corrQty} autoFocus
                         onChange={e => setCorrQty(e.target.value)}
                         className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 outline-none modal-input"
                         style={{ fontVariantNumeric: "tabular-nums" }} />
                </label>
                <label className="flex flex-col gap-1 text-[10px] font-medium text-slate-500 flex-1 min-w-[140px]">
                  Reason (required)
                  <input type="text" value={corrReason} maxLength={200}
                         onChange={e => setCorrReason(e.target.value)}
                         onKeyDown={e => e.key === "Enter" && handleCorrect()}
                         placeholder="e.g. Physical count"
                         className="bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-900 placeholder-slate-500 outline-none modal-input" />
                </label>
              </div>
              {corrPreview.label && <div data-stock-correct-preview className="text-[11px] font-bold text-slate-700 mt-2" style={{ fontVariantNumeric: "tabular-nums" }}>{corrPreview.label} {item.unit}</div>}
              {(corrErr || (corrQty !== "" && corrPreview.error)) && <div className="text-[10px] text-red-600 mt-1">{corrErr || corrPreview.error}</div>}
              <div className="flex gap-2 mt-3">
                <button onClick={handleCorrect} disabled={!corrPreview.valid || corrBusy}
                        className="px-4 py-2 rounded-xl text-xs font-bold text-white transition-all duration-200 disabled:opacity-50"
                        style={{ background: "var(--fl-amber, #FFB31A)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 65%, transparent)", color: "var(--fl-on-amber, #2B1C00)" }}>
                  {corrBusy ? "Saving…" : "Save correction"}
                </button>
                <button onClick={closeCorrection}
                        className="px-3 py-2 rounded-xl text-xs font-bold text-slate-600 hover:text-slate-900 bg-slate-50 border border-slate-200 transition-all">
                  Cancel
                </button>
              </div>
            </div>
          )}


          {/* Stock History */}
          <div>
            <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.08em] mb-2.5">Stock History</div>
            {historyCapped && (
              <div role="note" className="mb-2 rounded-lg px-3 py-2 text-[11px]"
                   style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 14%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 39%, transparent)", color: "var(--fl-warn, #8A5A00)" }}>
                Showing the latest {HISTORY_LIMIT} movements only. Older movements are kept and can be seen in History &amp; Reports.
              </div>
            )}
            <div className="rounded-xl overflow-hidden border border-slate-200">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-slate-200"
                      style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)" }}>
                    {["Date","Event","Change","Qty"].map(h => (
                      <th key={h} className="text-left text-[10px] font-medium text-slate-500 uppercase tracking-wider px-3 py-2">{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {histLoading && history.length === 0 && (
                    <tr><td colSpan={4} className="px-3 py-3 text-[11px] text-slate-500" aria-busy="true">Loading stock history…</td></tr>
                  )}
                  {!histLoading && history.length === 0 && (
                    <tr><td colSpan={4} className="px-3 py-3 text-[11px] text-slate-500">No stock movements recorded yet.</td></tr>
                  )}
                  {history.map((h, i) => (
                    <tr key={i} className="border-b border-slate-200 last:border-0 hover:bg-transparent transition-colors">
                      <td className="px-3 py-2 text-[10px] text-slate-500"
                          style={{ fontFamily: "'Inter',system-ui,sans-serif" }}>{h.date}</td>
                      <td className="px-3 py-2 text-[10px] text-slate-400">{h.event}</td>
                      <td className="px-3 py-2 text-[10px] font-mono font-bold">
                        {h.change === 0 ? <span className="text-slate-600">—</span>
                          : h.change > 0 ? <span className="text-green-700">+{h.change}</span>
                          : <span className="text-red-600">{h.change}</span>}
                      </td>
                      <td className="px-3 py-2 text-[10px] font-mono font-bold text-slate-500">{h.qty}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Consumption History */}
          {(() => {
            // Outward entries that involved this item
            const itemOutward = outwardLog
              .filter((e) => (e.items || []).some((i) => i.code === item.code))
              .sort((a, b) => compareDateDesc(a.date, b.date));

            if (itemOutward.length === 0) return null;

            const getQty = (entry) => {
              const li = (entry.items || []).find((i) => i.code === item.code);
              return li?.issueQty || 0;
            };

            const totalConsumed = itemOutward.reduce((s, e) => roundQty(s + getQty(e)), 0);
            const lastConsDate  = itemOutward[0]?.date ? displayItemDate(itemOutward[0].date) : null;

            // By BOM
            const byBOM = {};
            itemOutward.forEach((e) => {
              if (e.type === "bom" && e.ref) {
                byBOM[e.ref] = roundQty((byBOM[e.ref] || 0) + getQty(e));
              }
            });

            // By Machine serial number
            const byMachine = {};
            itemOutward.forEach((e) => {
              if (e.serialNo) {
                byMachine[e.serialNo] = roundQty((byMachine[e.serialNo] || 0) + getQty(e));
              }
            });

            // Monthly trend — last 6 months
            // Reads "06 Dec 2026" and Supabase ISO "2026-12-06" alike.
            const parseMonthYear = monthKeyOf;
            const now = new Date();
            const monthNames = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
            const months = Array.from({ length: 6 }, (_, i) => {
              const d     = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
              const abbr  = monthNames[d.getMonth()];
              const yr    = String(d.getFullYear());
              const key   = `${abbr}-${yr}`;
              const short = `${abbr} '${yr.slice(2)}`;
              const qty   = itemOutward.reduce((s, e) => parseMonthYear(e.date) === key ? roundQty(s + getQty(e)) : s, 0);
              return { short, qty };
            });
            const maxQty = Math.max(...months.map((m) => m.qty), 1);

            // Last 10 usages
            const last10 = itemOutward.slice(0, 10).map((e) => ({
              date:     displayItemDate(e.date),
              qty:      getQty(e),
              type:     e.type,
              bom:      e.ref,
              label:    e.label || e.ref || "Manual",
              serialNo: e.serialNo || null,
              dept:     e.dept || null,
            }));

            return (
              <div className="space-y-3 pt-1">
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.08em]">
                  Consumption History
                </div>

                {/* Summary tiles */}
                <div className="grid grid-cols-2 gap-2">
                  {[
                    ["Total Consumed",    `${totalConsumed} ${item.unit}`,    "var(--fl-warn, #8A5A00)"],
                    ["Last Used",         lastConsDate || "—",                "#8b5cf6"],
                    ["BOMs Using Item",   Object.keys(byBOM).length || "—",   "var(--fl-action-ink, #0B5D44)"],
                    ["Machines Used In",  Object.keys(byMachine).length || "—","var(--fl-ok, #0B5D44)"],
                  ].map(([lbl, val, col]) => (
                    <div key={lbl} className="px-3.5 py-3 rounded-xl"
                         style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                      <div className="text-[9px] font-black uppercase tracking-[0.06em] mb-1" style={{ color: "var(--fl-muted, #4C6057)" }}>{lbl}</div>
                      <div className="text-xs font-black tabular-nums" style={{ color: col }}>{val}</div>
                    </div>
                  ))}
                </div>

                {/* Monthly trend bar chart */}
                <div className="px-3.5 py-3 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                  <div className="text-[9px] font-black uppercase tracking-[0.06em] text-slate-600 mb-2.5">Monthly Consumption Trend</div>
                  <div className="flex items-end gap-1.5" style={{ height: 52 }}>
                    {months.map((m) => (
                      <div key={m.short} className="flex-1 flex flex-col items-center justify-end gap-1">
                        {m.qty > 0 && (
                          <div className="text-[8px] font-bold text-amber-700 tabular-nums">{m.qty}</div>
                        )}
                        <div className="w-full rounded-sm"
                             style={{
                               height: `${Math.max(3, Math.round((m.qty / maxQty) * 32))}px`,
                               background: m.qty > 0 ? "color-mix(in srgb, var(--fl-amber, #FFB31A) 30%, transparent)" : "color-mix(in srgb, var(--fl-ink, #10231C) 4%, transparent)",
                             }} />
                        <div className="text-[8px] text-slate-700 whitespace-nowrap">{m.short}</div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Consumption by BOM */}
                {Object.keys(byBOM).length > 0 && (
                  <div className="px-3.5 py-3 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                    <div className="text-[9px] font-black uppercase tracking-[0.06em] text-slate-600 mb-2">By BOM</div>
                    <div className="space-y-2">
                      {Object.entries(byBOM).map(([bom, qty]) => {
                        const def = bomDefs[bom];
                        const pct = Math.round((qty / totalConsumed) * 100);
                        return (
                          <div key={bom}>
                            <div className="flex items-center justify-between mb-1">
                              <div>
                                <span className="text-[11px] font-bold text-slate-900">{bom}</span>
                                {def?.label && <span className="text-[9px] text-slate-600 ml-1.5">{def.label}</span>}
                              </div>
                              <span className="text-[11px] font-mono font-bold text-amber-700">{qty} {item.unit}</span>
                            </div>
                            <div className="h-1 bg-slate-50 rounded-full overflow-hidden">
                              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 30%, transparent)" }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Consumption by Machine S/N */}
                {Object.keys(byMachine).length > 0 && (
                  <div className="px-3.5 py-3 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                    <div className="text-[9px] font-black uppercase tracking-[0.06em] text-slate-600 mb-2">By machine serial no.</div>
                    <div className="space-y-1.5">
                      {Object.entries(byMachine).map(([sn, qty]) => {
                        const machine = machineLog.find((m) => m.serialNo === sn);
                        return (
                          <div key={sn} className="flex items-center justify-between">
                            <div>
                              <span className="text-[10px] font-mono font-bold text-blue-400">S/N: {sn}</span>
                              {machine?.bomKey && (
                                <span className="text-[9px] text-slate-600 ml-1.5">{machine.bomKey}{machine.stage ? ` — ${machine.stage}` : ""}</span>
                              )}
                            </div>
                            <span className="text-[11px] font-mono font-bold text-blue-400">{qty} {item.unit}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Last 10 usages */}
                <div>
                  <div className="text-[9px] font-black uppercase tracking-[0.06em] text-slate-600 mb-1.5">
                    Last {last10.length} Usage{last10.length !== 1 ? "s" : ""}
                  </div>
                  <div className="rounded-xl overflow-hidden border border-slate-200">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-slate-200" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)" }}>
                          {["Date","BOM / Source","Serial No.","Qty Used"].map((h) => (
                            <th key={h} className="text-left text-[9px] font-medium text-slate-500 uppercase tracking-wider px-2.5 py-1.5">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {last10.map((u, i) => (
                          <tr key={i} className="border-b border-slate-200 last:border-0 hover:bg-transparent transition-colors">
                            <td className="px-2.5 py-1.5 text-[10px] text-slate-500 whitespace-nowrap">{u.date}</td>
                            <td className="px-2.5 py-1.5 text-[10px] max-w-[90px] truncate" title={u.label}>
                              {u.type === "bom"
                                ? <span className="text-blue-400 font-mono font-bold">{u.bom}</span>
                                : <span className="text-slate-500">{u.dept || "Manual"}</span>}
                            </td>
                            <td className="px-2.5 py-1.5 text-[10px] font-mono">
                              {u.serialNo ? <span className="text-blue-400">{u.serialNo}</span> : <span style={{ color: "var(--text-faint)" }}>—</span>}
                            </td>
                            <td className="px-2.5 py-1.5 text-[10px] font-mono font-bold text-amber-700">
                              -{u.qty} {item.unit}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Item Movement History */}
          {(() => {
            // Parse "22 May 2026" or ISO date strings to Date objects
            const parseDate = (str) => {
              if (!str) return null;
              let d = new Date(str);
              if (!isNaN(d.getTime())) return d;
              const p = str.trim().split(/\s+/);
              if (p.length >= 3) {
                const day = parseInt(p[0]), m = monthIndex(p[1]), yr = parseInt(p[2]);
                if (!isNaN(day) && m != null && !isNaN(yr)) return new Date(yr, m, day);
              }
              return null;
            };

            // Build unified movement timeline from item.history (has authoritative balance),
            // enriched with reference numbers from inward/outward logs.
            const movements = [...history].map((h) => {
              let ref     = "—";
              let txnType = h.event || "—";

              if (h.change > 0) {
                const match = inwardLog.find(
                  (e) => e.code === item.code && e.date === h.date && e.qty === h.change
                );
                if (match) {
                  ref     = match.fromPO || "INW";
                  txnType = "Purchase Receipt";
                } else {
                  txnType = h.event === "Restock" ? "Stock In" : h.event;
                }
              } else if (h.change < 0) {
                const absQty = Math.abs(h.change);
                const match  = outwardLog.find(
                  (e) => e.date === h.date &&
                    (e.items || []).some((li) => li.code === item.code && li.issueQty === absQty)
                );
                if (match) {
                  txnType = match.type === "bom" ? "BOM Issue" : "Manual Outward";
                  ref     = match.type === "bom"
                    ? (match.serialNo ? `${match.ref}/${match.serialNo}` : match.ref)
                    : (match.dept || "MANUAL");
                } else {
                  txnType = (h.event === "Usage" || h.event === "Manual Out") ? "Stock Out" : h.event;
                }
              } else {
                txnType = h.event === "Opening" ? "Opening Stock" : h.event;
              }

              return { date: h.date, type: txnType, ref, qtyIn: h.change > 0 ? h.change : 0, qtyOut: h.change < 0 ? Math.abs(h.change) : 0, balance: h.qty };
            });

            if (movements.length === 0) return null;

            // Date filter helpers
            const now        = new Date();
            const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
            const weekStart  = new Date(todayStart); weekStart.setDate(todayStart.getDate() - 6);
            const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

            const filtered = movements.filter((m) => {
              const d = parseDate(m.date);
              if (!d) return true;
              if (mvFilter === "today")  return d >= todayStart;
              if (mvFilter === "week")   return d >= weekStart;
              if (mvFilter === "month")  return d >= monthStart;
              // 2026-12-09 (H2): both ends are local days (From was UTC midnight = 05:30 IST).
              if (mvFilter === "custom" && !inCustomDayRange(d, mvDateFrom, mvDateTo)) return false;
              return true;
            });

            // Type badge config
            const txnCfg = (t) => {
              if (t === "Purchase Receipt") return { color: "var(--fl-ok, #0B5D44)",  bg: "color-mix(in srgb, var(--fl-ok, #0B5D44) 22%, transparent)",   brd: "color-mix(in srgb, var(--fl-ok, #0B5D44) 39%, transparent)",   icon: "📥" };
              if (t === "BOM Issue")        return { color: "var(--fl-action-ink, #0B5D44)",  bg: "color-mix(in srgb, var(--fl-action, #0B5D44) 22%, transparent)",  brd: "color-mix(in srgb, var(--fl-action, #0B5D44) 39%, transparent)",  icon: "🔧" };
              if (t === "Manual Outward")   return { color: "var(--fl-warn, #8A5A00)",  bg: "color-mix(in srgb, var(--fl-amber, #FFB31A) 22%, transparent)",  brd: "color-mix(in srgb, var(--fl-amber, #FFB31A) 39%, transparent)",  icon: "📤" };
              if (t === "Stock In")         return { color: "var(--fl-ok, #0B5D44)",  bg: "rgba(74,222,128,0.10)",  brd: "rgba(74,222,128,0.25)", icon: "⬆️" };
              if (t === "Stock Out")        return { color: "var(--fl-stuck, #B93420)",  bg: "color-mix(in srgb, var(--fl-stuck, #B93420) 18%, transparent)",   brd: "color-mix(in srgb, var(--fl-stuck, #B93420) 33%, transparent)",  icon: "⬇️" };
              if (t === "Opening Stock")    return { color: "var(--fl-muted, #4C6057)",  bg: "color-mix(in srgb, var(--fl-muted, #4C6057) 18%, transparent)", brd: "color-mix(in srgb, var(--fl-muted, #4C6057) 30%, transparent)", icon: "🏁" };
              if (t === "Auto-fulfill pending") return { color: "#0e7490", bg: "rgba(6,182,212,0.10)", brd: "rgba(6,182,212,0.25)", icon: "⚡" };
              return                               { color: "#6d28d9",  bg: "rgba(139,92,246,0.10)",  brd: "rgba(139,92,246,0.25)", icon: "✦" };
            };

            const filterBtns = [
              ["all",    "All"],
              ["today",  "Today"],
              ["week",   "This Week"],
              ["month",  "This Month"],
              ["custom", "Custom"],
            ];

            return (
              <div className="space-y-3 pt-1">
                <div className="text-[10px] font-medium text-slate-500 uppercase tracking-[0.08em]">
                  Movement History
                </div>

                {/* Filter bar */}
                <div className="flex flex-wrap gap-1.5">
                  {filterBtns.map(([key, label]) => (
                    <button key={key} onClick={() => setMvFilter(key)}
                            className="text-[10px] font-bold px-2.5 py-1 rounded-lg border transition-all"
                            style={{
                              color:       mvFilter === key ? "var(--fl-action-ink, #0B5D44)" : "var(--fl-muted, #4C6057)",
                              background:  mvFilter === key ? "color-mix(in srgb, var(--fl-action, #0B5D44) 22%, transparent)" : "transparent",
                              borderColor: mvFilter === key ? "color-mix(in srgb, var(--fl-action, #0B5D44) 46%, transparent)" : "var(--fl-line, #C3CFC7)",
                            }}>
                      {label}
                    </button>
                  ))}
                </div>

                {/* Custom date range inputs */}
                {mvFilter === "custom" && (
                  <div className="flex gap-2">
                    <div className="flex-1">
                      <div className="text-[9px] text-slate-600 mb-1">From</div>
                      <input type="date" value={mvDateFrom} onChange={(e) => setMvDateFrom(e.target.value)}
                             className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[10px] text-slate-500 outline-none"
                             style={{ colorScheme: "dark" }} />
                    </div>
                    <div className="flex-1">
                      <div className="text-[9px] text-slate-600 mb-1">To</div>
                      <input type="date" value={mvDateTo} onChange={(e) => setMvDateTo(e.target.value)}
                             className="w-full bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 text-[10px] text-slate-500 outline-none"
                             style={{ colorScheme: "dark" }} />
                    </div>
                  </div>
                )}

                {/* Summary counts for current filter */}
                <div className="flex gap-3 text-[10px]">
                  <span className="text-slate-600">{filtered.length} transaction{filtered.length !== 1 ? "s" : ""}</span>
                  {(() => {
                    const totalIn  = filtered.reduce((s, m) => roundQty(s + m.qtyIn),  0);
                    const totalOut = filtered.reduce((s, m) => roundQty(s + m.qtyOut), 0);
                    return (
                      <>
                        {totalIn  > 0 && <span className="text-green-700 font-mono font-bold">+{totalIn} {item.unit}</span>}
                        {totalOut > 0 && <span className="text-red-600   font-mono font-bold">-{totalOut} {item.unit}</span>}
                      </>
                    );
                  })()}
                </div>

                {/* Movement table */}
                {filtered.length === 0 ? (
                  <div className="text-[11px] text-slate-600 py-3 text-center">No movements in this period.</div>
                ) : (
                  <div className="rounded-xl overflow-hidden border border-slate-200">
                    <table className="w-full">
                      <thead>
                        <tr className="border-b border-slate-200" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)" }}>
                          {["Date", "Type", "Reference", "In", "Out", "Balance"].map((h) => (
                            <th key={h} className="text-left text-[9px] font-medium text-slate-500 uppercase tracking-wider px-2.5 py-2">{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((m, i) => {
                          const cfg = txnCfg(m.type);
                          return (
                            <tr key={i} className="border-b border-slate-200 last:border-0 hover:bg-transparent transition-colors">
                              <td className="px-2.5 py-2 text-[10px] text-slate-500 whitespace-nowrap">{m.date}</td>
                              <td className="px-2.5 py-2">
                                <span className="text-[9px] font-black px-1.5 py-0.5 rounded-md whitespace-nowrap"
                                      style={{ color: cfg.color, background: cfg.bg, border: `1px solid ${cfg.brd}` }}>
                                  {cfg.icon} {m.type}
                                </span>
                              </td>
                              <td className="px-2.5 py-2 text-[10px] font-mono text-slate-400 max-w-[80px] truncate" title={m.ref}>{m.ref}</td>
                              <td className="px-2.5 py-2 text-[10px] font-mono font-bold">
                                {m.qtyIn > 0 ? <span className="text-green-700">+{m.qtyIn}</span> : <span className="text-slate-500">—</span>}
                              </td>
                              <td className="px-2.5 py-2 text-[10px] font-mono font-bold">
                                {m.qtyOut > 0 ? <span className="text-red-600">-{m.qtyOut}</span> : <span className="text-slate-500">—</span>}
                              </td>
                              <td className="px-2.5 py-2 text-[10px] font-mono font-bold text-slate-500 tabular-nums">{m.balance} {item.unit}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 flex items-center gap-2 flex-wrap flex-shrink-0"
             style={{ background: "var(--fl-bg, #E9EEEA)" }}>
          {onEdit   && <Btn variant="ghost" size="sm" onClick={onEdit}><LeadIcon e="✏️" />Edit</Btn>}
          {onDelete && <Btn variant="orange" size="sm" onClick={() => { setAdjustMode(null); onDelete(); }}><LeadIcon e="🗄" />Archive</Btn>}
          <div className="flex-1" />
          {/* 2b71bbc — removed stray setConfirmDelete(false); ItemDetailModal doesn't
              own that state, so Add/Remove Stock used to throw a ReferenceError. */}
          {onUpdateStock && <Btn variant="green"  size="sm" onClick={() => setAdjustMode("add")}>+ Add Stock</Btn>}
          {onUpdateStock && <Btn variant="orange" size="sm" onClick={() => setAdjustMode("remove")}>− Remove Stock</Btn>}
          {onCorrectStock && <Btn variant="ghost" size="sm" onClick={() => { setAdjustMode(null); setCorrOpen(true); }}>Correct stock</Btn>}
        </div>
      </div>
    </div>
  );
}

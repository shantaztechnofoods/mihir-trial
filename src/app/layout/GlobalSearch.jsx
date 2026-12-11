// src/app/layout/GlobalSearch.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useRef, useMemo } from "react";
import { Glyph } from "../../shared/components/LeadIcon.jsx";
import { EmptyState } from "../../shared/ui/primitives.jsx";
import { useDialogFocus } from "../../shared/ui/useDialogFocus.js";
import { getCurrSymbol } from "../../shared/format.js";
import { searchTypeAllowed } from "./notifAccess.js";

// Voice search (2026-11-06): the mic code is loaded on the first tap only.
let voiceModP = null;
// Part serial search (2026-12-10): admins only; its code (and the report reader it
// uses) loads with the Reports chunk on first open, never in the main bundle.
let partModP = null;
const loadPartSerials = () => (partModP = partModP || import("./partSerialIndex.js").catch((e) => { partModP = null; throw e; }));
const loadSearchVoice = () => (voiceModP = voiceModP || import("./searchVoice.js").catch((e) => { voiceModP = null; throw e; }));

const MicIcon = () => (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0" /><path d="M12 18v3" />
  </svg>
);

// ─── GLOBAL SEARCH ────────────────────────────────────────────────────────────

export function GlobalSearch({ items, pos, vendorList, machineLog, onClose, onNavigate, canOpen = null, currency = "INR",
  // 2026-12-10 (owner 17:46 IST) — "Part serial" results: admin only (the App passes
  // canDo("machines","configDept"), Super Admin / Admin). Read from records already loaded.
  canSeePartSerials = false, outwardLog = [], auditLog = [], pendingItems = [], allUsers = [], onOpenMachineReport = null }) {
  const [q,         setQ]         = useState("");
  // 2026-12-06 — keyboard focus stays in the search pop-up and returns on close.
  const dlgRef = useRef(null);
  useDialogFocus(dlgRef);
  // 2026-12-06 — a role only sees result types for pages it may open.
  const allow = (type) => searchTypeAllowed(type, canOpen);
  const curr = getCurrSymbol(currency);
  const [activeIdx, setActiveIdx] = useState(-1);
  const inputRef = useRef(null);
  const listRef  = useRef(null);

  useEffect(() => { setTimeout(() => inputRef.current?.focus(), 30); }, []);
  useEffect(() => {
    const handler = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [onClose]);
  useEffect(() => { setActiveIdx(-1); }, [q]);

  // ── Voice search ──
  const [voice, setVoice] = useState({ phase: "idle", error: "" });
  const voiceRef = useRef(null);   // controller from searchVoice.js
  const voiceOwns = useRef(false); // true while the box shows spoken words (typing takes it back)
  const voiceText = useRef("");    // last spoken words put in the box (normalised)
  const voiceMod = useRef(null);   // the lazily loaded searchVoice.js module
  useEffect(() => () => { voiceRef.current && voiceRef.current.cancel(); }, []);
  const onVoiceText = (raw, final, replaces) => {
    if (!voiceOwns.current) return;
    const norm = voiceMod.current.normalizeVoiceQuery;
    const t = norm(raw);
    if (!t) return;
    if (replaces !== undefined && norm(replaces) !== voiceText.current) return;
    voiceText.current = t; setQ(t);
    if (final) inputRef.current?.focus();
  };
  const toggleVoice = async () => {
    const c = voiceRef.current;
    if (c && c.phase === "listening") { c.stop(); return; }
    if (voice.phase !== "idle") return;
    setVoice({ phase: "starting", error: "" });
    let mod;
    try { mod = await loadSearchVoice(); } catch { setVoice({ phase: "idle", error: "Could not start the mic. Check the connection and try again." }); return; }
    voiceMod.current = mod;
    if (!voiceRef.current) voiceRef.current = mod.createSearchVoice({ onState: setVoice, onText: onVoiceText });
    voiceOwns.current = true; voiceText.current = "";
    voiceRef.current.start();
  };
  const onType = (e) => { voiceOwns.current = false; if (voiceRef.current && voiceRef.current.phase === "listening") voiceRef.current.stop(); setQ(e.target.value); };
  const listening = voice.phase === "listening";

  const allItems = Object.entries(items).flatMap(([cat, list]) => list.map((i) => ({ ...i, category: cat })));
  const lq = q.trim().toLowerCase();

  const SC    = { critical: "#ef4444", warning: "#f59e0b", safe: "#22c55e" };
  const SLbl  = { critical: "Critical", warning: "Low Stock", safe: "In Stock" };
  const SBg   = { critical: "#ef444420", warning: "#f59e0b20", safe: "#22c55e20" };
  const LIMIT = 5;

  const matchedItems = lq.length < 2 || !allow("item") ? [] : allItems.filter((i) =>
    (i.name || "").toLowerCase().includes(lq) ||
    (i.code || "").toLowerCase().includes(lq) ||
    (i.category || "").toLowerCase().includes(lq) ||
    (i.location || "").toLowerCase().includes(lq) ||
    (i.status || "").toLowerCase().includes(lq)
  );
  const matchedPOs = lq.length < 2 || !allow("po") ? [] : pos.filter((p) =>
    String(p.id || "").toLowerCase().includes(lq) ||
    (p.vendor || "").toLowerCase().includes(lq) ||
    (p.status || "").toLowerCase().includes(lq) ||
    (p.lineItems || []).some((l) => (l.name || "").toLowerCase().includes(lq) || (l.code || "").toLowerCase().includes(lq))
  );
  const matchedVendors = lq.length < 2 || !allow("vendor") ? [] : vendorList.filter((v) =>
    (v.name || "").toLowerCase().includes(lq) ||
    (v.category || "").toLowerCase().includes(lq) ||
    (v.phone || "").includes(lq) ||
    (v.contactPerson || "").toLowerCase().includes(lq) ||
    (v.email || "").toLowerCase().includes(lq)
  );
  // Part serial index: built once per open of the search, only for admins.
  const [partMod, setPartMod] = useState(null);
  useEffect(() => {
    if (!canSeePartSerials) return undefined;
    let live = true;
    loadPartSerials().then((m) => { if (live) setPartMod(m); }).catch(() => {});
    return () => { live = false; };
  }, [canSeePartSerials]);
  const partIndex = useMemo(() => (canSeePartSerials && partMod ? partMod.buildPartSerialIndex({ machineLog, outwardLog, auditLog, items, pendingItems, allUsers }) : []),
    [canSeePartSerials, partMod, machineLog, outwardLog, auditLog, items, pendingItems, allUsers]);
  const matchedParts = !canSeePartSerials || !partMod || lq.length < 2 ? [] : partMod.searchPartSerials(partIndex, q);
  const PART_LIMIT = 8;
  // The App checks the page (Reports, or Machine Tracker when Reports is closed to the role).
  const openPart = (e) => { if (onOpenMachineReport) onOpenMachineReport(e.machineId); };
  const fmtDay = (v) => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : (v ? String(v) : ""); };

  const matchedMachines = lq.length < 2 || !allow("machine") ? [] : machineLog.filter((m) =>
    (m.bomKey || "").toLowerCase().includes(lq) ||
    (m.bomLabel || "").toLowerCase().includes(lq) ||
    (m.serialNo || "").toLowerCase().includes(lq) ||
    (m.stage || "").toLowerCase().includes(lq) ||
    (m.status || "").toLowerCase().includes(lq)
  );

  const CATS = [
    {
      type: "item", label: "Items & Inventory", color: "#15803d",
      total: matchedItems.length,
      rows: matchedItems.slice(0, LIMIT).map((i) => ({
        nav: "inventory", icon: "📦", color: SC[i.status] || "#64748b",
        label: i.name,
        badge: { text: SLbl[i.status] || i.status, bg: SBg[i.status] || "#64748b20", color: SC[i.status] || "#64748b" },
        sub: [i.code, i.category, `${i.stock} ${i.unit}`, i.location].filter(Boolean).join("  ·  "),
      })),
    },
    {
      type: "po", label: "Purchase Orders", color: "#2E50D6",
      total: matchedPOs.length,
      rows: matchedPOs.slice(0, LIMIT).map((p) => {
        const stClr = { pending:"#f59e0b", approved:"#2E50D6", ordered:"#8b5cf6", received:"#22c55e", partial:"#b45309", rejected:"#ef4444" }[p.status] || "#64748b";
        return {
          nav: "pipeline", icon: "🛒", color: "#2E50D6",
          label: p.id,
          badge: { text: p.status, bg: stClr + "20", color: stClr },
          sub: `${p.vendor}  ·  ${curr}${(Number(p.amount) || 0).toLocaleString("en-IN")}  ·  ${p.date || ""}`,
        };
      }),
    },
    {
      type: "vendor", label: "Vendors", color: "#2640B0",
      total: matchedVendors.length,
      rows: matchedVendors.slice(0, LIMIT).map((v) => ({
        nav: "vendors", icon: "🏭", color: "#2640B0",
        label: v.name,
        badge: v.category ? { text: v.category, bg: "#2640B020", color: "#2640B0" } : null,
        sub: [v.contactPerson, v.phone, v.email].filter(Boolean).join("  ·  ") || "No contact info",
      })),
    },
    {
      type: "machine", label: "Machines & Serial Numbers", color: "#6d28d9",
      total: matchedMachines.length,
      rows: matchedMachines.slice(0, LIMIT).map((m) => {
        const stClr = { "In Progress":"#f59e0b", "Completed":"#22c55e", "Pending":"#64748b", "On Hold":"#ef4444" }[m.status] || "#64748b";
        return {
          nav: "machines", icon: "🔧", color: "#6d28d9",
          label: m.serialNo ? `${m.bomKey} — S/N: ${m.serialNo}` : m.bomKey,
          badge: { text: m.status, bg: stClr + "20", color: stClr },
          sub: `${m.bomLabel || m.bomKey}  ·  Stage: ${m.stage}`,
        };
      }),
    },
    {
      type: "part", label: "Part serial", color: "#0f766e", limit: PART_LIMIT,
      total: matchedParts.length,
      rows: matchedParts.slice(0, PART_LIMIT).map((e) => ({
        nav: "reports", icon: "⚙️", color: "#0f766e", go: () => openPart(e),
        part: e,
        label: e.serial,
        badge: { text: e.machineSerial ? `S/N ${e.machineSerial}` : e.bomKey, bg: "#0f766e18", color: "#0f766e" },
        // item first, then how and when it was fitted, then the machine model (S/N is the badge)
        sub: [`${e.itemName}${e.itemCode ? ` (${e.itemCode})` : ""}`, e.sourceLabel, fmtDay(e.date), [e.bomKey, e.bomLabel].filter(Boolean).join(" — ")].filter(Boolean).join("  ·  "),
      })),
    },
  ].filter((c) => c.total > 0);

  const flatRows    = CATS.flatMap((c) => c.rows);
  const totalResults = matchedItems.length + matchedPOs.length + matchedVendors.length + matchedMachines.length + matchedParts.length;
  const pickRow = (r) => { if (r.go) r.go(); else onNavigate(r.nav); onClose(); };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActiveIdx((p) => Math.min(p + 1, flatRows.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActiveIdx((p) => Math.max(p - 1, 0)); }
    else if (e.key === "Enter" && activeIdx >= 0 && flatRows[activeIdx]) { pickRow(flatRows[activeIdx]); }
  };

  useEffect(() => {
    if (activeIdx < 0 || !listRef.current) return;
    listRef.current.querySelector(`[data-idx="${activeIdx}"]`)?.scrollIntoView({ block: "nearest" });
  }, [activeIdx]);

  let flatIdx = 0;

  return (
    <div className="fixed inset-0 z-[100] flex items-start justify-center pt-[8vh]"
         style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(6px)" }}
         onClick={onClose}>
      <div ref={dlgRef} role="dialog" aria-modal="true" aria-label="Search" className="wu-search-in w-full max-w-xl mx-4 overflow-hidden"
           style={{ background: "var(--surface-elevated)", border: "1px solid var(--border-rim)", borderRadius: 16, boxShadow: "0 32px 80px rgba(17,24,39,0.22)" }}
           onClick={(e) => e.stopPropagation()}>

        {/* Input */}
        <div className="flex items-center gap-3 px-4 py-3.5" style={{ borderBottom: "1px solid var(--border-subtle)" }}>
          <span className="text-slate-500 text-base flex-shrink-0"><Glyph e="🔍" size={16} /></span>
          <input ref={inputRef} value={q} onChange={onType} onKeyDown={handleKeyDown}
            data-global-search-input
            aria-label="Search"
            placeholder={listening ? "Listening… say a code or name" : "Search items, POs, vendors, machines, serial numbers…"}
            className="flex-1 min-w-0 bg-transparent text-sm placeholder-slate-400 outline-none" />
          {q ? <button onClick={() => { voiceOwns.current = false; setQ(""); }} aria-label="Clear search" className="text-slate-600 hover:text-slate-400 text-xs transition-colors">✕</button> : null}
          <button type="button" data-voice-search onClick={toggleVoice} onPointerEnter={() => { loadSearchVoice().catch(() => {}); }}
                  aria-pressed={listening} aria-label={listening ? "Stop listening" : "Search by voice"} title={listening ? "Stop listening" : "Search by voice"}
                  disabled={voice.phase === "starting" || voice.phase === "writing"}
                  className={`gs-mic${listening ? " gs-mic-on" : ""}`}>
            {voice.phase === "starting" || voice.phase === "writing" ? <span className="vn-spin" aria-hidden="true" /> : <MicIcon />}
          </button>
          <kbd className="gs-esc text-[10px] text-slate-600 flex-shrink-0" style={{ background: "rgba(17,24,39,0.04)", border: "1px solid rgba(17,24,39,0.10)", borderRadius: 5, padding: "2px 6px" }}>ESC</kbd>
        </div>

        {(voice.phase !== "idle" && voice.phase !== "starting") || voice.error ? (
          <div data-voice-search-status role="status" aria-live="polite"
               className={`gs-voice-status${voice.error ? " gs-voice-err" : ""}`}>
            {voice.error ? <span data-voice-search-error>{voice.error}</span>
              : listening ? <><span className="gs-voice-dot" aria-hidden="true" /><span className="font-semibold">Listening…</span><span className="gs-voice-hint">Tap the mic to stop</span></>
              : <span>Writing…</span>}
          </div>
        ) : null}

        {/* Results */}
        <div ref={listRef} className="overflow-y-auto" style={{ maxHeight: "58vh" }}>
          {lq.length < 2 ? (
            <div className="px-5 py-10 text-center">
              <div className="text-slate-600 text-xs mb-4">Search across the entire ERP system</div>
              <div className="flex flex-wrap justify-center gap-2">
                {["Items","Purchase Orders","Vendors","Machines","Serial Numbers", ...(canSeePartSerials ? ["Part serials"] : [])].map((t) => (
                  <span key={t} className="text-[10px] px-2.5 py-1 rounded-full text-slate-500" style={{ border: "1px solid rgba(17,24,39,0.08)" }}>{t}</span>
                ))}
              </div>
            </div>
          ) : CATS.length === 0 ? (
            <EmptyState icon="🔍" title={`No results for "${q}"`} desc="Try a different keyword, item code, PO number, or vendor name." />
          ) : (
            <div className="p-2">
              {CATS.map((cat) => {
                const showAll = cat.total > (cat.limit || LIMIT);
                return (
                  <div key={cat.type} className="mb-3" {...(cat.type === "part" ? { "data-part-serial-results": "" } : {})}>
                    {/* Group header */}
                    <div className="flex items-center justify-between px-3 py-1.5">
                      <span className="text-[10px] font-semibold text-slate-600 uppercase tracking-[0.1em]">{cat.label}</span>
                      <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full"
                            style={{ background: cat.color + "18", color: cat.color }}>{cat.total}</span>
                    </div>
                    {cat.rows.map((r) => {
                      const myIdx   = flatIdx++;
                      const isActive = myIdx === activeIdx;
                      return (
                        <button key={myIdx} data-idx={myIdx}
                          {...(r.part ? { "data-part-serial-row": r.part.serial, "data-part-machine": String(r.part.machineId), "aria-label": `Part serial ${r.part.serial}, ${r.part.itemName}, machine ${r.part.machineSerial || r.part.bomKey}. Open machine report` } : {})}
                          onClick={() => pickRow(r)}
                          onMouseEnter={() => setActiveIdx(myIdx)}
                          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-all text-left"
                          style={{ background: isActive ? "rgba(17,24,39,0.08)" : "" }}>
                          <div className="w-8 h-8 rounded-lg flex items-center justify-center text-sm flex-shrink-0"
                               style={{ background: r.color + "18", border: `1px solid ${r.color}28` }}>{r.icon}</div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-xs font-semibold text-slate-900 truncate">{r.label}</span>
                              {r.badge && (
                                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full flex-shrink-0 capitalize"
                                      style={{ background: r.badge.bg, color: r.badge.color, border: `1px solid ${r.badge.color}30` }}>
                                  {r.badge.text}
                                </span>
                              )}
                            </div>
                            {r.part
                              ? <div data-part-serial-sub className="text-[10px] text-slate-500 mt-0.5" style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", overflowWrap: "anywhere" }}>{r.sub}</div>
                              : <div className="text-[10px] text-slate-500 truncate mt-0.5">{r.sub}</div>}
                          </div>
                          <span className="text-[10px] flex-shrink-0 transition-colors" style={{ color: isActive ? "#6b7280" : "transparent" }}>↵</span>
                        </button>
                      );
                    })}
                    {showAll && cat.type === "part" && (
                      <div data-part-serial-more className="px-3 py-1.5 text-[10px]" style={{ color: cat.color }}>
                        Showing {cat.rows.length} of {cat.total}. Type more of the serial to narrow down.
                      </div>
                    )}
                    {showAll && cat.type !== "part" && (
                      <button onClick={() => { onNavigate(cat.rows[0]?.nav); onClose(); }}
                        className="w-full text-left px-3 py-1.5 text-[10px] transition-opacity"
                        style={{ color: cat.color }}
                        onMouseEnter={(e) => e.currentTarget.style.opacity = "0.65"}
                        onMouseLeave={(e) => e.currentTarget.style.opacity = "1"}>
                        Show all {cat.total} {cat.label.toLowerCase()} →
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-4 py-2.5" style={{ borderTop: "1px solid rgba(17,24,39,0.04)" }}>
          <div className="flex items-center gap-3 text-[10px] text-slate-700">
            <span>↑↓ Navigate</span><span>↵ Select</span><span>ESC Close</span>
          </div>
          {lq.length >= 2 && (
            <span className="text-[10px] text-slate-700">{totalResults} result{totalResults !== 1 ? "s" : ""}</span>
          )}
        </div>
      </div>
    </div>
  );
}

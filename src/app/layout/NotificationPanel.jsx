// src/app/layout/NotificationPanel.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useRef } from "react";
import { EmptyState } from "../../shared/ui/primitives.jsx";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { useDialogFocus } from "../../shared/ui/useDialogFocus.js";
import { notifPage } from "./notifAccess.js";
import { bellDesc } from "./bellReadyDate.js";   // 2026-12-24 (leftover C): "Ready 20 Dec 2026" in the bell

export function NotificationPanel({ notifications, dismissed, onClose, onNavigate, onDismiss, onDismissAll }) {
  // 2026-12-06 — focus moves into the panel, Tab stays inside, focus returns on close.
  const dlgRef = useRef(null);
  useDialogFocus(dlgRef);
  const TYPE_CFG = {
    machine_waiting: { label: "Machine waiting for you", icon: "📥", color: "#c2410c", nav: "machines" },
    dept_called:     { label: "Department called",  icon: "📣", color: "#dc2626", nav: "machines" },
    part_arrived:    { label: "Part arrived",       icon: "📦", color: "#0e7490", nav: "machines" },
    parts_arrived_issue: { label: "Parts arrived — Issue now", icon: "📦", color: "#15803d", nav: "pending" },
    critical:      { label: "Critical Stock",     icon: "🔴", color: "#b91c1c", nav: "inventory" },
    warning:       { label: "Low Stock Alert",    icon: "🟠", color: "#b45309", nav: "inventory" },
    approval:      { label: "Approval Pending",   icon: "📋", color: "#2E50D6", nav: "pipeline" },
    followup:      { label: "Follow-Up Due",      icon: "📞", color: "#6d28d9", nav: "pipeline" },
    pending_alert: { label: "Pending Materials",  icon: "⏳", color: "#b45309", nav: "pending" },
    machine_ready: { label: "Machine Ready",      icon: "🏆", color: "#15803d", nav: "machines" },
    workday:       { label: "Off day coming",     icon: "📅", color: "#4338ca", nav: "machines" },
    workday_past:  { label: "Working day?",       icon: "📅", color: "#4338ca", nav: "machines" },
    backup_stale:  { label: "Backup missing",     icon: "🛑", color: "#b91c1c", nav: "settings" },
  };
  const active = notifications.filter((n) => !dismissed.has(n.id));
  const byType = {};
  active.forEach((n) => { (byType[n.type] = byType[n.type] || []).push(n); });

  return (
    <div className="fixed inset-0 z-[90]" onClick={onClose}>
      <div ref={dlgRef} role="dialog" aria-modal="true" aria-label="Notifications" className="wu-notif-in absolute right-4 top-16 w-[360px] max-w-[calc(100vw-2rem)] overflow-hidden"
           style={{ background: "#ffffff", border: "1px solid rgba(17,24,39,0.10)", borderRadius: 14, boxShadow: "0 24px 64px rgba(17,24,39,0.18)" }}
           onClick={(e) => e.stopPropagation()}>

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3.5" style={{ borderBottom: "1px solid rgba(17,24,39,0.08)" }}>
          <div>
            <div className="text-sm font-bold flex items-center gap-2" style={{ color: "#111827" }}>
              Notifications
              {active.length > 0 && <span className="text-[10px] font-black px-1.5 py-0.5 rounded-full" style={{ background: "#ef4444", color: "#fff", minWidth: 18, textAlign: "center" }}>{active.length}</span>}
            </div>
            <div className="text-[10px] text-slate-500 mt-0.5">Live alerts from ERP data</div>
          </div>
          {active.length > 0 && (
            <button onClick={onDismissAll} className="text-[10px] text-slate-500 hover:text-slate-700 transition-colors px-2 py-1 rounded hover:bg-slate-100">Clear all</button>
          )}
        </div>

        {/* Notifications list */}
        <div className="overflow-y-auto" style={{ maxHeight: "70vh" }}>
          {active.length === 0 ? (
            <EmptyState icon="✅" title="All clear" desc="No active alerts at this time." />
          ) : (
            <div className="p-2">
              {Object.entries(byType).map(([type, items]) => {
                const cfg = { ...(TYPE_CFG[type] || { label: type, icon: "•", color: "#64748b" }), nav: notifPage(type) };
                return (
                  <div key={type} className="mb-1">
                    <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider" style={{ color: cfg.color }}>
                      <LeadIcon e={cfg.icon} />{cfg.label} ({items.length})
                    </div>
                    {items.slice(0, 4).map((n) => (
                      <div key={n.id} className="flex items-start gap-2 px-3 py-2.5 rounded-lg group transition-all"
                           onMouseEnter={(e) => e.currentTarget.style.background = "rgba(17,24,39,0.04)"}
                           onMouseLeave={(e) => e.currentTarget.style.background = ""}>
                        <button className="flex-1 text-left" onClick={() => { if (typeof n.onOpen === "function") { onClose(); n.onOpen(); return; } onNavigate(cfg.nav); onClose(); }}>
                          <div className="text-[11px] font-semibold leading-snug" style={{ color: "#111827" }}>{n.title}</div>
                          <div className="text-[10px] text-slate-500 mt-0.5 leading-snug">{bellDesc(n)}</div>
                        </button>
                        {/* Shown on hover with a mouse; always shown on touch screens, which have no hover. */}
                        <button onClick={() => onDismiss(n.id)} aria-label={`Dismiss: ${n.title}`} title="Dismiss"
                          className="text-[10px] text-slate-400 hover:text-slate-700 transition-colors flex-shrink-0 mt-0.5 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100">✕</button>
                      </div>
                    ))}
                    {items.length > 4 && <div className="px-3 pb-1 text-[10px] text-slate-500">+{items.length - 4} more</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

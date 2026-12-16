// src/modules/dashboard/DashboardPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useRef, useMemo } from "react";
import { Hourglass, Boxes, AlertOctagon, AlertTriangle, Wallet, Cog, CircleCheckBig, ClipboardList, PhoneCall, Clock, AlertCircle } from "lucide-react";
import { Glyph } from "../../shared/components/LeadIcon.jsx";
import { readDeptWorkflowSettings, machineDeptTimer, formatDuration } from "../../utils/handoverLogic.js";
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";
import { productionOverview, blockingMaterialRows, dashboardPOCounts, machineCounts } from "./dashboardStats.js";
import { fetchRecentMovements, MOVEMENT_META } from "../../stores/stockMovementsStore.js";
import { getCurrSymbol, withoutPriceNote } from "../../shared/format.js";
import { SETTINGS_DEFAULTS } from "../../shared/settingsDefaults.js";
import { Btn } from "../../shared/ui/primitives.jsx";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import Count from "../../shared/ui/Count.jsx";
import { useSwap } from "../../shared/ui/useSwap.js";
import { ProductionLinePanel } from "./ProductionLinePanel.jsx";
import { DataHealthPanel } from "../../shared/components/DataHealthPanel.jsx";
import { OwnerBrief } from "./OwnerBrief.jsx";
import { safeList } from "../../utils/safeList.js";
import { FestiveLayer } from "../../shared/festive/FestiveLayer.jsx";
import { festiveMode } from "../../shared/festive/festivals.js";
import "./dashboard.css";

// ─── REEL-INSPIRED ANIMATIONS: count-up + sparkline ──────────────────────────
// Animate an integer from 0 → target with an ease-out curve. Non-numeric values
// (already-formatted strings like "₹75.7K") are returned as-is, unanimated.
export function useCountUp(target, duration = 900) {
  const isNum = typeof target === "number" && isFinite(target);
  const [val, setVal] = useState(isNum ? 0 : target);
  const ref = useRef(null);
  useEffect(() => {
    if (!isNum) { setVal(target); return; }
    if (target === 0) { setVal(0); return; }
    // Respect reduced-motion: jump straight to the value.
    if (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setVal(target); return;
    }
    let raf; const start = performance.now();
    const tick = (now) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3); // easeOutCubic
      setVal(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    ref.current = raf;
    return () => cancelAnimationFrame(raf);
  }, [target, duration, isNum]);
  return val;
}

// motion-a (2026-11-06): the number no longer counts up from 0 on every page
// open (that re-rendered React every frame for 900 ms). It shows at once and
// rolls (shared <Count/>, CSS transform/opacity) only when the value changes.
// motion3 (2026-11-27): intro="dash" counts the tiles up once per page load.
export function CountUpValue({ value, className, style, intro = null }) {
  return <Count value={value} className={className} style={style} intro={intro} />;
}

// fix/dashboard-empty-more-links (2026-12-16): the dashboard empty card, same markup as before,
// declared once at module level so React keeps the same element across re-renders.
function DashEmptyState({ icon, title, sub, action, actionLabel }) {
  return (
    <div className="empty-state py-10">
      <div className="empty-state-icon text-4xl"><Glyph e={icon} size={30} /></div>
      <div className="empty-state-title">{title}</div>
      <div className="empty-state-desc">{sub}</div>
      {action && actionLabel && (
        <button onClick={action} className="mt-3 btn-secondary px-4 py-2 rounded-lg text-[12px]">{actionLabel}</button>
      )}
    </div>
  );
}

// motion3 (2026-11-27): "On track" ↔ "Action" cross-fades when it changes.
function TileStatus({ bad }) {
  const swap = useSwap(bad);
  return <span key={String(bad)} className={`dash-tile-status${bad ? " is-bad" : ""} ${swap}`.trim()}>{bad ? "Action" : "On track"}</span>;
}

// Deterministic smooth sparkline derived from a seed, so it's stable per-card.
// (The decorative seeded Sparkline that used to sit here was removed on
// 2026-10-31: the dashboard shows only real data.)

// ─── DASHBOARD PAGE ───────────────────────────────────────────────────────────

// Hardening (2026-12-07): a list prop as an array without empty rows. The same
// array comes back when it is already clean. Moved to utils/safeList.js
// (2026-12-09) so the stores can share it; re-exported here unchanged.
export { safeList };

export function DashboardPage({ items = {}, pos = [], vendorList = [], machineLog = [], pendingLog = [], followUps = [], handovers = [], pendingHandoverItems = [], onNavigate, settings = SETTINGS_DEFAULTS, canView = null,
  // 2026-11-05 — opens Machine Tracker on one of its filters ("active",
  // "onRack", "completed", "hold"); falls back to plain navigation.
  onOpenMachines = null, bomDefs = null,
  // 2026-12-05 — data health self-check; App passes null to non-admins.
  dataHealth = null,
  // 2026-12-10 — Owner Brief card: App passes the login id for Super Admin / Admin only, null for everyone else.
  ownerBriefUid = null }) {
  // 2026-12-07 (hardening) — a null prop, a null category list or a null row used to
  // throw here and blank the first page everyone opens. Valid lists are passed on
  // unchanged (same array), so memoised children do not re-run.
  items = items && typeof items === "object" ? items : {};
  pos = safeList(pos); machineLog = safeList(machineLog); pendingLog = safeList(pendingLog);
  followUps = safeList(followUps); handovers = safeList(handovers); pendingHandoverItems = safeList(pendingHandoverItems);
  settings = settings || SETTINGS_DEFAULTS;
  // 2026-11-04 — a login that may not open a page (e.g. a Production Head and
  // Order Pipeline) used to get buttons that silently did nothing.
  const canOpen = (id) => typeof canView !== "function" || canView(id);
  // 2026-12-06 (dashboard audit) — every jump is role-aware; links to pages
  // this role can't open are hidden (see `canOpen(...) &&` below).
  const go = (id) => { if (canOpen(id)) onNavigate?.(id); };
  const showPOs = canOpen("pipeline");
  // dashboard-v4 (perf): the same derived lists are reused while the data is unchanged
  // (a shell re-render no longer re-flattens every item).
  const allItems = useMemo(() => Object.entries(items).flatMap(([cat, list]) =>
    safeList(list).map((i) => ({ ...i, category: cat }))
  ), [items]);
  const criticalItems = allItems.filter((i) => i.status === "critical");
  const warningItems  = allItems.filter((i) => i.status === "warning");
  const safeItems     = allItems.filter((i) => i.status === "safe");
  const totalSKUs     = allItems.length;
  const criticalN     = criticalItems.length;

  // Live recent stock movement feed from the immutable ledger (Supabase mode only).
  // Re-fetches whenever total on-hand changes (i.e. a movement was recorded), so the feed
  // tracks realtime stock changes without a separate subscription here.
  const [recentMoves, setRecentMoves] = useState([]);
  const moveSignal = allItems.reduce((s, i) => s + (i.stock || 0), 0) + ":" + allItems.length;
  useEffect(() => {
    let cancelled = false;
    fetchRecentMovements({ limit: 8 }).then((rows) => { if (!cancelled) setRecentMoves(rows || []); })
      .catch((e) => console.warn("[dashboard] recent movements failed", e)); // a network throw kept the last feed; now it is not an unhandled rejection either
    return () => { cancelled = true; };
  }, [moveSignal]);

  const pendingPOs  = pos.filter((p) => ["pending","review","draft"].includes(p.status));
  // 2026-12-11 — each PO tile counts its own statuses (dashboardStats.js dashboardPOCounts).
  const poCounts    = dashboardPOCounts(pos);
  // One Ready / in-progress definition for the tiles and the overview line (dashboardStats.js machineCounts).
  const mCounts     = machineCounts(machineLog);
  // Open = not received and not rejected (a rejected PO will never be paid).
  const openPOs     = pos.filter((p) => !["received", "rejected"].includes(p.status));
  const openPOValue = openPOs.reduce((s, p) => s + (Number(p.amount) || 0), 0);

  const curr    = getCurrSymbol(settings.currency);
  const fmtVal  = (v) =>
    v >= 10000000 ? `${curr}${(v / 10000000).toFixed(1)}Cr`
    : v >= 100000  ? `${curr}${(v / 100000).toFixed(1)}L`
    : v >= 1000    ? `${curr}${(v / 1000).toFixed(1)}K`
    : `${curr}${Math.round(Number(v) || 0)}`; // 999.4999… from float sums showed every decimal

  // Pending items where no stock is available (blocking production)
  // 2026-12-06 — pending qty added up per item code before comparing with stock.
  const blockingAll = blockingMaterialRows(pendingLog, allItems);
  const blockingMaterials = blockingAll.slice(0, 5);

  // Active machines (in-progress builds that need stage updates)
  // 2026-12-10 — the badge shows the real total; only the list below stays capped at 4.
  const activeMachinesAll = machineLog.filter((m) => m.status === "active" && m.stage !== "BOM Issued");
  const activeMachines = activeMachinesAll.slice(0, 4);

  // 2026-10-31 — production overview, computed from live records only
  // (machine log, handovers, pending jobs). Same rules as Machine Tracker
  // and the Report Center: working-time timers, BOM target per department,
  // On Hold = acceptance pending longer than the configured timeout.
  // 2026-12-06 — Delayed excludes machines on hold / waiting to be accepted;
  // On Hold counts each machine once (rules match productionLine.js).
  const production = productionOverview({ machineLog, handovers, pendingHandoverItems, settings, isOpenJob: pendingItemIsOpen });

  // Same reasoning as the navigation: these nine tiles are the first thing
  // anyone sees, and emoji rendered in nine different device fonts is what made
  // the dashboard look assembled rather than designed. Stroked icons, all in
  // one quiet ink; meaning is a status dot + word, never a coloured number.
  const kpis = [
    { label: "Total SKUs",        value: totalSKUs,                                              Icon: Boxes,        color: "#2E50D6", nav: "inventory",  sub: `${safeItems.length} safe`,        alert: false },
    { label: "Critical Stock",    value: criticalN,                                              Icon: AlertOctagon, color: "#b91c1c", nav: "inventory",  sub: `${warningItems.length} warning`,  alert: criticalN > 0 },
    { label: "Pending POs",       value: poCounts.approvedNotReceived,                           Icon: AlertTriangle,color: "#b45309", nav: "pipeline",   sub: "approved, not received",          alert: poCounts.approvedNotReceived > 0 },
    { label: "Open PO Value",     value: fmtVal(openPOValue),                                    Icon: Wallet,       color: "#15803d", nav: "pipeline",   sub: `${openPOs.length} open` + withoutPriceNote(openPOs.filter((p) => !((Number(p.amount) || 0) > 0)).length) },
    { label: "In Production",     value: mCounts.inProgress,                                     Icon: Cog,          color: "#2640B0", nav: "machines",   sub: "BOM issued + in departments" },
    { label: "Machines Ready",    value: mCounts.ready,                                          Icon: CircleCheckBig, color: "#15803d", nav: "machines", sub: "Ready or completed" },
    { label: "Pending Materials", value: pendingLog.length,                                      Icon: Hourglass,    color: "#b45309", nav: "pending",    sub: "items pending",                   alert: pendingLog.length > 0 },
    { label: "Pending Approvals", value: poCounts.awaitingApproval,                              Icon: ClipboardList,color: "#2E50D6", nav: "pipeline",   sub: "awaiting approval",               alert: poCounts.awaitingApproval > 0 },
    { label: "In Follow Up",      value: followUps.length,                                       Icon: PhoneCall,    color: "#6d28d9", nav: "pipeline",   sub: "orders tracked" },
  ];
  // 2026-12-16 (premium-polish #2) — each tile's full definition moves into its tooltip + aria-description
  // (KPI_HINTS), and the two long definition captions show a short word instead (KPI_CAPTIONS). `sub` keeps
  // the definition text; every caption that carries a number (safe / warning / open) is shown unchanged.
  const KPI_HINTS = {
    "Total SKUs": "Every item in Item Master. Below: how many are Safe.",
    "Critical Stock": "Items out of stock or below 15% of their minimum. Below: how many are Low (at or below minimum).",
    "Pending POs": "Approved or ordered POs not fully received yet (a partly received PO still counts).",
    "Open PO Value": "Money in POs not yet received and not rejected. Below: how many POs that is.",
    "In Production": "Machines with BOM issued or in a department, not Ready yet.",
    "Machines Ready": "Machines at stage Ready, or completed.",
    "Pending Materials": "Pending stock lines still waiting for material.",
    "Pending Approvals": "POs in pending, review or draft: awaiting approval.",
    "In Follow Up": "Orders being followed up with the vendor.",
  };
  const KPI_CAPTIONS = { "Pending POs": "to receive", "In Production": "being built" };
  for (const k of kpis) { k.hint = KPI_HINTS[k.label] || k.sub; k.caption = KPI_CAPTIONS[k.label] || k.sub; }

  // 2026-12-06 — PO tiles only for roles that can open Order Pipeline.
  const kpisShown = showPOs ? kpis : kpis.filter((k) => k.nav !== "pipeline");

  // EmptyState now lives at module level (DashEmptyState below the component): defined here it
  // was a NEW component type on every render, so each re-render remounted the empty card and a
  // keyboard user's focus on its button dropped to <body>.
  const EmptyState = DashEmptyState;

  const greeting = (() => {
    const h = new Date().getHours();
    if (h < 12) return "Good morning";
    if (h < 17) return "Good afternoon";
    return "Good evening";
  })();

  return (
    <div className="flex-1 overflow-y-auto">
      <Topbar title={greeting} subtitle={`${settings.companyName || "Shantaz Technofoods"} — real-time overview`}
              decor={<FestiveLayer place="dash" mode={festiveMode(settings)} />}>
        {/* 2026-12-06 — "WhatsApp Alert" / "Send Report" placeholders (no click action) removed. */}
        {canOpen("pipeline") && <Btn variant="primary" size="sm" onClick={() => go("pipeline")}>+ New PO</Btn>}
      </Topbar>

      {/* ── 2026-12-10 Owner Brief (Super Admin / Admin only) — above the page body so the
           Production line stays the first block inside it (e2e dashboard-line). ── */}
      {ownerBriefUid && (
        <div className="dash-brief-wrap">
          <OwnerBrief uid={ownerBriefUid} items={items} pos={pos} machineLog={machineLog} handovers={handovers}
            pendingHandoverItems={pendingHandoverItems} settings={settings} fmtMoney={fmtVal} canOpen={canOpen} go={go} onOpenMachines={onOpenMachines} />
        </div>
      )}

      <div className="p-6 space-y-6">

        {/* ── 2026-11-05 Production line today — only for logins that may open
             Machine Tracker (same gate as its nav item: canView("machines")). ── */}
        {typeof canView === "function" && canView("machines") && (
          <ProductionLinePanel machines={machineLog} handovers={handovers} settings={settings} bomDefs={bomDefs}
            onOpenMachines={(filter) => (onOpenMachines ? onOpenMachines(filter) : go("machines"))} />
        )}

        {/* ── 2026-12-05 Data health (Super Admin / Admin only; show-only). Kept AFTER
             the Production line panel, which must stay first (e2e dashboard-line). ── */}
        {dataHealth && <DataHealthPanel problems={dataHealth} onNavigate={onNavigate} canView={canView} />}

        {/* ── KPI tiles: ONE anatomy for all nine (icon · status, number, label, sub).
             The number is always ink; meaning is a dot + one word, never a coloured number. ── */}
        {(() => {
          const tile = (kpi, big) => (
            <button key={kpi.label} onClick={() => go(kpi.nav)} aria-disabled={!canOpen(kpi.nav) || undefined}
              title={kpi.hint} aria-description={kpi.hint}
              className={`dash-tile group${big ? " dash-tile--lg" : ""}`} style={{ cursor: canOpen(kpi.nav) ? undefined : "default" }}>
              <div className="dash-tile-head">
                <kpi.Icon size={big ? 18 : 16} strokeWidth={2} aria-hidden="true" className="dash-tile-icon" />
                {/* Display only: a count of 0 shows no status word (nothing to be on track about) */}
                {"alert" in kpi && (kpi.alert || Number(String(kpi.value).replace(/[^\d.]/g, "")) !== 0) && (
                  <TileStatus bad={!!kpi.alert} />
                )}
              </div>
              <CountUpValue value={kpi.value} className="dash-tile-value" intro="dash" />
              <div className="dash-tile-label">{kpi.label}</div>
              <div className="dash-tile-sub">{kpi.caption}</div>
            </button>
          );
          return (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">{kpisShown.slice(0, 3).map((k) => tile(k, true))}</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">{kpisShown.slice(3).map((k) => tile(k, false))}</div>
            </>
          );
        })()}

        {/* ── Production overview (live data) ── */}
        <div className="section-card overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-4 pb-3 flex-wrap gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "rgba(46, 80, 214,0.08)" }}>
                <Cog size={16} style={{ color: "#2E50D6" }} />
              </div>
              <div>
                <div className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Production Overview</div>
                <div className="text-[10px]" style={{ color: "var(--text-dim)" }}>{mCounts.inProgress} machine{mCounts.inProgress === 1 ? "" : "s"} in progress · {mCounts.ready} ready</div>
              </div>
            </div>
            {canOpen("machines") && <button onClick={() => go("machines")} className="btn-ghost text-[11px] px-3 py-1.5 rounded-lg">Open Machine Tracker →</button>}
          </div>
          <div className="px-5 pb-4 space-y-3">
            {/* Alerts row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { label: "Delayed machines", n: production.delayed.length, Icon: Clock, tone: "bad", nav: "machines", hint: "Past the department target" },
                { label: "On Hold", n: production.holdCount, Icon: AlertCircle, tone: "bad", nav: "machines", hint: "Acceptance overdue / put on hold" },
                { label: "Awaiting acceptance", n: production.awaiting, Icon: Hourglass, tone: "warn", nav: "machines", hint: production.onRack > 0 ? `Not yet accepted · ${production.onRack} on rack` : "Transferred, not yet accepted" },
                { label: "Open pending jobs", n: production.openJobs.length, Icon: ClipboardList, tone: "warn", nav: "machines", hint: "Must close before Ready" },
              ].map((a) => (
                <button key={a.label} onClick={() => go(a.nav)} aria-disabled={!canOpen(a.nav) || undefined} style={{ cursor: canOpen(a.nav) ? undefined : "default" }} className="dash-tile dash-tile--sm" data-on={a.n > 0 || undefined}>
                  <div className="dash-tile-head">
                    <a.Icon size={16} strokeWidth={2} aria-hidden="true" className="dash-tile-icon" />
                    {a.n > 0 && <span className={`dash-tile-dot is-${a.tone}`} aria-hidden="true" />}
                  </div>
                  <CountUpValue value={a.n} className="dash-tile-value" intro="dash" />
                  <div className="dash-tile-label">{a.label}</div>
                  <div className="dash-tile-sub">{a.hint}</div>
                </button>
              ))}
            </div>
            {/* Department progress */}
            {production.live === 0 ? (
              <EmptyState icon="🏭" title="No machines in production" sub="Issue a BOM from Outward to start a build." action={canOpen("outward") ? () => go("outward") : null} actionLabel="Go to Outward" />
            ) : (
              <div>
                <div className="text-[10px] font-semibold mb-1.5" style={{ color: "var(--text-dim)" }}>Machines by current stage</div>
                <div className="grid grid-cols-3 sm:grid-cols-6 gap-2">
                  {Object.entries(production.byStage).map(([st, n]) => (
                    <div key={st} className="dash-stage" data-zero={n > 0 ? undefined : ""}>
                      <CountUpValue value={n} className="dash-stage-value" intro="dash" />
                      <div className="dash-stage-label">{st === "BOM Issued" ? "Issued" : st}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {/* Delayed list */}
            {production.delayed.length > 0 && (
              <div className="space-y-1.5">
                {production.delayed.slice(0, 4).map((m) => {
                  const dept = m.currentDepartment || m.stage;
                  const cfg = (m.deptDurations && m.deptDurations[dept]) || (readDeptWorkflowSettings(settings).dept_durations || {})[dept];
                  const t = machineDeptTimer(m, (cfg && cfg.minutes) || 0, Date.now());
                  return (
                    <div key={m.id} className="wu-delayrow flex items-center gap-3 px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.2)" }}>
                      <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: "#dc2626" }} />
                      <div className="min-w-0 flex-1">
                        <span className="text-[11px] font-bold" style={{ color: "var(--text-strong)" }}>{m.bomLabel || m.bomKey}</span>
                        {m.serialNo && <span className="text-[9px] font-mono ml-2 px-1.5 py-0.5 rounded" style={{ background: "rgba(17,24,39,0.05)", color: "var(--text-muted)" }}>{m.serialNo}</span>}
                        <div className="text-[10px] mt-0.5" style={{ color: "var(--text-muted)" }}>{dept} · ⏱ {formatDuration(t.actualMinutes)} / {formatDuration(t.expectedMinutes)}</div>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full flex-shrink-0" style={{ background: "rgba(239,68,68,0.1)", color: "#b91c1c" }}>Late by {formatDuration(t.overrunMinutes)}</span>
                    </div>
                  );
                })}
                {production.delayed.length > 4 && canOpen("machines") && (
                  <button onClick={() => go("machines")} className="w-full text-[10px] py-1 max-sm:!min-h-[44px]" style={{ color: "var(--text-muted)" }}>+{production.delayed.length - 4} more delayed machines →</button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* ── Actionable Sections ── */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">

          {/* 1. Critical Stock Requiring Immediate Purchase */}
          <div className="section-card status-strip status-strip-red overflow-hidden">
            <div className="flex items-center justify-between px-5 pt-4 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "rgba(220,38,38,0.08)" }}>
                  <AlertOctagon size={16} style={{ color: "#dc2626" }} />
                </div>
                <div>
                  <div className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Critical Stock</div>
                  <div className="text-[10px]" style={{ color: "var(--text-dim)" }}>Order immediately</div>
                </div>
                {criticalN > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(220,38,38,0.08)", color: "#dc2626", border: "1px solid rgba(220,38,38,0.22)" }}>{criticalN}</span>
                )}
              </div>
              {canOpen("inventory") && <button onClick={() => go("inventory")} className="btn-ghost text-[11px] px-3 py-1.5 rounded-lg">View All →</button>}
            </div>
            <div className="px-5 pb-4">
            {criticalItems.length === 0 ? (
              <EmptyState icon="✅" title="All stock levels safe" sub="No critical items right now." action={canOpen("inventory") ? () => go("inventory") : null} actionLabel="View Inventory" />
            ) : (
              <div className="space-y-2.5">
                {criticalItems.slice(0, 4).map((item) => {
                  const pct = item.min > 0 ? Math.min(Math.round((item.stock / item.min) * 100), 100) : 0;
                  return (
                    <div key={item.code} className="rounded-xl p-3.5 border bg-red-500/[0.06] border-red-500/20">
                      <div className="flex items-start justify-between gap-3 mb-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-xs font-bold truncate" style={{ color: "var(--text-strong)" }}>{item.name}</span>
                            <span className="text-[9px] font-mono text-slate-600 bg-slate-50 px-1.5 py-0.5 rounded flex-shrink-0">{item.code}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Stock: <span className="text-red-600 font-bold">{item.stock} {item.unit}</span>
                            {" · "}Min: <span className="font-bold" style={{ color: "var(--text-strong)" }}>{item.min} {item.unit}</span>
                            {item.vendor && item.vendor !== "—" && <span className="text-slate-400"> · {item.vendor}</span>}
                          </div>
                        </div>
                        {canOpen("pipeline") && <Btn variant="primary" size="xs" onClick={() => go("pipeline")}>Order →</Btn>}
                      </div>
                      <div className="h-1 rounded-full overflow-hidden" style={{ background: "rgba(220,38,38,0.12)" }}>
                        <div className="h-full rounded-full bg-red-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  );
                })}
                {criticalItems.length > 4 && canOpen("inventory") && (
                  <button onClick={() => go("inventory")} className="w-full text-[10px] text-slate-400 hover:text-blue-600 transition-colors py-1 max-sm:!min-h-[44px]">
                    +{criticalItems.length - 4} more critical items →
                  </button>
                )}
              </div>
            )}
            </div>
          </div>

          {/* 2. Pending PO Approvals — only for roles that can open Order Pipeline */}
          {showPOs && (
          <div className="section-card status-strip status-strip-yellow overflow-hidden">
            <div className="flex items-center justify-between px-5 pt-4 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "rgba(217,119,6,0.08)" }}>
                  <ClipboardList size={16} style={{ color: "#b45309" }} />
                </div>
                <div>
                  <div className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Pending PO Approvals</div>
                  <div className="text-[10px]" style={{ color: "var(--text-dim)" }}>Needs review</div>
                </div>
                {pendingPOs.length > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(217,119,6,0.08)", color: "#b45309", border: "1px solid rgba(217,119,6,0.22)" }}>{pendingPOs.length}</span>
                )}
              </div>
              {canOpen("pipeline") && <button onClick={() => go("pipeline")} className="btn-ghost text-[11px] px-3 py-1.5 rounded-lg">Open Pipeline →</button>}
            </div>
            <div className="px-5 pb-4">
            {pendingPOs.length === 0 ? (
              <EmptyState icon="✅" title="No approvals pending" sub="All POs are up to date." action={canOpen("pipeline") ? () => go("pipeline") : null} actionLabel="Create PO" />
            ) : (
              <div className="space-y-2.5">
                {pendingPOs.slice(0, 4).map((po) => (
                  <div key={po.id} className="rounded-xl p-3.5 border bg-amber-600/[0.06] border-amber-500/20">
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-[11px] font-bold" style={{ color: "var(--text-strong)" }}>{po.id}</span>
                          <span className={`text-[8px] font-black uppercase px-1.5 py-0.5 rounded tracking-wide flex-shrink-0 ${
                            po.status === "draft"  ? "bg-slate-100 text-slate-500" :
                            po.status === "review" ? "bg-blue-50 text-blue-600"   :
                                                     "bg-amber-50 text-amber-700"
                          }`}>{po.status}</span>
                        </div>
                        <div className="text-[10px] text-slate-500 mt-0.5 truncate">
                          {po.vendor} · {curr}{(Number(po.amount) || 0).toLocaleString("en-IN")} · {(po.lineItems || []).length} item{(po.lineItems || []).length !== 1 ? "s" : ""}
                        </div>
                      </div>
                      {canOpen("pipeline") && <Btn variant="secondary" size="xs" onClick={() => go("pipeline")}>Review →</Btn>}
                    </div>
                  </div>
                ))}
                {pendingPOs.length > 4 && canOpen("pipeline") && (
                  <button onClick={() => go("pipeline")} className="w-full text-[10px] text-slate-400 hover:text-blue-600 transition-colors py-1 max-sm:!min-h-[44px]">
                    +{pendingPOs.length - 4} more pending →
                  </button>
                )}
              </div>
            )}
            </div>
          </div>
          )}

          {/* 3. Pending Materials Blocking Production */}
          <div className="section-card status-strip status-strip-yellow overflow-hidden">
            <div className="flex items-center justify-between px-5 pt-4 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "rgba(217,119,6,0.08)" }}>
                  <Hourglass size={16} style={{ color: "#b45309" }} />
                </div>
                <div>
                  <div className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Materials Blocking</div>
                  <div className="text-[10px]" style={{ color: "var(--text-dim)" }}>Production held up</div>
                </div>
                {blockingMaterials.length > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(217,119,6,0.08)", color: "#b45309", border: "1px solid rgba(217,119,6,0.22)" }}>{blockingAll.length}</span>
                )}
              </div>
              {canOpen("pending") && <button onClick={() => go("pending")} className="btn-ghost text-[11px] px-3 py-1.5 rounded-lg">View Pending →</button>}
            </div>
            <div className="px-5 pb-4">
            {blockingMaterials.length === 0 ? (
              <EmptyState icon="✅" title="All materials available" sub="No production blockers right now." action={canOpen("pending") ? () => go("pending") : null} actionLabel="View Pending Stock" />
            ) : (
              <div className="space-y-2.5">
                {blockingMaterials.map((p, i) => {
                  const liveStock = p.stock;
                  const shortage  = p.shortage;
                  return (
                    <div key={p.code} className="rounded-xl p-3.5 border bg-amber-600/[0.06] border-amber-500/20">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-bold truncate" style={{ color: "var(--text-strong)" }}>{p.name || p.code}</span>
                            <span className="text-[9px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded flex-shrink-0">{p.code}</span>
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Need: <span className="font-bold" style={{ color: "var(--text-strong)" }}>{p.pendingQty} {p.unit}</span>
                            {" · "}Have: <span className={liveStock > 0 ? "text-amber-700 font-bold" : "text-red-600 font-bold"}>{liveStock} {p.unit}</span>
                            {" · "}<span className="text-red-600">Short {shortage}</span>
                          </div>
                          {p.bomKeys.length > 0 && <div className="text-[9px] text-slate-400 mt-0.5">{p.bomKeys.slice(0, 3).join(", ")}{p.bomKeys.length > 3 ? "…" : ""}{p.entries === 1 && p.serialNo ? ` · ${p.serialNo}` : ""}{p.entries > 1 ? ` · ${p.entries} pending entries` : ""}</div>}
                        </div>
                        {canOpen("pipeline") && <Btn variant="primary" size="xs" onClick={() => go("pipeline")}>+ PO</Btn>}
                      </div>
                    </div>
                  );
                })}
                {blockingAll.length > 5 && canOpen("pending") && (
                  <button onClick={() => go("pending")} className="w-full text-[10px] text-slate-400 hover:text-blue-600 transition-colors py-1 max-sm:!min-h-[44px]">
                    +{blockingAll.length - 5} more blocking →
                  </button>
                )}
              </div>
            )}
            </div>
          </div>

          {/* 4. Machines Ready for Next Stage */}
          <div className="section-card status-strip status-strip-blue overflow-hidden">
            <div className="flex items-center justify-between px-5 pt-4 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "rgba(37,99,235,0.08)" }}>
                  <Cog size={16} style={{ color: "#2563eb" }} />
                </div>
                <div>
                  <div className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Active Machines</div>
                  <div className="text-[10px]" style={{ color: "var(--text-dim)" }}>In production</div>
                </div>
                {activeMachines.length > 0 && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(37,99,235,0.08)", color: "#2563eb", border: "1px solid rgba(37,99,235,0.22)" }}>{activeMachinesAll.length}</span>
                )}
              </div>
              {canOpen("machines") && <button onClick={() => go("machines")} className="btn-ghost text-[11px] px-3 py-1.5 rounded-lg">View Tracker →</button>}
            </div>
            <div className="px-5 pb-4">
            {activeMachines.length === 0 ? (
              <EmptyState icon="🔧" title="No active builds" sub="Start a machine from the rack to begin a build." action={canOpen("machines") ? () => go("machines") : null} actionLabel="Open Machine Tracker" />
            ) : (
              <div className="space-y-2.5">
                {activeMachines.map((m) => {
                  const stages   = m.history || [];
                  const lastStage = stages[stages.length - 1];
                  const stageN    = stages.length;
                  return (
                    <div key={m.id} className="rounded-xl p-3.5 border bg-indigo-500/[0.06] border-indigo-500/20">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[11px] font-bold truncate" style={{ color: "var(--text-strong)" }}>{m.bomLabel || m.bomKey}</span>
                            {m.serialNo && <span className="text-[9px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded flex-shrink-0">{m.serialNo}</span>}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            {/* 2026-11-04 — showed "Stage 0" for every machine with no
                                history rows; the current stage is what matters here. */}
                            Stage <span className="font-bold" style={{ color: "var(--text-strong)" }}>{m.currentDepartment || m.stage || (stageN || "—")}</span>
                            {lastStage && (lastStage.stage || lastStage.note) && (lastStage.stage || lastStage.note) !== (m.currentDepartment || m.stage) && <span className="text-slate-400"> · {lastStage.stage || lastStage.note}</span>}
                          </div>
                          {m.createdDate && <div className="text-[9px] text-slate-400 mt-0.5">Started {m.createdDate}</div>}
                        </div>
                        {canOpen("machines") && <Btn variant="primary" size="xs" onClick={() => go("machines")}>Update →</Btn>}
                      </div>
                    </div>
                  );
                })}
                {machineLog.filter((m) => m.status === "active" && m.stage !== "BOM Issued").length > 4 && canOpen("machines") && (
                  <button onClick={() => go("machines")} className="w-full text-[10px] text-slate-400 hover:text-blue-600 transition-colors py-1 max-sm:!min-h-[44px]">
                    +{machineLog.filter((m) => m.status === "active" && m.stage !== "BOM Issued").length - 4} more active builds →
                  </button>
                )}
              </div>
            )}
            </div>
          </div>

        </div>

        {/* ── Recent Stock Movements (live ledger feed) ── */}
        <div className="section-card status-strip status-strip-purple overflow-hidden">
          <div className="flex items-center justify-between px-5 pt-4 pb-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ background: "rgba(124,58,237,0.08)" }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 11-6.219-8.56"/><polyline points="21 3 21 12 12 12"/></svg>
              </div>
              <div>
                <div className="text-[13px] font-bold" style={{ color: "var(--text-strong)" }}>Recent Movements</div>
                <div className="text-[10px]" style={{ color: "var(--text-dim)" }}>Live stock ledger</div>
              </div>
            </div>
            {canOpen("history") && <button onClick={() => go("history")} className="btn-ghost text-[11px] px-3 py-1.5 rounded-lg">Full Ledger →</button>}
          </div>
          <div className="px-5 pb-4">
          {recentMoves.length === 0 ? (
            <EmptyState icon="📒" title="No movements recorded yet" sub="Stock changes appear here in real time." action={canOpen("history") ? () => go("history") : null} actionLabel="View History" />
          ) : (
            <div className="space-y-1.5">
              {recentMoves.map((m) => {
                const meta = MOVEMENT_META[m.movementType] || { label: m.movementType, sign: "±", color: "#6d28d9" };
                const isIn = m.qty > 0;
                return (
                  <div key={m.id} className="flex items-center gap-3 px-3 py-2 rounded-lg" style={{ background: "rgba(17,24,39,0.03)", border: "1px solid rgba(17,24,39,0.04)" }}>
                    <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ background: meta.color }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-bold truncate" style={{ color: "var(--text-strong)" }}>{m.itemName || m.itemCode}</span>
                        <span className="text-[9px] font-mono text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded flex-shrink-0">{m.itemCode}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5 truncate">
                        <span style={{ color: meta.color }}>{meta.label}</span>
                        {m.createdByName ? ` · ${m.createdByName}` : ""}
                      </div>
                    </div>
                    <div className="text-right flex-shrink-0">
                      <div className="text-[11px] font-black font-mono" style={{ color: isIn ? "#15803d" : "#dc2626", fontVariantNumeric: "tabular-nums" }}>
                        {isIn ? "+" : ""}{m.qty}
                      </div>
                      <div className="text-[9px] text-slate-400">→ {m.afterStock}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          </div>
        </div>
      </div>
    </div>
  );
}

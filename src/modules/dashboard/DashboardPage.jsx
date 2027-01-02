// src/modules/dashboard/DashboardPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
//
// Dashboard v2 (owner 2026-12-17, approved preview notes/dash-preview-v2): layout and look only, plus the
// one-line summary under the greeting. Every capability stays (Owner Brief, Production line Line / 3D,
// Data health, the nine KPI tiles, Delayed / On Hold / Awaiting acceptance / Open pending jobs, stage
// counts, Critical Stock, Pending PO Approvals, Materials Blocking, Active Machines with Update, Recent
// Movements, + New PO). Every count is read from ONE selector (dashCounts.js dashboardCounts), so no two
// places on the page can disagree.
import React, { useState, useEffect, useRef, useMemo, lazy, Suspense } from "react";
import { Hourglass, Boxes, AlertOctagon, AlertTriangle, Wallet, Cog, CircleCheckBig, ClipboardList, PhoneCall, Clock, AlertCircle, ChevronRight, ArrowDownToLine, ArrowUpFromLine, ArrowLeftRight } from "lucide-react";
import { Glyph } from "../../shared/components/LeadIcon.jsx";
import { formatDuration } from "../../utils/handoverLogic.js";
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";
import { dashboardCounts, lateOverviewFrom, lateTimer, readySeries, receivedSeries, summaryParts, CHIP_STAGES } from "./dashCounts.js";
import { buildProductionLine } from "./productionLine.js";
import { isCountedPO, poAmount } from "../analytics/index.js";
import { fetchRecentMovements, MOVEMENT_META } from "../../stores/stockMovementsStore.js";
import { getCurrSymbol, withoutPriceNote } from "../../shared/format.js";
import { SETTINGS_DEFAULTS } from "../../shared/settingsDefaults.js";
import { Btn } from "../../shared/ui/primitives.jsx";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import Count from "../../shared/ui/Count.jsx";
import { useSwap } from "../../shared/ui/useSwap.js";
import { ProductionLinePanel, useMinuteNow } from "./ProductionLinePanel.jsx";
import { DataHealthPanel } from "../../shared/components/DataHealthPanel.jsx";
import { readBriefCollapsed } from "../../utils/ownerBrief.js";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
// 2027-01-02 (speed guard): the Owner Brief is Admin / Super Admin only, so it loads on demand (its own chunk) and the
// Dashboard chunk stays inside its size budget. While it loads, a same-size quiet box holds its place (no layout shift).
const OwnerBrief = lazy(() => importWithReload(() => import("./OwnerBrief.jsx")).then((m) => ({ default: m.OwnerBrief })));
import { adminFold, useAdminPhone } from "../../shared/ui/AdminFold.jsx";   // 2027-01-02 (owner 11:41): admin phone folds
import { safeList } from "../../utils/safeList.js";
import { FestiveLayer } from "../../shared/festive/FestiveLayer.jsx";
import { festiveMode } from "../../shared/festive/festivals.js";
import { claimFirstShow } from "../../shared/motion/firstShow.js";
import "./dashboard.css";
import "./dashboard-v2.css";
import "./dash-admin-phone.css";
import "./owner-brief-wait.css";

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

// Dashboard v2: one card head for every section (title · question · count · link on the right).
function CardHead({ title, q, count = 0, tone, link, onLink }) {
  return (
    <div className="dv2-card-h">
      <h2 className="dv2-card-title">{title}</h2>
      {q && <span className="dv2-card-q">{q}</span>}
      {count > 0 && <span className="dv2-count" data-tone={tone}>{count}</span>}
      {link && onLink && <button type="button" onClick={onLink} className="dv2-link">{link}</button>}
    </div>
  );
}

// Deterministic smooth sparkline derived from a seed, so it's stable per-card.
// (The decorative seeded Sparkline that used to sit here was removed on
// 2026-10-31: the dashboard shows only real data.)

// ─── DASHBOARD PAGE ───────────────────────────────────────────────────────────

// Hardening (2026-12-07): a list prop as an array without empty rows. The same
// array comes back when it is already clean. Moved to utils/safeList.js
// (2026-12-09) so the stores can share it; re-exported here unchanged.
export { safeList };

const DATE_FMT = (() => { try { return new Intl.DateTimeFormat("en-IN", { weekday: "long", day: "numeric", month: "short", year: "numeric" }); } catch { return null; } })();
const TIME_FMT = (() => { try { return new Intl.DateTimeFormat("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false }); } catch { return null; } })();
const when = (iso) => { const t = Date.parse(iso || ""); return Number.isNaN(t) || !TIME_FMT ? "" : TIME_FMT.format(t); };
// 2027-01-02 (owner 13:32, dead buttons): a tile that links to a page this role cannot open stays (never hidden) and
// now says why instead of looking like a dead button (hover on a PC, screen reader on a phone).
const VIEW_ONLY_TIP = "View only — your role cannot open this page";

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
  const showLine = typeof canView === "function" && canView("machines");
  // 2027-01-02 (owner 11:41, admin phone): an Admin / Super Admin on a phone gets the long lists folded behind one
  // tappable bar with a count each (AdminFold). ownerBriefUid is set for exactly those two roles. Laptop / others: off.
  const adminPhone = useAdminPhone(!!ownerBriefUid);
  const fold = (...a) => adminFold(adminPhone, ...a);   // AdminFold.jsx adminFold: (on, id, title, count, tone, children, sub)

  // Dashboard v2 — ONE count selector for the whole page (dashCounts.js). The Production line is built once
  // here on the same minute clock the panel used, and handed to the panel, the tiles and the Owner Brief.
  const now = useMinuteNow();
  const line = useMemo(() => buildProductionLine({ machines: machineLog, handovers, settings, now }), [machineLog, handovers, settings, now]);
  const c = useMemo(() => dashboardCounts({ items, pos, machineLog, handovers, pendingHandoverItems, pendingLog, followUps, settings, now, isOpenJob: pendingItemIsOpen, line, isCountedPO, poAmount }),
    [items, pos, machineLog, handovers, pendingHandoverItems, pendingLog, followUps, settings, now, line]);

  // dashboard-v4 (perf): the same derived lists are reused while the data is unchanged
  // (a shell re-render no longer re-flattens every item).
  const allItems = useMemo(() => Object.entries(items).flatMap(([cat, list]) =>
    safeList(list).map((i) => ({ ...i, category: cat }))
  ), [items]);
  const criticalItems = c.criticalItems;
  const totalSKUs     = c.totalSKUs;
  const criticalN     = c.critical;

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

  // Approvals list = the "Pending Approvals" tile's own POs (status compared in lower case, dashCounts.js).
  const pendingPOs  = c.awaitingApprovalList;
  // 2026-12-11 — each PO tile counts its own statuses (dashboardStats.js dashboardPOCounts, via dashCounts.js).
  const poCounts    = { awaitingApproval: c.awaitingApproval, approvedNotReceived: c.approvedNotReceived };
  // One Ready / in-progress definition for the tiles, the overview line, the stage chips and the line (dashCounts.js).
  const mCounts     = { ready: c.readyTotal, inProgress: c.inProgress };
  // Open = not received and not rejected / cancelled — the Owner Brief's own list (dashCounts.js), one ₹ total.
  const openPOs     = c.openPOs;
  const openPOValue = c.openPOValue;

  const curr    = getCurrSymbol(settings.currency);
  const fmtVal  = (v) =>
    v >= 10000000 ? `${curr}${(v / 10000000).toFixed(1)}Cr`
    : v >= 100000  ? `${curr}${(v / 100000).toFixed(1)}L`
    : v >= 1000    ? `${curr}${(v / 1000).toFixed(1)}K`
    : `${curr}${Math.round(Number(v) || 0)}`; // 999.4999… from float sums showed every decimal

  // Pending items where no stock is available (blocking production)
  // 2026-12-06 — pending qty added up per item code before comparing with stock.
  const blockingAll = c.blocking;
  const blockingMaterials = blockingAll.slice(0, 5);

  // Active machines = the machines in production on the line (not Ready, not on the rack).
  // 2026-12-10 — the badge shows the real total; only the list below stays capped at 4.
  const activeMachinesAll = c.activeMachines;
  const activeMachines = activeMachinesAll.slice(0, 4);

  // Production overview, from the same selector as the line (late / on hold / waiting to accept are the
  // line's own machines; parked-on-rack and open pending jobs from productionOverview, dashCounts.js).
  const production = { delayed: c.late, holdCount: c.holdCount, awaiting: c.awaiting, onRack: c.onRackParked, openJobs: c.openJobs };

  // Same reasoning as the navigation: these nine tiles are the first thing
  // anyone sees, and emoji rendered in nine different device fonts is what made
  // the dashboard look assembled rather than designed. Stroked icons, all in
  // one quiet ink; meaning is a status dot + word, never a coloured number.
  const kpis = [
    { label: "Total SKUs",        value: totalSKUs,                                              Icon: Boxes,        color: "#2E50D6", nav: "inventory",  sub: `${c.safe} safe`,        alert: false },
    { label: "Critical Stock",    value: criticalN,                                              Icon: AlertOctagon, color: "#b91c1c", nav: "inventory",  sub: `${c.warning} warning`,  alert: criticalN > 0 },
    { label: "Pending POs",       value: poCounts.approvedNotReceived,                           Icon: AlertTriangle,color: "#b45309", nav: "pipeline",   sub: "approved, not received",          alert: poCounts.approvedNotReceived > 0 },
    { label: "Open PO Value",     value: fmtVal(openPOValue),                                    Icon: Wallet,       color: "#15803d", nav: "pipeline",   sub: `${openPOs.length} open` + withoutPriceNote(c.openPOUnpriced) },
    { label: "In Production",     value: mCounts.inProgress,                                     Icon: Cog,          color: "#2640B0", nav: "machines",   sub: "BOM issued + in departments" },
    { label: "Machines Ready",    value: mCounts.ready,                                          Icon: CircleCheckBig, color: "#15803d", nav: "machines", sub: c.dispatchedTotal > 0 ? `not dispatched · ${c.dispatchedTotal} dispatched` : "finished, not dispatched" },
    { label: "Pending Materials", value: c.pendingMaterials,                                     Icon: Hourglass,    color: "#b45309", nav: "pending",    sub: "items pending",                   alert: c.pendingMaterials > 0 },
    { label: "Pending Approvals", value: poCounts.awaitingApproval,                              Icon: ClipboardList,color: "#2E50D6", nav: "pipeline",   sub: "awaiting approval",               alert: poCounts.awaitingApproval > 0 },
    { label: "In Follow Up",      value: c.followUps,                                            Icon: PhoneCall,    color: "#6d28d9", nav: "pipeline",   sub: "orders tracked" },
  ];
  const kpi = Object.fromEntries(kpis.map((k) => [k.label, k]));

  // 2026-12-06 — PO tiles only for roles that can open Order Pipeline.
  const kpisShown = showPOs ? kpis : kpis.filter((k) => k.nav !== "pipeline");
  const shown = new Set(kpisShown.map((k) => k.label));

  // Dashboard v2 tile: one anatomy for the nine KPIs (number, label, sub; status dot + word for the
  // alert tiles). The tile sits inside the card it belongs to; same label, number, sub and tap as before.
  const tile = (label) => {
    const k = kpi[label];
    if (!k || !shown.has(label)) return null;
    const hasStatus = "alert" in k && (k.alert || Number(String(k.value).replace(/[^\d.]/g, "")) !== 0);
    return (
      <button key={k.label} type="button" onClick={() => go(k.nav)} aria-disabled={!canOpen(k.nav) || undefined} title={canOpen(k.nav) ? undefined : VIEW_ONLY_TIP}
        className="dv2-kpi" data-kpi={k.label} data-alert={k.alert ? "" : undefined} style={{ cursor: canOpen(k.nav) ? undefined : "default" }}>
        <span className="dv2-kpi-top">
          <CountUpValue value={k.value} className="dv2-kpi-v" intro="dash" />
          {/* Display only: a count of 0 shows no status word (nothing to be on track about) */}
          {hasStatus && <TileStatus bad={!!k.alert} />}
        </span>
        <span className="dv2-kpi-k">{k.label}</span>
        <span className="dv2-kpi-h">{k.sub}</span>
      </button>
    );
  };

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
  const today = DATE_FMT ? DATE_FMT.format(now) : "";

  // Owner Brief (Super Admin / Admin): the same late list as the line, real 7-day history only.
  const lateOverview = useMemo(() => lateOverviewFrom(c), [c]);
  const history = useMemo(() => (ownerBriefUid ? { ready: readySeries(machineLog, now), received: receivedSeries(pos, now, 7, { isCountedPO, poAmount }) } : null), [ownerBriefUid, machineLog, pos, now]);
  const sentence = summaryParts(c, { showPOs });

  // One orchestrated load (≤ 1.5 s): the sections rise in once per page load, 60 ms apart; the numbers
  // count up (intro="dash") and the line track fills (ProductionLinePanel). Transform + opacity only;
  // claimFirstShow is false under reduced motion, so nothing moves then.
  const intro = useRef(null);
  if (intro.current === null) intro.current = claimFirstShow("dash-v2");
  const rv = (i) => (intro.current ? { "data-rv": "", style: { "--i": i } } : {});

  const health = [
    { label: "Delayed machines", n: production.delayed.length, Icon: Clock, tone: "late", nav: "machines", hint: "Past the department target" },
    { label: "On Hold", n: production.holdCount, Icon: AlertCircle, tone: "hold", nav: "machines", hint: "Acceptance overdue / put on hold" },
    { label: "Awaiting acceptance", n: production.awaiting, Icon: Hourglass, tone: "brand", nav: "machines", hint: production.onRack > 0 ? `Not yet accepted · ${production.onRack} on rack` : "Transferred, not yet accepted" },
    { label: "Open pending jobs", n: production.openJobs.length, Icon: ClipboardList, tone: "ink", nav: "machines", hint: "Must close before Ready" },
  ];

  return (
    <div className="flex-1 overflow-y-auto dv2" id="dv2" data-dash-v2 data-apc-dash={adminPhone ? "" : undefined}>
      <Topbar title={greeting} subtitle={<>{settings.companyName || "Shantaz Technofoods"}<span className="dv2-sub-tail"> — real-time overview</span></>}
              decor={<FestiveLayer place="dash" mode={festiveMode(settings)} />}>
        {/* 2026-12-06 — "WhatsApp Alert" / "Send Report" placeholders (no click action) removed. */}
        {canOpen("pipeline") && <Btn variant="primary" size="sm" onClick={() => go("pipeline")}>+ New PO</Btn>}
      </Topbar>

      {/* ── Dashboard v2 — the answer first: one plain sentence built from the same counts as every card. ── */}
      <div className="dv2-hero" {...rv(0)}>
        {today && <div className="dv2-date">{today}</div>}
        <p className="dv2-answer" data-dash-summary>
          {sentence.map((p, i) => (p.tone ? <b key={i} data-tone={p.tone}>{p.text}</b> : <React.Fragment key={i}>{p.text}</React.Fragment>))}
        </p>
      </div>

      {/* ── 2026-12-10 Owner Brief (Super Admin / Admin only) — above the page body so the
           Production line stays the first block inside it (e2e dashboard-line). ── */}
      {ownerBriefUid && (
        <div className="dash-brief-wrap" {...rv(1)}>
          <SafeBoundary name="owner-brief" label="the Owner Brief" render={() => (
          <Suspense fallback={<section className="ob-card ob-wait" data-ob-wait={readBriefCollapsed(ownerBriefUid) ? "folded" : "open"} aria-busy="true" aria-label="Owner Brief loading" />}>
          <OwnerBrief uid={ownerBriefUid} items={items} pos={pos} machineLog={machineLog} handovers={handovers}
            pendingHandoverItems={pendingHandoverItems} settings={settings} fmtMoney={fmtVal} canOpen={canOpen} go={go} onOpenMachines={onOpenMachines}
            lateOverview={lateOverview} history={history} readyToday={c.readyTodayList} />
          </Suspense>
          )} />
        </div>
      )}

      <div className="p-6 space-y-6 dv2-body">

        {/* ── 2026-11-05 Production line today — only for logins that may open
             Machine Tracker (same gate as its nav item: canView("machines")). ── */}
        {showLine && (
          <ProductionLinePanel machines={machineLog} handovers={handovers} settings={settings} bomDefs={bomDefs} line={line}
            onOpenMachines={(filter) => (onOpenMachines ? onOpenMachines(filter) : go("machines"))} />
        )}

        {/* ── 2026-12-05 Data health (Super Admin / Admin only; show-only). Kept AFTER
             the Production line panel, which must stay first (e2e dashboard-line). ── */}
        {dataHealth && <DataHealthPanel problems={dataHealth} onNavigate={onNavigate} canView={canView} />}

        {/* ── Production overview (live data): the four "act now" tiles, the stage counts and the
             In Production / Machines Ready tiles, all from the one selector. ── */}
        <section className="section-card dv2-card" data-dash-overview aria-label="Production Overview" {...rv(2)}>
          <div className="dv2-card-h">
            <div className="min-w-0">
              <h2 className="dv2-card-title">Production Overview</h2>
              <div className="dv2-card-q">{mCounts.inProgress} machine{mCounts.inProgress === 1 ? "" : "s"} in progress · {mCounts.ready} ready</div>
            </div>
            {canOpen("machines") && <button type="button" onClick={() => go("machines")} className="dv2-link">Open Machine Tracker →</button>}
          </div>
          <div className="dv2-card-b">
            {fold("dash-overview", "Machines to act on", production.delayed.length + production.holdCount + production.awaiting + production.openJobs.length, production.delayed.length + production.holdCount ? "bad" : "wait", <>
            {/* Alerts row */}
            <div className="dv2-health">
              {health.map((a) => (
                <button key={a.label} type="button" onClick={() => go(a.nav)} aria-disabled={!canOpen(a.nav) || undefined} title={canOpen(a.nav) ? undefined : VIEW_ONLY_TIP} style={{ cursor: canOpen(a.nav) ? undefined : "default" }}
                  className="dv2-ht" data-tone={a.tone} data-on={a.n > 0 || undefined} data-health={a.label}>
                  <CountUpValue value={a.n} className="dv2-ht-n" intro="dash" />
                  <span className="dv2-ht-t">
                    <span className="dv2-ht-l"><a.Icon size={15} strokeWidth={2.25} aria-hidden="true" />{a.label}</span>
                    <span className="dv2-ht-s">{a.hint}</span>
                  </span>
                  <ChevronRight size={16} aria-hidden="true" className="dv2-ht-go" />
                </button>
              ))}
            </div>
            {/* Department progress */}
            {mCounts.inProgress === 0 && (
              <EmptyState icon="🏭" title="No machines in production" sub="Issue a BOM from Outward to start a build." action={canOpen("outward") ? () => go("outward") : null} actionLabel="Go to Outward" />
            )}
            <div className="dv2-stagerow">
            {c.total > 0 && (
              <div className="dv2-stagebar" data-stage-chips>
                <span className="dv2-stagebar-l">Machines by current stage</span>
                {CHIP_STAGES.map((st) => (
                  <span key={st} className="dv2-sb" data-chip-stage={st} data-zero={c.byStage[st] > 0 ? undefined : ""}>
                    <CountUpValue value={c.byStage[st]} className="dv2-sb-n" intro="dash" /> {st === "Ready" ? "Ready" : st}
                  </span>
                ))}
                {c.toReady > 0 && <span className="dv2-sb" data-chip-stage="toReady"><b className="dv2-sb-n">{c.toReady}</b> to accept into Ready</span>}
              </div>
            )}
            <div className="dv2-kn dv2-kn--2">{tile("In Production")}{tile("Machines Ready")}</div>
            </div>
            {/* Delayed list */}
            {production.delayed.length > 0 && (
              <div className="dv2-delayed">
                {production.delayed.slice(0, 4).map((m) => {
                  const dept = m.currentDepartment || m.stage;
                  const t = lateTimer(m, settings, Date.now());
                  return (
                    <div key={m.id} className="wu-delayrow dv2-li">
                      <span className="dv2-li-dot" aria-hidden="true" />
                      <div className="min-w-0 flex-1">
                        <span className="dv2-li-t">{m.bomLabel || m.bomKey}</span>
                        {m.serialNo && <span className="dv2-code">{m.serialNo}</span>}
                        <div className="dv2-li-s">{dept} · ⏱ {formatDuration(t.actualMinutes)} / {formatDuration(t.expectedMinutes)}</div>
                      </div>
                      <span className="dv2-tag" data-tone="late"><AlertTriangle size={12} strokeWidth={2.5} aria-hidden="true" />Late by {formatDuration(t.overrunMinutes)}</span>
                    </div>
                  );
                })}
                {production.delayed.length > 4 && canOpen("machines") && (
                  <button onClick={() => go("machines")} className="dv2-more">+{production.delayed.length - 4} more delayed machines →</button>
                )}
              </div>
            )}
            </>, `${production.delayed.length} late · ${production.holdCount} on hold · ${production.awaiting} to accept · ${production.openJobs.length} open jobs`)}
          </div>
        </section>

        {/* ── Actionable Sections ── */}
        <div className="dv2-two">

          {/* 1. Critical Stock Requiring Immediate Purchase */}
          <section className="section-card status-strip status-strip-red dv2-card" data-dash-card="stock" aria-label="Critical Stock" {...rv(3)}>
            <CardHead title="Critical Stock" q="Order immediately" count={criticalN} tone="hold" link={canOpen("inventory") ? "View All →" : null} onLink={() => go("inventory")} />
            {fold("dash-stock", "Critical items", criticalItems.length, "bad", <>
            <div className="dv2-kn">{tile("Total SKUs")}{tile("Critical Stock")}{tile("Pending Materials")}</div>
            <div className="dv2-card-b">
            {criticalItems.length === 0 ? (
              <EmptyState icon="✅" title="All stock levels safe" sub="No critical items right now." action={canOpen("inventory") ? () => go("inventory") : null} actionLabel="View Inventory" />
            ) : (
              <div className="dv2-rows">
                {criticalItems.slice(0, 4).map((item) => {
                  const pct = item.min > 0 ? Math.min(Math.round((item.stock / item.min) * 100), 100) : 0;
                  return (
                    <div key={item.code} className="dv2-it">
                      <div className="min-w-0">
                        <div className="dv2-it-t"><span className="dv2-trunc">{item.name}</span><span className="dv2-code">{item.code}</span></div>
                        <div className="dv2-it-s">
                          Stock: <b data-tone="hold">{item.stock} {item.unit}</b>
                          {" · "}Min: <b>{item.min} {item.unit}</b>
                          {item.vendor && item.vendor !== "—" && <span> · {item.vendor}</span>}
                        </div>
                      </div>
                      <div className="dv2-meter" aria-hidden="true"><i style={{ transform: `scaleX(${pct / 100})` }} /></div>
                      {canOpen("pipeline") && <Btn variant="primary" size="xs" onClick={() => go("pipeline")}>Order →</Btn>}
                    </div>
                  );
                })}
                {criticalItems.length > 4 && canOpen("inventory") && (
                  <button onClick={() => go("inventory")} className="dv2-more">
                    +{criticalItems.length - 4} more critical items →
                  </button>
                )}
              </div>
            )}
            </div>
            </>, `${totalSKUs} SKUs · ${criticalN} critical · ${c.pendingMaterials} pending materials`)}
          </section>

          {/* 2. Pending PO Approvals — only for roles that can open Order Pipeline */}
          {showPOs && (
          <section className="section-card status-strip status-strip-yellow dv2-card" data-dash-card="approvals" aria-label="Pending PO Approvals" {...rv(4)}>
            <CardHead title="Pending PO Approvals" q="Needs review" count={pendingPOs.length} tone="late" link={canOpen("pipeline") ? "Open Pipeline →" : null} onLink={() => go("pipeline")} />
            {fold("dash-approvals", "POs to approve", pendingPOs.length, "wait", <>
            <div className="dv2-kn">{tile("Pending Approvals")}{tile("Pending POs")}{tile("Open PO Value")}{tile("In Follow Up")}</div>
            <div className="dv2-card-b">
            {pendingPOs.length === 0 ? (
              <EmptyState icon="✅" title="No approvals pending" sub="All POs are up to date." action={canOpen("pipeline") ? () => go("pipeline") : null} actionLabel="Create PO" />
            ) : (
              <div className="dv2-rows">
                {pendingPOs.slice(0, 4).map((po) => (
                  <div key={po.id} className="dv2-po">
                    <div className="min-w-0">
                      <div className="dv2-it-t">
                        <span>{po.id}</span>
                        <span className="dv2-tag dv2-cap" data-tone={String(po.status).toLowerCase() === "review" ? "brand" : String(po.status).toLowerCase() === "draft" ? "ink" : "late"}>{po.status}</span>
                      </div>
                      <div className="dv2-it-s dv2-trunc">
                        {po.vendor} · {(po.lineItems || []).length} item{(po.lineItems || []).length !== 1 ? "s" : ""}
                      </div>
                    </div>
                    <span className="dv2-amt">{curr}{(Number(po.amount) || 0).toLocaleString("en-IN")}</span>
                    {canOpen("pipeline") && <Btn variant="secondary" size="xs" onClick={() => go("pipeline")}>Review →</Btn>}
                  </div>
                ))}
                {pendingPOs.length > 4 && canOpen("pipeline") && (
                  <button onClick={() => go("pipeline")} className="dv2-more">
                    +{pendingPOs.length - 4} more pending →
                  </button>
                )}
              </div>
            )}
            </div>
            </>, `${poCounts.awaitingApproval} to approve · ${poCounts.approvedNotReceived} not received · ${fmtVal(openPOValue)} open · ${c.followUps} follow-up`)}
          </section>
          )}

          {/* 3. Pending Materials Blocking Production */}
          <section className="section-card status-strip status-strip-yellow dv2-card" data-dash-card="blocking" aria-label="Materials Blocking" {...rv(5)}>
            <div className="dv2-card-h">
              <h2 className="dv2-card-title">Materials Blocking</h2>
              <span className="dv2-card-q">Production held up</span>
              {blockingMaterials.length > 0 && (
                <span className="dv2-count" data-tone="late">{blockingAll.length}</span>
              )}
              {canOpen("pending") && <button type="button" onClick={() => go("pending")} className="dv2-link">View Pending →</button>}
            </div>
            {fold("dash-blocking", "Blocking items", blockingAll.length, "wait", <>
            <div className="dv2-card-b">
            {blockingMaterials.length === 0 ? (
              <EmptyState icon="✅" title="All materials available" sub="No production blockers right now." action={canOpen("pending") ? () => go("pending") : null} actionLabel="View Pending Stock" />
            ) : (
              <div className="dv2-rows">
                {blockingMaterials.map((p) => {
                  const liveStock = p.stock;
                  const shortage  = p.shortage;
                  return (
                    <div key={p.code} className="dv2-po">
                      <div className="min-w-0">
                        <div className="dv2-it-t"><span className="dv2-trunc">{p.name || p.code}</span><span className="dv2-code">{p.code}</span></div>
                        <div className="dv2-it-s">
                          Need: <b>{p.pendingQty} {p.unit}</b>
                          {" · "}Have: <b data-tone={liveStock > 0 ? "late" : "hold"}>{liveStock} {p.unit}</b>
                          {" · "}<span data-tone="hold">Short {shortage}</span>
                        </div>
                        {p.bomKeys.length > 0 && <div className="dv2-it-s dv2-it-s2">{p.bomKeys.slice(0, 3).join(", ")}{p.bomKeys.length > 3 ? "…" : ""}{p.entries === 1 && p.serialNo ? ` · ${p.serialNo}` : ""}{p.entries > 1 ? ` · ${p.entries} pending entries` : ""}</div>}
                      </div>
                      <span />
                      {canOpen("pipeline") && <Btn variant="primary" size="xs" onClick={() => go("pipeline")}>+ PO</Btn>}
                    </div>
                  );
                })}
                {blockingAll.length > 5 && canOpen("pending") && (
                  <button onClick={() => go("pending")} className="dv2-more">
                    +{blockingAll.length - 5} more blocking →
                  </button>
                )}
              </div>
            )}
            </div>
            </>)}
          </section>

          {/* 4. Machines Ready for Next Stage */}
          <section className="section-card status-strip status-strip-blue dv2-card" data-dash-card="active" aria-label="Active Machines" {...rv(6)}>
            <div className="dv2-card-h">
              <h2 className="dv2-card-title">Active Machines</h2>
              <span className="dv2-card-q">In production</span>
              {activeMachines.length > 0 && (
                <span className="dv2-count" data-tone="brand">{activeMachinesAll.length}</span>
              )}
              {canOpen("machines") && <button type="button" onClick={() => go("machines")} className="dv2-link">View Tracker →</button>}
            </div>
            {fold("dash-active", "Machines in production", activeMachinesAll.length, "ink", <>
            <div className="dv2-card-b">
            {activeMachines.length === 0 ? (
              <EmptyState icon="🔧" title="No active builds" sub="Start a machine from the rack to begin a build." action={canOpen("machines") ? () => go("machines") : null} actionLabel="Open Machine Tracker" />
            ) : (
              <div className="dv2-rows">
                {activeMachinesAll.slice(0, 4).map((m) => {
                  const stages   = m.history || [];
                  const lastStage = stages[stages.length - 1];
                  const stageN    = stages.length;
                  return (
                    <div key={m.id} className="dv2-po">
                      <div className="min-w-0">
                        <div className="dv2-it-t"><span className="dv2-trunc">{m.bomLabel || m.bomKey}</span>{m.serialNo && <span className="dv2-code">{m.serialNo}</span>}</div>
                        <div className="dv2-it-s">
                          {/* 2026-11-04 — showed "Stage 0" for every machine with no
                              history rows; the current stage is what matters here. */}
                          Stage <b>{m.currentDepartment || m.stage || (stageN || "—")}</b>
                          {lastStage && (lastStage.stage || lastStage.note) && (lastStage.stage || lastStage.note) !== (m.currentDepartment || m.stage) && <span> · {lastStage.stage || lastStage.note}</span>}
                          {m.createdDate && <span> · Started {m.createdDate}</span>}
                        </div>
                      </div>
                      <span />
                      {canOpen("machines") && <Btn variant="primary" size="xs" onClick={() => go("machines")}>Update →</Btn>}
                    </div>
                  );
                })}
                {activeMachinesAll.length > 4 && canOpen("machines") && (
                  <button onClick={() => go("machines")} className="dv2-more">
                    +{activeMachinesAll.length - 4} more active builds →
                  </button>
                )}
              </div>
            )}
            </div>
            </>)}
          </section>

        </div>

        {/* ── Recent Stock Movements (live ledger feed) ── */}
        <section className="section-card status-strip status-strip-purple dv2-card" data-dash-card="movements" aria-label="Recent Movements" {...rv(7)}>
          <CardHead title="Recent Movements" q="Live stock ledger" link={canOpen("history") ? "Full Ledger →" : null} onLink={() => go("history")} />
          {fold("dash-movements", "Latest stock moves", recentMoves.length, "ink", <>
          {recentMoves.length === 0 ? (
            <div className="dv2-card-b">
              <EmptyState icon="📒" title="No movements recorded yet" sub="Stock changes appear here in real time." action={canOpen("history") ? () => go("history") : null} actionLabel="View History" />
            </div>
          ) : (
            <div className="dv2-mv" role="table" aria-label="Recent stock movements">
              <div className="dv2-mv-r dv2-mv-h" role="row">
                <span role="columnheader">Item</span><span role="columnheader">Type</span><span role="columnheader">Reference</span>
                <span role="columnheader">By</span><span role="columnheader" className="r">Qty</span><span role="columnheader" className="r">Stock after</span><span role="columnheader" className="r">When</span>
              </div>
              {recentMoves.map((m) => {
                const meta = MOVEMENT_META[m.movementType] || { label: m.movementType, sign: "±", color: "#6d28d9" };
                const isIn = m.qty > 0;
                const TypeIcon = isIn ? ArrowDownToLine : m.qty < 0 ? ArrowUpFromLine : ArrowLeftRight;
                const ref = [m.referenceType, m.referenceId].filter(Boolean).join(" ");
                return (
                  <div key={m.id} className="dv2-mv-r" role="row">
                    <span role="cell" className="dv2-mv-item"><b className="dv2-trunc">{m.itemName || m.itemCode}</b><span className="dv2-code">{m.itemCode}</span></span>
                    <span role="cell" className="dv2-mv-type" style={{ color: meta.color }}><TypeIcon size={13} strokeWidth={2.25} aria-hidden="true" />{meta.label}</span>
                    <span role="cell" className="dv2-mv-ref dv2-trunc">{ref || "—"}</span>
                    <span role="cell" className="dv2-mv-by dv2-trunc">{m.createdByName || "—"}</span>
                    <span role="cell" className="r dv2-mv-q" data-dir={isIn ? "in" : "out"}>{isIn ? "+" : ""}{m.qty}</span>
                    <span role="cell" className="r dv2-mv-after">→ {m.afterStock}</span>
                    <span role="cell" className="r dv2-mv-when">{when(m.createdAt)}</span>
                  </div>
                );
              })}
            </div>
          )}
          </>)}
        </section>
      </div>
    </div>
  );
}

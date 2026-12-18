// src/modules/dashboard/OwnerBrief.jsx — "2-minute Owner Brief" (2026-12-10, owner 17:49).
// Super Admin / Admin only: App passes `ownerBriefUid` only for those roles (the same gate as the
// Ready popup and Data health, utils/readyPopup.js isReadyPopupRole). Display only; every number is
// computed by utils/ownerBrief.js from data already in app state. Each row opens its page.
// Phone: one column of 5 rows (44px+ targets). Desktop: one row of 5. Collapsible; the collapsed
// state is remembered per login in localStorage (try/catch in the helpers).
import React, { useEffect, useMemo, useState } from "react";
import { CircleCheckBig, Clock, AlertOctagon, ClipboardList, Wallet } from "lucide-react";
import { computeOwnerBrief, shiftDayKey, briefSnapshot, readBriefSnapshots, rememberBriefSnapshot, readBriefCollapsed, writeBriefCollapsed } from "../../utils/ownerBrief.js";
import { productionOverview } from "./dashboardStats.js";
import { isCountedPO, poAmount } from "../analytics/index.js";
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";
import { localDateKey } from "../../utils/handoverLogic.js";
import { withoutPriceNote } from "../../shared/format.js";
import { Spark } from "./Spark.jsx";
import { hasHistory } from "./dashCounts.js";

const DASH = "—";
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// " (Mon–Thu)" for a last-week span that ends on a Thursday; " (Mon)" on a Monday; "" if unknown.
function sameDaysLabel(lastWeekEndKey) {
  const t = Date.parse(`${lastWeekEndKey || ""}T00:00:00Z`);
  if (Number.isNaN(t)) return "";
  const d = new Date(t).getUTCDay();
  return d === 1 ? " (Mon)" : ` (Mon–${WEEKDAYS[d]})`;
}

// ↑ / ↓ number; `goodWhen` says which direction is good news ("up" | "down" | null = neutral).
// Meaning is the arrow + words for screen readers, never colour alone.
function Delta({ delta, goodWhen, vs }) {
  if (!delta) return <span className="ob-delta" data-tone="none" title={`No ${vs} figure on this device yet`}>{DASH} <span className="ob-vs">{vs}</span></span>;
  const arrow = delta.dir === "up" ? "↑" : delta.dir === "down" ? "↓" : "=";
  const tone = delta.dir === "flat" || !goodWhen ? "flat" : delta.dir === goodWhen ? "good" : "bad";
  const words = delta.dir === "flat" ? `same as ${vs}` : `${delta.dir} ${delta.n} ${vs}`;
  return (
    <span className="ob-delta" data-tone={tone} aria-label={words}>
      <span aria-hidden="true">{arrow}{delta.dir === "flat" ? "" : ` ${delta.fmt || delta.n}`}</span> <span className="ob-vs" aria-hidden="true">{vs}</span>
    </span>
  );
}

// Dashboard v2 (2026-12-17): `lateOverview` = the Dashboard's one late list (dashCounts.js lateOverviewFrom), so
// "Late now" is the same number as the Production line and the Delayed tile; `history` = real 7-day series
// ({ ready, received }) drawn as small lines; `readyToday` = today's Ready machines (serial chips).
export function OwnerBrief({ uid, items, pos, machineLog, handovers, pendingHandoverItems, settings, fmtMoney, canOpen, go, onOpenMachines,
  lateOverview = null, history = null, readyToday = null }) {
  const today = localDateKey(Date.now());   // IST day; a new day re-computes the card
  const [collapsed, setCollapsed] = useState(() => readBriefCollapsed(uid));
  useEffect(() => { setCollapsed(readBriefCollapsed(uid)); }, [uid]);
  const toggle = () => setCollapsed((c) => { writeBriefCollapsed(uid, !c); return !c; });

  // Yesterday's snapshot is read once per login per mount; today's is written when the numbers change.
  const snaps = useMemo(() => readBriefSnapshots(uid), [uid]);
  const brief = useMemo(() => computeOwnerBrief({ items, pos, machineLog, handovers, pendingHandoverItems, settings,
    isOpenJob: pendingItemIsOpen, productionOverview: lateOverview || productionOverview, isCountedPO, poAmount, yesterday: snaps[shiftDayKey(today, -1)] || null,
  }), [items, pos, machineLog, handovers, pendingHandoverItems, settings, snaps, today, lateOverview]);
  const snap = briefSnapshot(brief);
  const snapSig = JSON.stringify(snap);   // write only when a number changed, not on every render
  useEffect(() => { rememberBriefSnapshot(uid, brief.today, snap); }, [uid, brief.today, snapSig]); // eslint-disable-line react-hooks/exhaustive-deps

  const money = (v) => (v == null ? DASH : fmtMoney(v));
  const withMoney = (d) => (d ? { ...d, fmt: fmtMoney(d.n) } : d);
  const rows = [
    { id: "ready", Icon: CircleCheckBig, label: "Ready today", value: brief.ready.value, sub: "machines made Ready",
      delta: brief.ready.delta, good: "up", vs: "vs yesterday", page: "machines", chips: true, open: () => (onOpenMachines ? onOpenMachines("completed") : go("machines")) },
    { id: "late", Icon: Clock, label: "Late now", value: brief.late.value,
      sub: brief.late.value == null ? DASH : brief.late.worstDept ? `Worst: ${brief.late.worstDept} (${brief.late.worstCount})` : "No machine late",
      delta: brief.late.delta, good: "down", vs: "vs yesterday", page: "machines", open: () => (onOpenMachines ? onOpenMachines("active") : go("machines")) },
    { id: "stock", Icon: AlertOctagon, label: "Critical / Low stock", value: brief.stock.value,
      sub: brief.stock.value == null ? DASH : `${brief.stock.critical} critical · ${brief.stock.low} low`,
      delta: brief.stock.delta, good: "down", vs: "vs yesterday", page: "inventory", open: () => go("inventory") },
    { id: "pos", Icon: ClipboardList, label: "Open POs", value: brief.pos.value,
      // 2026-12-11 (numbers audit 10 #14) — "₹0 to approve / receive · 1 without price": say when ₹0 is only missing prices.
      sub: brief.pos.amount == null ? DASH : `${money(brief.pos.amount)} to approve / receive${withoutPriceNote(brief.pos.unpriced)}`,
      delta: brief.pos.delta, good: null, vs: "vs yesterday", page: "pipeline", open: () => go("pipeline") },
    { id: "received", Icon: Wallet, label: "Received this week", value: brief.received.value == null ? null : money(brief.received.value),
      // 2026-12-11 — last week counts the same days (Mon → today's weekday), and says so.
      sub: brief.received.prev == null ? DASH : `Last week ${money(brief.received.prev)}${sameDaysLabel(brief.received.lastWeekEnd)}${withoutPriceNote(brief.received.unpriced, "this week without price")}`,
      delta: withMoney(brief.received.delta), good: "up", vs: "vs last week", page: "pipeline", open: () => go("pipeline") },
  ];
  // 7-day lines only where the history is really in the loaded data (Ready history, receipts by day).
  const spark = {
    ready: history && hasHistory(history.ready) ? { series: history.ready, tone: "ok", fmt: String } : null,
    received: history && hasHistory(history.received) ? { series: history.received, tone: "brand", fmt: (v) => money(v) } : null,
  };
  const anySpark = !!(spark.ready || spark.received);
  const chips = Array.isArray(readyToday) ? readyToday.slice(0, 3) : [];
  const lateN = brief.late.value || 0, stockN = brief.stock.value || 0;
  const summary = `${brief.ready.value ?? DASH} ready today · ${lateN} late · ${stockN} stock alerts`;

  return (
    <section className="ob-card" data-owner-brief aria-labelledby="ob-title">
      <button type="button" className="ob-head" aria-expanded={!collapsed} aria-controls="ob-body" onClick={toggle}>
        <span className="ob-head-l">
          <span id="ob-title" className="ob-title">Owner Brief</span>
          <span className="ob-meta">{collapsed ? summary : `Today at a glance · tap a line to open it${anySpark ? " · lines show the last 7 days" : ""}`}</span>
        </span>
        <span className="ob-fold">{collapsed ? "Show" : "Hide"} <span className="ob-arrow" data-open={!collapsed || undefined} aria-hidden="true">▾</span></span>
      </button>
      {!collapsed && (
        <ul id="ob-body" className="ob-rows" role="list">
          {rows.map((r) => {
            const can = canOpen(r.page);
            return (
              <li key={r.id}>
                <button type="button" className="ob-row" data-brief={r.id} data-tone={r.id} onClick={() => { if (can) r.open(); }}
                  aria-disabled={!can || undefined} style={{ cursor: can ? undefined : "default" }}>
                  <r.Icon size={18} strokeWidth={2} aria-hidden="true" className="ob-icon" />
                  <span className="ob-label">{r.label}</span>
                  <span className="ob-value">{r.value == null ? DASH : r.value}</span>
                  <Delta delta={r.delta} goodWhen={r.good} vs={r.vs} />
                  {spark[r.id] && <Spark series={spark[r.id].series} tone={spark[r.id].tone} label={r.label} fmt={spark[r.id].fmt} />}
                  {r.chips && chips.length > 0 && (
                    <span className="ob-chips" data-ready-chips>{chips.map((m) => <span key={m.id} className="ob-chip"><CircleCheckBig size={12} strokeWidth={2.5} aria-hidden="true" />{m.serial || m.name}</span>)}</span>
                  )}
                  <span className="ob-sub">{r.sub}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

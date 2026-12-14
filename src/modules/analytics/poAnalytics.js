// src/modules/analytics/poAnalytics.js — pure PO maths for the Analytics page.
// No React, so tests/aiAnalyticsAudit.test.mjs can run it in node.
//
//  * Rejected and cancelled POs are not spend: they are left out of every
//    total, average, count and chart (2026-12-06).
//  * "PO Value by Month" groups by YEAR-month (Nov 2025 and Nov 2026 are two
//    bars, not one) and sorts oldest → newest.
//  * Amounts are summed exactly and rounded once at the end (rounding each PO
//    to thousands first drifted the bar by up to ₹500 per PO).

import { fillMonthGaps } from "../../utils/monthGaps.js";

const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
const EXCLUDED = new Set(["rejected", "cancelled", "canceled"]);

export const poAmount = (p) => Number(p?.amount || p?.subtotal) || 0;

export function isCountedPO(p) {
  return !!p && !EXCLUDED.has(String(p.status || "").toLowerCase());
}

export function countedPOs(pos) {
  return (Array.isArray(pos) ? pos : []).filter(isCountedPO);
}

// "5 May 2025" / "05 May 2025" / "2025-05-15" / any Date-parsable string → { y, m } (m 0-11) or null.
export function poYearMonth(dateStr) {
  const s = String(dateStr || "").trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{2})/.exec(s);
  if (iso) {
    const m = Number(iso[2]) - 1;
    return m >= 0 && m < 12 ? { y: Number(iso[1]), m } : null;
  }
  const parts = s.split(/\s+/);
  if (parts.length >= 3) {
    const m = MONTHS.indexOf(parts[1].slice(0, 3));
    const y = Number(parts[2]);
    if (m >= 0 && Number.isFinite(y) && y > 1900) return { y, m };
  }
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return { y: d.getFullYear(), m: d.getMonth() };
  return null;
}

// [{ key: "2026-11", month: "Nov 2026", value: <₹ thousands, rounded once>, amount: <exact ₹>, orders }]
export function monthlyPOValue(pos) {
  const map = new Map();
  for (const p of countedPOs(pos)) {
    const ym = poYearMonth(p.date);
    if (!ym) continue;                       // unparseable date — no "?" bucket
    const key = `${ym.y}-${String(ym.m + 1).padStart(2, "0")}`;
    if (!map.has(key)) map.set(key, { key, month: `${MONTHS[ym.m]} ${ym.y}`, amount: 0, orders: 0 });
    const row = map.get(key);
    row.amount += poAmount(p);
    row.orders += 1;
  }
  return [...map.values()]
    .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
    .map((r) => ({ ...r, value: Math.round(r.amount / 100) / 10 }));   // ₹K to 1 decimal: a ₹295 month was a 0 bar
}

// 2026-12-11 (numbers audit 10 #12, WP4) — monthlyPOValue rows with the empty months in between
// added as 0 bars (Aug and Sep were missing between Jul and Oct). Display only; monthlyPOValue is unchanged.
export function monthlyPOValueWithGaps(pos) {
  return fillMonthGaps(monthlyPOValue(pos), (key, y, m) => ({ key, month: `${MONTHS[m]} ${y}`, amount: 0, orders: 0, value: 0 }));
}

// 2026-12-11 (owner 11:47, numbers audit #6) — "Avg PO Value" divided by every counted PO, so a PO
// saved without a price (amount empty / ₹0) pulled the average down (₹1,425 instead of ₹1,943 on
// Trial). The average is now over PRICED POs only, and the unpriced ones are counted for the caption.
export function avgPricedPOValue(pos) {
  const list = countedPOs(pos);
  const priced = list.filter((p) => poAmount(p) > 0);
  const total = priced.reduce((s, p) => s + poAmount(p), 0);
  return { avg: priced.length ? Math.round(total / priced.length) : 0, priced: priced.length, unpriced: list.length - priced.length };
}

// 2026-12-11 (numbers audit #7) — "Inventory Value" = stock × last purchase rate (unchanged). An item
// with stock but no rate adds ₹0 silently; `noRate` counts those so the card can say so.
export function inventoryValue(allItems) {
  let value = 0, noRate = 0;
  for (const i of Array.isArray(allItems) ? allItems : []) {
    if (!i) continue;
    const stock = Number(i.stock) || 0, rate = Number(i.lastPurchaseRate) || 0;
    value += stock * rate;
    if (stock > 0 && rate <= 0) noRate += 1;
  }
  return { value, noRate };
}

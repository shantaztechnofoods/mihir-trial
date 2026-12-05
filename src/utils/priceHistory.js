// Purchase price history — read-only, derived from the POs the ERP already has.
//
// Every PO row carries a header (id, vendor, status, date / poDate) and line
// items { code, name, unit, qty, rate, amount }. Nothing new is stored: the
// history of an item's rate is simply every PO line for that item code, in
// PO-date order. Rejected / cancelled POs are left out — those prices were
// never agreed. Draft and pending POs are kept but flagged (not yet ordered).
import { parseDisplayDate } from "./parseDate.js";

const SKIP_STATUS = new Set(["rejected", "cancelled", "canceled"]);
const UNCONFIRMED = new Set(["draft", "pending"]);

// "2026-11-12" or "12 Nov 2026" → local Date, else null.
export function poDateOf(po) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(po?.poDate || ""));
  if (iso) return new Date(+iso[1], +iso[2] - 1, +iso[3]);
  const d = parseDisplayDate(po?.date);
  if (d) return d;
  const iso2 = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(po?.date || ""));
  return iso2 ? new Date(+iso2[1], +iso2[2] - 1, +iso2[3]) : null;
}

// Numeric part of "PO-48" so two POs on the same day keep their order.
const poSeq = (id) => { const m = /(\d+)\s*$/.exec(String(id || "")); return m ? +m[1] : 0; };

export const shortDate = (d) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "—");
export const longDate  = (d) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");
export const inr = (n) => `₹${Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

// All priced lines for one item code, oldest first. `excludePoId` lets the
// PO form ignore the PO being edited.
export function buildPriceHistory(pos = [], code, { excludePoId = null } = {}) {
  if (!code) return [];
  const rows = [];
  for (const po of pos || []) {
    if (!po || SKIP_STATUS.has(String(po.status || "").toLowerCase())) continue;
    if (excludePoId && po.id === excludePoId) continue;
    const date = poDateOf(po);
    (po.lineItems || []).forEach((li, idx) => {
      if (!li || li.code !== code) return;
      const rate = Number(li.rate);
      if (!(rate > 0)) return;
      rows.push({
        poId: po.id, vendor: po.vendor || "—", status: po.status || "", date,
        qty: Number(li.qty) || 0, unit: li.unit || "", rate, name: li.name || "",
        unconfirmed: UNCONFIRMED.has(String(po.status || "").toLowerCase()), _i: idx,
      });
    });
  }
  rows.sort((a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0) || poSeq(a.poId) - poSeq(b.poId) || a._i - b._i);
  let prev = null;
  return rows.map((r) => {
    const change = prev ? r.rate - prev : 0;
    const pct = prev ? (change / prev) * 100 : null;
    prev = r.rate;
    return { ...r, change, pct };
  });
}

// min / avg (qty-weighted when quantities exist) / max / last + cheapest vendor.
export function priceStats(history = []) {
  if (!history.length) return null;
  const rates = history.map((h) => h.rate);
  const totQty = history.reduce((s, h) => s + h.qty, 0);
  const avg = totQty > 0 ? history.reduce((s, h) => s + h.rate * h.qty, 0) / totQty : rates.reduce((s, r) => s + r, 0) / rates.length;
  const byVendor = {};
  history.forEach((h) => { (byVendor[h.vendor] ||= []).push(h); });
  const vendors = Object.entries(byVendor).map(([vendor, rows]) => ({
    vendor, last: rows[rows.length - 1].rate, best: Math.min(...rows.map((r) => r.rate)), orders: rows.length,
  })).sort((a, b) => a.last - b.last);
  return {
    min: Math.min(...rates), max: Math.max(...rates), avg, last: history[history.length - 1],
    count: history.length, totalQty: totQty, cheapest: vendors[0] || null, vendors,
  };
}

// Compare a typed rate with the last recorded one. Never blocks anything —
// the PO form only uses this to word a hint.
export function compareRate(rate, history = []) {
  const last = history[history.length - 1];
  const r = Number(rate);
  if (!last || !(r > 0)) return null;
  const diff = r - last.rate;
  const pct = last.rate ? (diff / last.rate) * 100 : 0;
  const dir = Math.abs(diff) < 1e-9 ? "same" : diff > 0 ? "up" : "down";
  return { last, diff, pct, dir };
}

// Report periods for the Item Master "Price changes" sheet.
export function periodRange(key, now = new Date()) {
  const y = now.getFullYear(), m = now.getMonth();
  if (key === "lastMonth") return { from: new Date(y, m - 1, 1), to: new Date(y, m, 0, 23, 59, 59), label: new Date(y, m - 1, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" }) };
  if (key === "last90") return { from: new Date(y, m, now.getDate() - 90), to: now, label: "Last 90 days" };
  return { from: new Date(y, m, 1), to: now, label: now.toLocaleDateString("en-IN", { month: "long", year: "numeric" }) };
}

// Items whose rate changed inside [from, to]: the latest price in the window
// against the price just before the window's first purchase (the baseline).
// Default order: biggest rise first, then the biggest drops last.
export function topPriceMoves(pos = [], { from, to = new Date(), days = 90, now = new Date() } = {}) {
  const since = from || new Date(now.getFullYear(), now.getMonth(), now.getDate() - days);
  const codes = new Map();
  (pos || []).forEach((po) => (po?.lineItems || []).forEach((li) => { if (li?.code && !codes.has(li.code)) codes.set(li.code, li); }));
  const out = [];
  for (const [code, li] of codes) {
    const h = buildPriceHistory(pos, code).filter((x) => x.date && x.date <= to);
    if (h.length < 2) continue;
    const latest = h[h.length - 1];
    if (latest.date < since) continue;
    const firstIn = h.findIndex((x) => x.date >= since);
    const base = h[Math.max(0, firstIn - 1)];
    if (base === latest || base.rate === latest.rate) continue;
    const pct = base.rate ? ((latest.rate - base.rate) / base.rate) * 100 : 0;
    out.push({ code, name: li.name || code, unit: li.unit || "", from: base, to: latest, diff: latest.rate - base.rate, pct, points: h.slice(-6).map((x) => x.rate) });
  }
  return out.sort((a, b) => b.pct - a.pct);
}

// PO approval: which lines of `po` cost more than the last price paid for
// that item (the PO itself left out). Display only — approval never waits on it.
// Returns { count, maxPct, lines: [{ code, name, rate, last, diff, pct }] }.
export function costlierLines(po, pos = []) {
  const lines = [];
  for (const li of po?.lineItems || []) {
    if (!li?.code) continue;
    const cmp = compareRate(li.rate, buildPriceHistory(pos, li.code, { excludePoId: po?.id }));
    if (cmp?.dir === "up") lines.push({ code: li.code, name: li.name || li.code, rate: Number(li.rate), last: cmp.last.rate, diff: cmp.diff, pct: cmp.pct });
  }
  return { count: lines.length, maxPct: lines.reduce((m, l) => Math.max(m, l.pct), 0), lines };
}

// "2 items costlier than last time · up to +32%", or "" when none.
export function costlierLabel({ count = 0, maxPct = 0 } = {}) {
  if (!count) return "";
  return `${count} item${count === 1 ? "" : "s"} costlier than last time · up to +${Math.round(maxPct)}%`;
}

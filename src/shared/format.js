// src/shared/format.js — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import { monthIndex, parseDisplayDate } from "../utils/parseDate.js";

// ─── HELPERS ────────────────────────────────────────────────────────────────

// Business rule: stock <= min is low-stock (NOT stock < min).
// Items exactly at minimum must surface in Low Stock Alerts, Order Pipeline, and Create PO.
// Store quantities can be fractional (Kg, Meter, Ltrs — the stock / qty
// columns are numeric and BOM lines already allow 0.5). parseInt silently
// turned "2.5" into 2 and refused "0.5". Positive number rounded to 4
// decimals, or NaN when the text is not a usable quantity.
// 2026-12-11 (stock-flow audit 07 #1) — a number box accepts "e", so "1e3" was booked
// silently as 1000 (and Number() also reads "0x10" as 16). Only plain digits with an
// optional decimal point are a quantity; anything else is NaN ("enter a valid quantity").
export const PLAIN_QTY_RE = /^(?:\d+(?:\.\d*)?|\.\d+)$/;
export const parseStoreQty = (v) => {
  const t = String(v ?? "").trim();
  if (t !== "" && !PLAIN_QTY_RE.test(t)) return NaN;
  const n = Number(t);
  return t !== "" && Number.isFinite(n) && n > 0 ? Math.round(n * 10000) / 10000 : NaN;
};

// 2026-12-11 (PO audit 08 #11, numbers WP4) — money showed "₹932.2" on one screen and "₹2,879" on
// another for the same kind of number (toLocaleString("en-IN") prints 0–3 decimals). One format:
// whole rupees print with no decimals ("₹2,879"), anything else with exactly 2 ("₹932.20").
// Display only: the number itself is never rounded or changed. Missing / not a number → "—".
export const rupees = (v) => {
  if (v === null || v === undefined || v === "") return "—";
  const n = Number(v);
  if (!Number.isFinite(n)) return "—";
  const paise = Math.round(n * 100);
  const whole = paise % 100 === 0;
  return "₹" + (paise / 100).toLocaleString("en-IN", whole ? { maximumFractionDigits: 0 } : { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

// 2026-12-11 (numbers audit 10 #14) — a PO saved without a price adds ₹0 to a total. The total is
// unchanged; this note says how many such POs are inside it: " · 2 without price" ("" when none).
export const withoutPriceNote = (n, words = "without price") => {
  const c = Number(n) || 0;
  return c > 0 ? ` · ${c} ${words}` : "";
};

export const roundQty = (n) => Math.round((Number(n) || 0) * 10000) / 10000;

// 2026-12-07 (fix/ux-plurals, UX audit 06) — "1 BOM", "2 BOMs"; never "1 BOMs".
// countOf(1, "component") → "1 component"; countOf(3, "component") → "3 components";
// an irregular plural goes in the third argument: countOf(2, "entry", "entries").
// A missing or bad count (undefined, null, NaN) reads "0 BOMs", never "undefined BOMs".
export const countOf = (n, one, many = `${one}s`) => {
  const c = Number.isFinite(Number(n)) && n !== null ? Number(n) : 0;
  return `${c} ${c === 1 ? one : many}`;
};

export const recomputeStatus = (stock, min) =>
  stock <= 0                            ? "critical"
  : stock <= min && stock / min < 0.15 ? "critical"
  : stock <= min                        ? "warning"
  : "safe";

// Extract "₹" from "INR (₹)" or "$" from "USD ($)" etc.
export const getCurrSymbol = (currency) => {
  const m = (currency || "INR (₹)").match(/\(([^)]+)\)/);
  return m ? m[1] : "₹";
};

// perf/phone-2x (2026-12-05) — toLocaleDateString(locale, options) builds a new
// Intl formatter on every call (the top self-time JS function when Machine
// Tracker opens on a phone). One cached formatter with the same locale and
// options gives the identical string. Invalid dates and non-Date values keep
// the old path, so their output ("Invalid Date" / thrown TypeError) is unchanged.
const DATE_FMT = (() => {
  try { return new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", year: "numeric" }); } catch { return null; }
})();
export const fmtDate = (d) =>
  DATE_FMT && d instanceof Date && !Number.isNaN(d.getTime())
    ? DATE_FMT.format(d)
    : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

// User-drawn signature SVG text is rendered through an <img> data URI, never
// injected as markup: an <img> does not run scripts or load external
// resources, so an SVG stored by any user cannot execute in another user's
// session (the report is read by every department).
export const svgDataUri = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(svg || ""))}`;

export const parseDate = (str) => {
  if (!str) return new Date();
  // Month matched on its first three letters (utils/parseDate.js): en-IN
  // writes September as "Sept", which the old exact map read as January.
  const parsed = parseDisplayDate(str);
  if (parsed) return parsed;
  const [d, m, y] = str.split(" ");
  return new Date(+y, monthIndex(m) ?? 0, +d);
};

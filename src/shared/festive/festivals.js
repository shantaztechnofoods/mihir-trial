// src/shared/festive/festivals.js — festival decorations: WHEN they show (pure, no DOM, unit-tested).
//
// Owner 2026-12-10 17:46 / 17:49 IST: a light, premium festive layer on the Login page and the
// Dashboard header only — Christmas through December, Uttarayan through January.
// Add a festival = add one row below (month 1-12; a window may carry from/to hours, `to` is
// exclusive). The first matching greeting wins, so specific days sit above the month-long ones.
// The look lives in festiveArt.js (lazy chunk); this file decides only which theme and greeting.
import { localIsoDate } from "../../stores/localDate.js";

export const FESTIVALS = [
  // Owner 2026-12-27 20:22 IST: "CHRITSMUS KA HATA KAR UTRAYAN KA" — Christmas ends after 25 Dec;
  // the Uttarayan kite layer runs from 26 Dec through January.
  { id: "christmas", theme: "xmas", from: { m: 12, d: 1 },  to: { m: 12, d: 25, h: 24 } },
  { id: "uttarayan", theme: "kite", from: { m: 12, d: 26 }, to: { m: 12, d: 31, h: 24 } },
  { id: "uttarayan", theme: "kite", from: { m: 1, d: 1 },   to: { m: 1, d: 31, h: 24 } },
];

export const GREETINGS = [
  { id: "new-year",     from: { m: 12, d: 31, h: 18 }, to: { m: 12, d: 31, h: 24 }, text: (y) => `Happy New Year ${y + 1}`, icon: "spark" },
  { id: "new-year",     from: { m: 1,  d: 1 },         to: { m: 1,  d: 1,  h: 24 }, text: (y) => `Happy New Year ${y}`,     icon: "spark" },
  { id: "uttarayan",    from: { m: 1,  d: 13 },        to: { m: 1,  d: 15, h: 24 }, text: () => "Happy Uttarayan",           icon: "kite", highlight: true },
  { id: "republic-day", from: { m: 1,  d: 26 },        to: { m: 1,  d: 26, h: 24 }, text: () => "Happy Republic Day",        icon: "flag" },
  { id: "uttarayan",    from: { m: 12, d: 26 },        to: { m: 12, d: 31, h: 18 }, text: () => "Uttarayan is coming",       icon: "kite" },
  { id: "christmas",    from: { m: 12, d: 1 },         to: { m: 12, d: 25, h: 24 }, text: () => "Merry Christmas",           icon: "star" },
];

const key = (m, d, h = 0) => m * 10000 + d * 100 + h;
const inWindow = (w, dt) => {
  const [, mm, dd] = localIsoDate(dt).split("-").map(Number);   // the device's local calendar day
  const k = key(mm, dd, dt.getHours());
  return k >= key(w.from.m, w.from.d, w.from.h || 0) && k < key(w.to.m, w.to.d, w.to.h || 0);
};

// Settings → "Festival decorations: Auto / Off" (Super Admin). Anything but "off" is Auto.
export const festiveMode = (settings) => (settings && settings.festiveMode === "off" ? "off" : "auto");

// The festival for a local date, or null. { id, theme: "xmas"|"kite", greeting, icon, highlight }
export function activeFestival(date, mode = "auto") {
  if (mode === "off" || !(date instanceof Date) || isNaN(date.getTime())) return null;
  const f = FESTIVALS.find((w) => inWindow(w, date));
  if (!f) return null;
  const g = GREETINGS.find((w) => inWindow(w, date));
  return { id: f.id, theme: f.theme, greeting: g ? g.text(date.getFullYear()) : null, icon: g ? g.icon : null, highlight: !!(g && g.highlight) };
}

// Test date override (?festive-date=2026-12-24T10:00) — ONLY in a dev server or a local-mode
// build (VITE_USE_SUPABASE=false: offline dev and the e2e harness), never in production.
export const overrideAllowed = (env) => !!(env && (env.DEV === true || env.VITE_USE_SUPABASE === "false"));

// Everything the layer needs to decide, in one pure call.
//   now: Date · mode: "auto"|"off" · search: location.search · env: import.meta.env ·
//   webdriver: navigator.webdriver (browser test runs get no layer unless they ask for one
//   with the override, so every other browser suite stays exactly as before).
export function pickFestival({ now = new Date(), mode = "auto", search = "", env = {}, webdriver = false } = {}) {
  let date = now;
  let asked = false;
  if (overrideAllowed(env)) {
    try {
      const v = new URLSearchParams(search || "").get("festive-date");
      if (v) { const d = new Date(v.length <= 10 ? `${v}T10:00` : v); if (!isNaN(d.getTime())) { date = d; asked = true; } }
    } catch { /* no override */ }
  }
  if (webdriver && !asked) return null;
  return activeFestival(date, mode);
}

// Login runs before settings load: read the device's cached settings (same key as the store).
export function cachedFestiveMode() {
  try { return festiveMode(JSON.parse(localStorage.getItem("erp_settings") || "null")); } catch { return "auto"; }
}

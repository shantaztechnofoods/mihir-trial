// 2026-12-17 (feat/self-healing-errors) — the one place utils/ and realtime/ report a
// self-heal from. They may not import shared/ (layer rule, scripts/health-check), so
// src/main.jsx plugs shared/sentry.js reportSelfHeal in here at boot. Until then (and
// in tests) a report is a no-op.
let reporter = null;
/** Called once from src/main.jsx with shared/sentry.js reportSelfHeal. */
export function setSelfHealReporter(fn) { reporter = typeof fn === "function" ? fn : null; }
/** Report one automatic recovery (tagged self_heal=true by the reporter). Never throws. */
export function reportSelfHeal(kind, data, opts) {
  try { if (reporter) reporter(kind, data, opts); } catch { /* best effort */ }
}

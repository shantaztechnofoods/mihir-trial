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

// 2026-12-25 (fix/erp-hunt-a-1225, hunt A5) — when the self-heal has just decided to
// reload the page for a missing (stale) chunk, the same "Failed to fetch dynamically
// imported module" error still reached Sentry as a new issue although it was being
// fixed. utils/selfHeal.js marks the moment here; shared/sentry.js holds such an error
// for a short grace time and drops it when the page really reloaded (the reload ends
// this page, so nothing is sent). If the page is still here after the grace time, the
// reload failed and the error IS reported. Reporting only: the reload itself is unchanged.
let chunkReloadAt = 0;
/** Called by utils/selfHeal.js decideUpdateReload right when it says "reload". */
export function markChunkReloadScheduled(now = Date.now()) { chunkReloadAt = Number(now) || 0; }
/** When the last self-heal chunk reload was scheduled (0 = never on this page). */
export function chunkReloadScheduledAt() { return chunkReloadAt; }

// src/modules/settings/driveBackupPoll.js — when the Drive backup panel stops polling (2026-12-07, hunt: reports/settings).
// The panel polls the status every 8 s while a backup runs. A status read that FAILED
// (network blip, timeout) carries no runs, so it used to look like "nothing running" and
// stopped the polling — while the screen still held the old "Backing up…" state, with
// "Back up now" disabled until the page was reloaded. Only a successful read may stop it.
export const backupRunning = (runs) => (Array.isArray(runs) ? runs : []).some((x) => x && (x.status === "queued" || x.status === "running"));

export function shouldStopPolling(result, nowMs, watchUntilMs) {
  if (!result || !result.success) return false;      // failed read: keep polling, the screen is stale
  return !backupRunning(result.runs) && nowMs > watchUntilMs;
}

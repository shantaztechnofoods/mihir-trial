// src/modules/machine-tracker/cardTimerText.js — the words on the Active Builds card timer chip.
// 2026-12-17 11:15 IST (owner: "TO JITNI GALTI DIKH RAHI HE VO SAB THIK KAR DO ..."): the late chip read
// "2 days 23 h / 1 day · Late by 1 day 23 h", which was unclear. It now reads
// "Took 2 days 23 h · Target 1 day · 1 day 23 h late". Copy only: the same numbers (already formatted
// by formatDuration) and the same late / paused rule decided by the caller. Not late stays "<actual> / <target>".
// Tested by tests/cardTimerText.test.mjs and the e2e guard tests/e2e/mt-card-guards.mjs.
export function cardTimerText({ actual = "", target = "", over = "", late = false, paused = false } = {}) {
  const pause = paused ? " · paused" : "";
  if (late) return `Took ${actual} · Target ${target} · ${over} late${pause}`;
  return `${actual} / ${target}${pause}`;
}

// Time ring (Machine Tracker card, 2026-12-06, owner option A). UI-only and
// pure: turns the department timer the card already has (deptTimerOf → target
// minutes + machineDeptTimer result) into how much of the target is used and a
// colour tone. No new time maths — ringTimerInput() is the one place to change
// if the timer shape ever changes.

import { formatDuration } from "../../utils/handoverLogic.js";

// The one place that reads the timer shape. { target, t, level } is what
// deptTimerOf returns; t = machineDeptTimer(...) → { actualMinutes, isOverrun },
// level = the chip's own threshold (0 normal, 80 near limit, 100 late). The
// ring takes its colour from that same level, so ring and chip always agree.
export function ringTimerInput(timer, held) {
  const target = Number(timer && timer.target) || 0;
  const t = timer && timer.t;
  if (!t || !target) return null;
  const late = !!t.isOverrun;
  return { usedMinutes: Number(t.actualMinutes) || 0, target, late, level: late ? 100 : Number(timer.level) || 0, held: !!held };
}

// Percent of the target used, 0..100 for the ring (the label says "late").
export function ringPercent(usedMinutes, target) {
  if (!target || target <= 0) return 0;
  const p = (Math.max(0, Number(usedMinutes) || 0) / target) * 100;
  return Math.min(100, Math.max(0, p));
}

// Same thresholds as the chip (deptTimerOf level): normal → green, 80 % → amber,
// late → red + pulse; on hold → grey. No thresholds of its own.
export function ringTone(level, { late = false, held = false } = {}) {
  if (held) return "hold";
  if (late || Number(level) >= 100) return "late";
  if (Number(level) >= 80) return "wait";
  return "ok";
}

// 2026-12-07 (owner, Rule 1) — durations read with the one shared formatDuration
// (same text as the card); the ring's own "2d 5h" copy is gone.

export function ringState(input) {
  if (!input) return null;
  const { usedMinutes, target, late, level, held } = input;
  const percent = ringPercent(usedMinutes, target);
  const tone = ringTone(level, { late, held });
  const rounded = Math.round(late ? Math.max(100, (usedMinutes / target) * 100) : percent);
  const label = held
    ? `Time ring: on hold, ${rounded}% of the department target time used`
    : late
      ? `Time ring: late by ${formatDuration(usedMinutes - target)}, target ${formatDuration(target)}`
      : `Time ring: ${rounded}% of the department target time used, ${formatDuration(target - usedMinutes)} left`;
  return { percent: late ? 100 : percent, tone, label };
}

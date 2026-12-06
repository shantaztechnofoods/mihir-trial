// Time ring (Machine Tracker card, 2026-12-06, owner option A). UI-only and
// pure: turns the department timer the card already has (deptTimerOf → target
// minutes + computeOverrun result) into how much of the target is used and a
// colour tone. No new time maths — swap ringTimerInput() if the timer helper
// changes (e.g. machineDeptTimer / handoverClockStart from PR #402).

// The one place that reads the timer shape. { target, t } is what deptTimerOf
// returns; t = computeOverrun(...) → { actualMinutes, isOverrun, overrunMinutes }.
export function ringTimerInput(timer, held) {
  const target = Number(timer && timer.target) || 0;
  const t = timer && timer.t;
  if (!t || !target) return null;
  return { usedMinutes: Number(t.actualMinutes) || 0, target, late: !!t.isOverrun, held: !!held };
}

// Percent of the target used, 0..100 for the ring (the label says "late").
export function ringPercent(usedMinutes, target) {
  if (!target || target <= 0) return 0;
  const p = (Math.max(0, Number(usedMinutes) || 0) / target) * 100;
  return Math.min(100, Math.max(0, p));
}

// green < 60, orange 60-90, red >= 90, red + pulse when late, grey on hold.
export function ringTone(percent, { late = false, held = false } = {}) {
  if (held) return "hold";
  if (late) return "late";
  const p = Number(percent) || 0;
  if (p >= 90) return "bad";
  if (p >= 60) return "wait";
  return "ok";
}

const fmt = (min) => {
  const m = Math.max(0, Math.round(min));
  const d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60), r = m % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return r ? `${h}h ${r}m` : `${h}h`;
  return `${r}m`;
};

export function ringState(input) {
  if (!input) return null;
  const { usedMinutes, target, late, held } = input;
  const percent = ringPercent(usedMinutes, target);
  const tone = ringTone(percent, { late, held });
  const rounded = Math.round(late ? Math.max(100, (usedMinutes / target) * 100) : percent);
  const label = held
    ? `Time ring: on hold, ${rounded}% of the department target time used`
    : late
      ? `Time ring: late by ${fmt(usedMinutes - target)}, target ${fmt(target)}`
      : `Time ring: ${rounded}% of the department target time used, ${fmt(target - usedMinutes)} left`;
  return { percent: late ? 100 : percent, tone, label };
}

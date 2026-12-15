// 2026-12-16 — clock-safe e2e seeds. Pure helpers, no Playwright import (unit-tested in
// tests/e2eClock.test.mjs). Seeds run inside the browser, so they get these functions as
// source text: `${todayAgoMs.toString()}` inside a seed string.
//
// Why: a seed written as "an hour ago" lands on YESTERDAY when the suite runs between
// 00:00 and 01:00 local (IST on CI), so "Ready Today" / "Today you sent 1 machine forward"
// read "Yesterday" and the suites failed every night after midnight.

// `minutes` before nowMs, but never before the start of nowMs's local day (and never after
// nowMs). Keeps a "recent" seeded event inside "today" at any time of day.
export function todayAgoMs(minutes, nowMs = Date.now()) {
  const n = new Date(nowMs);
  const startOfDay = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime();
  return Math.min(nowMs, Math.max(nowMs - minutes * 60000, startOfDay));
}

// A fixed working-day instant for suites whose expectation needs N hours of open working
// time before "now" (Thursday 2026-12-10 16:00 IST: not a Tuesday weekly off, no holiday,
// and 16:00 minus 10 h is still Thursday). Pass to page.clock.install({ time }).
export const FIXED_WORKING_NOW = new Date("2026-12-10T16:00:00+05:30");

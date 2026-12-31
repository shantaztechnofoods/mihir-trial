// src/utils/ownerBrief.js — the "2-minute Owner Brief" card on the Dashboard (2026-12-10).
// Owner 2026-12-10 17:49: "do what you think should be done first". Super Admin / Admin only.
//
// Pure and read-only: every number comes from data already in app state, with the SAME
// definitions the existing Dashboard tiles, bell and Analytics use (their helpers are reused,
// nothing is re-defined):
//   1. Ready today      — readyAtOf() (utils/readyPopup.js) on the IST day, as the Production
//                         line's "Ready today" (dashboard/productionLine.js). Yesterday is computed
//                         from the same data, so this comparison is exact.
//   2. Late now         — productionOverview().delayed (dashboard/dashboardStats.js), the Dashboard
//                         "Delayed machines" tile. Worst department = most late machines there
//                         (tie: the larger total overrun, machineDeptTimer as on the delayed list).
//   3. Critical / Low   — item status "critical" + "warning", the Critical Stock tile's numbers
//                         (owner rule 40: recomputeStatus decides the status, not this file).
//   4. Open POs         — not received and not rejected (the Open PO Value tile): waiting for
//                         approval or for receipt. ₹ = poAmount() of those POs.
//   5. ₹ received       — received POs by their receivedDate (IST), this week (Mon → today) vs the
//                         SAME days of last week (last Mon → the same weekday). 2026-12-11 (owner
//                         11:47, numbers audit #4): last week used to run Mon → Sun, so on a Monday
//                         1 day was compared with 7 and the line nearly always showed "down". Rejected / cancelled POs are never money (isCountedPO,
//                         Analytics). A short receipt counts only what arrived (line receivedQty).
// Lines 2-4 are "now" numbers: the history to rebuild yesterday's value does not exist, so their
// "vs yesterday" is the value this login last saw yesterday on this device (a small snapshot in
// localStorage, see rememberBriefSnapshot). No snapshot → the change shows "—". Never invented.
// utils/ may not import screen code (layer rule, scripts/health-check.mjs), so the two module helpers
// are handed in by the Dashboard: `productionOverview` (dashboard/dashboardStats.js) and
// `isCountedPO` + `poAmount` (analytics/poAnalytics.js). Without them their lines show "—".
import { readyAtOf, isReadyMachine } from "./readyPopup.js";
import { isReadyNow } from "./readyRule.js";   // 2026-12-24 (leftovers 3): the ONE Ready rule
import { readDeptWorkflowSettings, machineDeptTimer, localDateKey } from "./handoverLogic.js";
import { toIstIsoDate } from "./vendorOnTime.js";
import { ownerDeptResolver } from "./ownerDept.js";   // 2026-12-31 (owner 10:13, rule 53): the one owner-department rule

const DAY_MS = 24 * 60 * 60 * 1000;
const list = (v) => (Array.isArray(v) ? v.filter(Boolean) : null);

// "2026-12-10" ± n days → "2026-12-09" (pure date arithmetic, no time zone involved).
export function shiftDayKey(key, n) {
  const t = Date.parse(`${key}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  const d = new Date(t + n * DAY_MS), pad = (x) => String(x).padStart(2, "0");
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;   // UTC parts of a UTC midnight: no zone shift
}
// Monday of the IST week that holds `key` ("YYYY-MM-DD").
export function weekStartKey(key) {
  const t = Date.parse(`${key}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  const dow = new Date(t).getUTCDay();          // 0 = Sunday
  return shiftDayKey(key, -((dow + 6) % 7));
}

// Change between two numbers: { dir: "up" | "down" | "flat", n } or null when either is unknown.
export function briefDelta(now, before) {
  if (now == null || before == null || !Number.isFinite(Number(now)) || !Number.isFinite(Number(before))) return null;
  const d = Math.round((Number(now) - Number(before)) * 100) / 100;
  return { dir: d > 0 ? "up" : d < 0 ? "down" : "flat", n: Math.abs(d) };
}

// 1. Machines made Ready on an IST day.
export function readyOnDay(machineLog, dayKey) {
  let n = 0;
  for (const m of machineLog) {
    if (!isReadyMachine(m)) continue;
    const at = readyAtOf(m);
    if (at != null && localDateKey(at) === dayKey) n += 1;
  }
  return n;
}

// 1b. 2026-12-24 (owner 10:07, leftovers 3): the Owner Brief's "machines made Ready today" uses the Dashboard's
// "ready today" rule — became Ready that day AND still Ready (utils/readyRule.js isReadyNow: not dispatched), so a
// machine dispatched today is no longer counted. readyOnDay above is kept unchanged for the 7-day history line.
export function readyNowOnDay(machineLog, dayKey) {
  let n = 0;
  for (const m of machineLog) {
    if (!isReadyNow(m)) continue;
    const at = readyAtOf(m);
    if (at != null && localDateKey(at) === dayKey) n += 1;
  }
  return n;
}

// 2. Late machines now + the worst department.
export function lateNow({ machineLog, handovers, pendingHandoverItems, settings, now, isOpenJob, productionOverview }) {
  const { delayed } = productionOverview({ machineLog, handovers, pendingHandoverItems, settings, now, isOpenJob });
  const wf = readDeptWorkflowSettings(settings || {});
  const byDept = new Map();
  const ownerOf = ownerDeptResolver(handovers);   // 2026-12-31 (rule 53): the worst department is the OWNER department
  for (const m of delayed) {
    const dept = ownerOf(m);
    const cfg = (m.deptDurations && m.deptDurations[dept]) || (wf.dept_durations || {})[dept];
    const over = machineDeptTimer(m, (cfg && cfg.minutes) || 0, now).overrunMinutes || 0;
    const row = byDept.get(dept) || { dept, count: 0, overrun: 0 };
    row.count += 1; row.overrun += over;
    byDept.set(dept, row);
  }
  const worst = [...byDept.values()].sort((a, b) => b.count - a.count || b.overrun - a.overrun || String(a.dept).localeCompare(String(b.dept)))[0] || null;
  return { count: delayed.length, worstDept: worst ? worst.dept : null, worstCount: worst ? worst.count : 0 };
}

// 3. Critical + Low items (status set by the stock engine).
export function stockAlerts(items) {
  let critical = 0, low = 0;
  for (const cat of Object.values(items || {})) {
    for (const i of Array.isArray(cat) ? cat : []) {
      if (!i) continue;
      if (i.status === "critical") critical += 1;
      else if (i.status === "warning") low += 1;
    }
  }
  return { count: critical + low, critical, low };
}

// 4. POs waiting for approval or receipt (= open: not received, not rejected / cancelled).
export function openPOs(pos, { isCountedPO, poAmount }) {
  const open = pos.filter((p) => isCountedPO(p) && String(p.status || "").toLowerCase() !== "received");
  const amount = open.reduce((s, p) => s + poAmount(p), 0);
  // 2026-12-11 (numbers audit 10 #14) — how many of these POs have no price (they add ₹0); display note only.
  const unpriced = open.filter((p) => !(poAmount(p) > 0)).length;
  return { count: open.length, amount: Math.round(amount * 100) / 100, unpriced };
}

// What a received PO brought in, in ₹. Lines with receivedQty (short receipt) count only what
// arrived, as a share of the PO amount (tax stays in proportion); otherwise the whole amount.
export function receivedValue(p, poAmount) {
  const amt = poAmount(p);
  const lines = Array.isArray(p?.lineItems) ? p.lineItems.filter(Boolean) : [];
  if (!lines.some((li) => li.receivedQty != null)) return amt;
  let ordered = 0, got = 0;
  for (const li of lines) {
    const rate = Number(li.rate) || 0, qty = Number(li.qty) || 0;
    const rq = li.receivedQty == null ? qty : Math.min(qty, Math.max(0, Number(li.receivedQty) || 0));
    ordered += qty * rate; got += rq * rate;
  }
  return ordered > 0 ? amt * (got / ordered) : amt;
}

// 5. ₹ received (purchase) between two IST day keys, inclusive.
export function receivedBetween(pos, fromKey, toKey, { isCountedPO, poAmount }) {
  let sum = 0;
  for (const p of pos) {
    // A partly received PO (owner yes 2026-12-11) counts what has arrived so far (receivedValue uses li.receivedQty).
    const st = String(p.status || "").toLowerCase();
    if (!isCountedPO(p) || (st !== "received" && st !== "partial")) continue;
    const day = toIstIsoDate(p.receivedDate);
    if (!day || day < fromKey || day > toKey) continue;
    sum += receivedValue(p, poAmount);
  }
  return Math.round(sum * 100) / 100;
}

// 2026-12-11 (numbers audit 10 #14) — received / part-received POs in the same span as
// receivedBetween that have no price (they add ₹0 to "Received this week"). Display note only.
export function unpricedReceivedBetween(pos, fromKey, toKey, { isCountedPO, poAmount }) {
  let n = 0;
  for (const p of pos) {
    const st = String(p.status || "").toLowerCase();
    if (!isCountedPO(p) || (st !== "received" && st !== "partial")) continue;
    const day = toIstIsoDate(p.receivedDate);
    if (!day || day < fromKey || day > toKey) continue;
    if (!(poAmount(p) > 0)) n += 1;
  }
  return n;
}

// The whole card. `yesterday` = the snapshot this login saved yesterday (or null).
// A list that is not loaded (not an array) gives null → the card shows "—".
export function computeOwnerBrief({ items, pos, machineLog, handovers, pendingHandoverItems, settings, now = Date.now(), isOpenJob = Boolean, yesterday = null, productionOverview = null, isCountedPO = null, poAmount = null } = {}) {
  const today = localDateKey(now);
  const yKey = shiftDayKey(today, -1);
  const machines = list(machineLog), poList = list(pos);
  const snap = yesterday && typeof yesterday === "object" ? yesterday : {};

  const readyToday = machines ? readyNowOnDay(machines, today) : null;   // 2026-12-24 (leftovers 3): Dashboard "ready today" rule
  const readyYesterday = machines ? readyNowOnDay(machines, yKey) : null;

  const late = machines && typeof productionOverview === "function"
    ? lateNow({ machineLog: machines, handovers: list(handovers) || [], pendingHandoverItems: list(pendingHandoverItems) || [], settings, now, isOpenJob, productionOverview }) : null;
  const poFns = typeof isCountedPO === "function" && typeof poAmount === "function" ? { isCountedPO, poAmount } : null;
  const stock = items && typeof items === "object" ? stockAlerts(items) : null;
  const open = poList && poFns ? openPOs(poList, poFns) : null;

  const wk = weekStartKey(today);
  const lastWkStart = shiftDayKey(wk, -7), lastWkEnd = shiftDayKey(today, -7);   // same span: Mon → same weekday
  const thisWeek = poList && poFns ? receivedBetween(poList, wk, today, poFns) : null;
  const lastWeek = poList && poFns ? receivedBetween(poList, lastWkStart, lastWkEnd, poFns) : null;
  const thisWeekUnpriced = poList && poFns ? unpricedReceivedBetween(poList, wk, today, poFns) : 0;

  const num = (k) => (Number.isFinite(Number(snap[k])) && snap[k] !== null && snap[k] !== "" ? Number(snap[k]) : null);
  return {
    today, yesterdayKey: yKey,
    ready:    { value: readyToday, prev: readyYesterday, delta: briefDelta(readyToday, readyYesterday) },
    late:     { value: late ? late.count : null, worstDept: late ? late.worstDept : null, worstCount: late ? late.worstCount : 0,
                prev: num("late"), delta: briefDelta(late ? late.count : null, num("late")) },
    stock:    { value: stock ? stock.count : null, critical: stock ? stock.critical : null, low: stock ? stock.low : null,
                prev: num("stock"), delta: briefDelta(stock ? stock.count : null, num("stock")) },
    pos:      { value: open ? open.count : null, amount: open ? open.amount : null, unpriced: open ? open.unpriced : 0,
                prev: num("pos"), delta: briefDelta(open ? open.count : null, num("pos")) },
    received: { value: thisWeek, prev: lastWeek, delta: briefDelta(thisWeek, lastWeek), weekStart: wk, lastWeekEnd: lastWkEnd, unpriced: thisWeekUnpriced },
  };
}

// The "now" numbers worth remembering for tomorrow's comparison.
export function briefSnapshot(brief) {
  const out = {};
  if (brief?.late?.value != null) out.late = brief.late.value;
  if (brief?.stock?.value != null) out.stock = brief.stock.value;
  if (brief?.pos?.value != null) { out.pos = brief.pos.value; out.posAmount = brief.pos.amount; }
  return out;
}

// localStorage: { "YYYY-MM-DD": snapshot } per login, newest 3 days kept. Per-viewer convenience:
// losing it only turns the comparison into "—". Every access is wrapped in try/catch.
export const BRIEF_SNAP_PREFIX = "erp_owner_brief_snap_";
export const BRIEF_COLLAPSED_PREFIX = "erp_owner_brief_collapsed_";
const snapKey = (uid) => `${BRIEF_SNAP_PREFIX}${uid || "anon"}`;

export function readBriefSnapshots(uid, storage = globalThis.localStorage) {
  try {
    const raw = storage && storage.getItem(snapKey(uid));
    const v = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}
export function mergeBriefSnapshot(store, dayKey, snap) {
  const next = { ...(store && typeof store === "object" ? store : {}), [dayKey]: snap };
  const keep = Object.keys(next).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).sort().slice(-3);
  return Object.fromEntries(keep.map((k) => [k, next[k]]));
}
export function rememberBriefSnapshot(uid, dayKey, snap, storage = globalThis.localStorage) {
  try {
    const next = mergeBriefSnapshot(readBriefSnapshots(uid, storage), dayKey, snap);
    storage && storage.setItem(snapKey(uid), JSON.stringify(next));
    return true;
  } catch { return false; }
}
export function readBriefCollapsed(uid, storage = globalThis.localStorage) {
  try { return !!storage && storage.getItem(`${BRIEF_COLLAPSED_PREFIX}${uid || "anon"}`) === "1"; } catch { return false; }
}
export function writeBriefCollapsed(uid, collapsed, storage = globalThis.localStorage) {
  try { storage && storage.setItem(`${BRIEF_COLLAPSED_PREFIX}${uid || "anon"}`, collapsed ? "1" : "0"); return true; } catch { return false; }
}

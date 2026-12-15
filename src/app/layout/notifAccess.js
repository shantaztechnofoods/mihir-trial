// src/app/layout/notifAccess.js — bell + search access rules (2026-12-06, dashboard/bell audit).
// Pure helpers, unit-tested in tests/dashboardBell.test.mjs. No React, no DOM.
import { istIsoDate } from "../../stores/localDate.js";
//   * each notification type opens one page; a login only sees the notifications
//     whose page it may open (canOpenPage), and the badge counts the same list;
//   * dismissed notification ids are kept per user in localStorage, so a reload
//     does not bring them back (storage errors are swallowed: private mode etc.).

export const NOTIF_NAV = Object.freeze({
  machine_waiting: "machines",
  dept_called:     "machines",   // 2026-12-14 (owner 11:57) — a department was called (Report Issue)
  part_arrived:    "machines",   // 2026-12-14 (owner 17:58) — a part owed to a machine is in stock: collect from Store
  parts_arrived_issue: "pending", // 2026-12-16 — a Stores-owed part is in stock: Issue now (Pending Stock; store keeper has no Machine Tracker)
  critical:        "inventory",
  warning:         "inventory",
  approval:        "pipeline",
  followup:        "pipeline",
  pending_alert:   "pending",
  machine_ready:   "machines",
  backup_stale:    "settings",   // 2026-12-11 — Super Admin: no database backup in 26 h
});

export const notifPage = (type) => NOTIF_NAV[type] || "dashboard";

// Notifications this login may act on. canOpen missing → nothing is hidden.
export function visibleNotifications(list, canOpen) {
  const arr = Array.isArray(list) ? list : [];
  if (typeof canOpen !== "function") return arr;
  return arr.filter((n) => n && canOpen(notifPage(n.type)));
}

// What the bell badge counts: visible and not dismissed.
export function activeNotifications(list, canOpen, dismissed) {
  const d = dismissed instanceof Set ? dismissed : new Set();
  return visibleNotifications(list, canOpen).filter((n) => !d.has(n.id));
}

// Low-stock bell ids carry the alert's condition (2026-12-06, review "more"):
// the stock level and the IST day. Dismissing "Critical: Bearing 6204" hides
// only that exact alert; when the stock changes, or on the next day, the id is
// new and the alert comes back. Old ids simply fall off the DISMISSED_MAX list.
export function stockAlertId(kind, item, nowMs = Date.now()) {
  const code = item && item.code != null ? String(item.code) : "";
  const stock = Number(item && item.stock);
  return `${kind}-${code}@${Number.isFinite(stock) ? stock : "?"}@${istIsoDate(nowMs)}`;
}

// 2026-12-07 (regression hunt 08, items 1-2) — ids that change with content, so a
// dismissal hides only what the user saw. Pending Materials: count + a short hash
// of every pending row (id and quantity), so a new or changed pending row brings
// the alert back. Follow-Up Due: the follow-up id + its next date, so the alert
// returns when the follow-up is due again.
const shortHash = (str) => {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
  return h.toString(36);
};
export function pendingAlertId(pending) {
  const rows = (Array.isArray(pending) ? pending : []).filter(Boolean)
    .map((p) => `${p.id ?? ""}:${p.bomKey ?? ""}:${p.itemCode ?? p.code ?? ""}:${Number(p.pendingQty ?? p.qty) || 0}`)
    .sort();
  return `pending_alert-${rows.length}-${shortHash(rows.join("|"))}`;
}
export function followUpAlertId(f) {
  return `followup-${f && f.id != null ? f.id : ""}@${(f && f.nextFollowUp) || ""}`;
}

export const DISMISSED_MAX = 500;

// 2026-12-07 (regression hunt 08, item 5) — low-stock ids end in "@<IST day>" and
// can never show again after that day, so they are dropped first; if the list is
// still too long, older low-stock ids go before any other dismissal, so daily
// "Clear all" can no longer push out dismissed approval / Machine Ready alerts.
const STOCK_ID = /^(critical|warning)-.*@(\d{4}-\d{2}-\d{2})$/;
export function pruneDismissed(ids, nowMs = Date.now()) {
  const today = istIsoDate(nowMs);
  let arr = (Array.isArray(ids) ? ids : []).filter((x) => {
    if (typeof x !== "string") return false;
    const m = STOCK_ID.exec(x);
    return !m || m[2] >= today;
  });
  let excess = arr.length - DISMISSED_MAX;
  if (excess > 0) {
    arr = arr.filter((x) => !(excess > 0 && STOCK_ID.test(x) && excess-- > 0));
  }
  return arr.slice(-DISMISSED_MAX);
}
export const dismissedKey = (userId) => `erp_notif_dismissed_${userId}`;

const store = (s) => s || (typeof localStorage !== "undefined" ? localStorage : null);

export function loadDismissed(userId, storage) {
  if (!userId) return new Set();
  try {
    const st = store(storage);
    const raw = st && st.getItem(dismissedKey(userId));
    const arr = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === "string") : []);
  } catch { return new Set(); }
}

export function saveDismissed(userId, set, storage, nowMs = Date.now()) {
  if (!userId) return;
  try {
    const st = store(storage);
    if (!st) return;
    const arr = pruneDismissed([...(set instanceof Set ? set : [])], nowMs);
    st.setItem(dismissedKey(userId), JSON.stringify(arr));
  } catch { /* storage full / blocked — the in-memory set still works */ }
}

// Search result types → the page each opens.
export const SEARCH_NAV = Object.freeze({ item: "inventory", po: "pipeline", vendor: "vendors", machine: "machines" });
export function searchTypeAllowed(type, canOpen) {
  return typeof canOpen !== "function" || !!canOpen(SEARCH_NAV[type]);
}

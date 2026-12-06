// src/app/layout/notifAccess.js — bell + search access rules (2026-12-06, dashboard/bell audit).
// Pure helpers, unit-tested in tests/dashboardBell.test.mjs. No React, no DOM.
import { istIsoDate } from "../../stores/localDate.js";
//   * each notification type opens one page; a login only sees the notifications
//     whose page it may open (canOpenPage), and the badge counts the same list;
//   * dismissed notification ids are kept per user in localStorage, so a reload
//     does not bring them back (storage errors are swallowed: private mode etc.).

export const NOTIF_NAV = Object.freeze({
  machine_waiting: "machines",
  critical:        "inventory",
  warning:         "inventory",
  approval:        "pipeline",
  followup:        "pipeline",
  pending_alert:   "pending",
  machine_ready:   "machines",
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

export const DISMISSED_MAX = 500;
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

export function saveDismissed(userId, set, storage) {
  if (!userId) return;
  try {
    const st = store(storage);
    if (!st) return;
    const arr = [...(set instanceof Set ? set : [])].filter((x) => typeof x === "string").slice(-DISMISSED_MAX);
    st.setItem(dismissedKey(userId), JSON.stringify(arr));
  } catch { /* storage full / blocked — the in-memory set still works */ }
}

// Search result types → the page each opens.
export const SEARCH_NAV = Object.freeze({ item: "inventory", po: "pipeline", vendor: "vendors", machine: "machines" });
export function searchTypeAllowed(type, canOpen) {
  return typeof canOpen !== "function" || !!canOpen(SEARCH_NAV[type]);
}

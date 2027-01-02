// src/app/landingHint.js — perf/login-fast-0102. After Sign In the first page's code used to download only once
// the account had loaded (a second wait). The login form now starts that download while the password is being
// checked. Which page? The one this login landed on last time on this device (a role without the Dashboard lands
// on its first allowed page), else the page remembered for this tab (openPageMemory.js), else the Dashboard.
// Only a guess for a code download: permissions are still applied by App.jsx exactly as before.
// localStorage, small (last 30 logins), every read / write in try/catch (private mode → Dashboard).
import { readOpenPage } from "./openPageMemory.js";

export const LANDING_HINT_KEY = "erp_landing_hint";
const MAX_ENTRIES = 30;
const ls = () => { try { return typeof window !== "undefined" ? window.localStorage : null; } catch { return null; } };
const norm = (v) => String(v == null ? "" : v).trim().toLowerCase();

function readMap(s) {
  try {
    const raw = s && s.getItem(LANDING_HINT_KEY);
    const v = raw ? JSON.parse(raw) : null;
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

/** Remember the page a login landed on (by username and by user id). */
export function writeLandingHint({ username, uid, page }, s = ls()) {
  try {
    if (!s || typeof page !== "string" || !page) return;
    const map = readMap(s);
    const keys = [username ? `u:${norm(username)}` : null, uid != null ? `i:${String(uid)}` : null].filter(Boolean);
    if (!keys.length) return;
    for (const k of keys) { delete map[k]; map[k] = page; }   // re-insert = most recent last
    const entries = Object.entries(map);
    const trimmed = Object.fromEntries(entries.slice(Math.max(0, entries.length - MAX_ENTRIES)));
    s.setItem(LANDING_HINT_KEY, JSON.stringify(trimmed));
  } catch { /* storage blocked: nothing remembered */ }
}

/** The page whose code to warm for this login. validIds: the page ids the app knows. */
export function landingGuess({ username, uid, validIds = [] } = {}, s = ls(), tabStore) {
  const ok = (p) => typeof p === "string" && (!validIds.length || validIds.includes(p));
  const open = readOpenPage(validIds, tabStore);
  if (open && uid != null && open.uid != null && String(open.uid) === String(uid) && ok(open.page)) return open.page;
  const map = readMap(s);
  if (uid != null && ok(map[`i:${String(uid)}`])) return map[`i:${String(uid)}`];
  if (username && ok(map[`u:${norm(username)}`])) return map[`u:${norm(username)}`];
  return "dashboard";
}

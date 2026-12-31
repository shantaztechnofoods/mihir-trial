// src/app/openPageMemory.js — 2026-12-31 (bug hunt F, owner 15:08): a refresh used to throw everyone back to the
// Dashboard, losing the page they were working on. The open page is remembered for THIS browser tab's session
// (sessionStorage, never localStorage: a new tab or a closed browser starts on the Dashboard as before), per user:
// another login on the same tab starts on the Dashboard. Every read / write is in try/catch (blocked storage,
// private mode) and falls back to the Dashboard. Permissions are still applied by App.jsx: a remembered page the
// user may not open is replaced by the first page they may open, exactly as for any other page. Pure helpers.
import { sameId } from "../utils/sameId.js";

export const OPEN_PAGE_KEY = "erp_open_page";
const DEFAULT_PAGE = "dashboard";

const store = () => { try { return typeof window !== "undefined" ? window.sessionStorage : null; } catch { return null; } };

/** The remembered { uid, page } or null. validIds: the nav page ids (anything else is ignored). */
export function readOpenPage(validIds = [], s = store()) {
  try {
    const raw = s && s.getItem(OPEN_PAGE_KEY);
    if (!raw) return null;
    const v = JSON.parse(raw);
    if (!v || typeof v.page !== "string" || !validIds.includes(v.page)) return null;
    return { uid: v.uid == null ? null : String(v.uid), page: v.page };
  } catch { return null; }
}

/** The page to open on first render: the remembered page, else the Dashboard. */
export function initialOpenPage(validIds = [], s = store()) {
  const v = readOpenPage(validIds, s);
  return v ? v.page : DEFAULT_PAGE;
}

/** True when the remembered page belongs to another user (then App.jsx opens the Dashboard). */
export function rememberedForOtherUser(uid, validIds = [], s = store()) {
  const v = readOpenPage(validIds, s);
  return !!(v && uid != null && v.uid != null && !sameId(v.uid, uid));
}

export function writeOpenPage(uid, page, s = store()) {
  try { if (s && uid != null && typeof page === "string" && page) s.setItem(OPEN_PAGE_KEY, JSON.stringify({ uid: String(uid), page })); } catch { /* storage blocked: nothing remembered */ }
}

/** True when the remembered page belongs to this user (then App.jsx reopens it after sign-in). */
export function rememberedFor(uid, page, validIds = [], s = store()) {
  const v = readOpenPage(validIds, s);
  return !!(v && v.page === page && sameId(v.uid, uid));
}

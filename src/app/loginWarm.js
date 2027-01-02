// src/app/loginWarm.js — perf/login-fast-0102. One tiny on-demand chunk for the Sign In / app-reopen warm-up
// (early table read + landing-page code), so the App chunk stays inside its size budget
// (owner 2026-12-17 16:32: "the ERP must never get slower"). If this chunk cannot load, App.jsx simply reads
// the tables after the account check exactly as before, and pages load on open as before.
import { onSessionTokenReady } from "../auth/loginPipeline.js";
import { isSupabaseEnabled } from "../config/env.js";
import { startEarlyHydration, dropEarlyHydration } from "./earlyHydration.js";
import { landingGuess, writeLandingHint } from "./landingHint.js";
export { takeEarlyHydration } from "./earlyHydration.js";

let cfg = null;   // { hydrate, prefetch, validIds } from App.jsx

/** Warm the code of the page this login is likely to land on ({ username } on Sign In, { uid } on reopen). */
export function warmLanding(who) {
  try { if (cfg) cfg.prefetch(landingGuess({ ...who, validIds: cfg.validIds })); } catch { /* only a warm-up */ }
}

/** App.jsx: as soon as AuthContext has a JWT, start the table read (used only for the accepted user) + warm the page. */
export function startLoginWarm(hydrate, prefetch, validIds) {
  cfg = { hydrate, prefetch, validIds };
  onSessionTokenReady((uid) => {
    if (!isSupabaseEnabled()) return;
    startEarlyHydration(uid, cfg.hydrate);
    warmLanding({ uid });
  }, dropEarlyHydration);
}

const noted = new Set();
/** App.jsx, once the first page a login may open is on screen: remember it (once per user per page load). */
export function noteLanding(user, page) {
  const id = user && user.id != null ? String(user.id) : "";
  if (!id || noted.has(id)) return;
  noted.add(id);
  writeLandingHint({ username: user.username, uid: user.id, page });
}

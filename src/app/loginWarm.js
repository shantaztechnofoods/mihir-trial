// src/app/loginWarm.js — perf/login-fast-0102. One tiny on-demand chunk for the Sign In / app-reopen warm-up
// (early table read + landing-page code), so the App chunk stays inside its size budget
// (owner 2026-12-17 16:32: "the ERP must never get slower"). If this chunk cannot load, App.jsx simply reads
// the tables after the account check exactly as before, and pages load on open as before.
import { onSessionTokenReady, onSigningIn } from "../auth/loginPipeline.js";
import { isSupabaseEnabled } from "../config/env.js";
import { startEarlyHydration, dropEarlyHydration, takeEarlyHydration as takeEarly } from "./earlyHydration.js";
import { landingGuess, writeLandingHint } from "./landingHint.js";
import { readOpenPage } from "./openPageMemory.js";
import { sameId } from "../utils/sameId.js";

let cfg = null;   // { hydrate, prefetch, validIds } from App.jsx
let signInName = "";   // the username typed on this Sign In (for the landing hint)

/** Warm the code of the page this login is likely to land on ({ username } on Sign In, { uid } on reopen). */
export function warmLanding(who) {
  if (who && who.username) signInName = String(who.username);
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
  onSigningIn((username) => warmLanding({ username }));
}

const noted = new Set();
/** App.jsx hydration effect, for the user AuthContext accepted: hand over the early table read (or null) and, a
 *  moment later, remember the page this login landed on (App.jsx writes it to openPageMemory after applying
 *  permissions), so the next Sign In on this device warms that page's code. Once per user per page load. */
export function takeEarlyHydration(uid) {
  const early = takeEarly(uid);
  const id = uid != null ? String(uid) : "";
  if (id && !noted.has(id)) {
    noted.add(id);
    const name = signInName;
    setTimeout(() => {
      try {
        const open = cfg && readOpenPage(cfg.validIds);
        if (open && sameId(open.uid, id)) writeLandingHint({ username: name || null, uid: id, page: open.page });
      } catch { /* only a warm-up hint */ }
    }, 1500);
  }
  return early;
}

/** App.jsx hydration effect (currentUser.id = the user AuthContext accepted): the read started with the JWT when it
 *  is this user's and fresh, else a new read exactly as before. */
export const readTables = (uid) => takeEarlyHydration(uid) || cfg.hydrate();

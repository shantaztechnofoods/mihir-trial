// src/app/earlyHydration.js — perf/login-fast-0102. The 16-table read that fills every page used to start only
// after AuthContext had loaded the profile + roles (one more Sydney round-trip in series). It now starts the moment
// the JWT exists (src/auth/loginPipeline.js sessionTokenReady) and runs beside the profile + roles check.
// One-shot cache: App.jsx's hydration effect TAKES the promise only for the user AuthContext accepted
// (currentUser.id) and only while it is fresh; anything else is dropped and read again exactly as before.
import { EARLY_DATA_MAX_AGE_MS } from "../auth/loginPipeline.js";
import { sameId } from "../utils/sameId.js";

let early = null;   // { uid, promise, at }

/** Start the reads for uid (no-op if a fresh read for the same uid is already running). */
export function startEarlyHydration(uid, run, now = Date.now()) {
  if (!uid || typeof run !== "function") return;
  const id = String(uid);
  if (early && sameId(early.uid, id) && now - early.at < EARLY_DATA_MAX_AGE_MS) return;
  let promise;
  try { promise = Promise.resolve(run()); } catch (e) { promise = Promise.reject(e); }
  early = { uid: id, promise, at: now };
  // A failed read is never reused: the next start / the hydration effect reads again. No unhandled rejection here.
  promise.catch(() => { if (early && early.promise === promise) early = null; });
}

/** The running read for uid, or null (other user / too old / none). Always clears the cache. */
export function takeEarlyHydration(uid, now = Date.now()) {
  const e = early;
  early = null;
  if (!e || !sameId(e.uid, uid) || now - e.at >= EARLY_DATA_MAX_AGE_MS) return null;
  return e.promise;
}

export function dropEarlyHydration() { early = null; }

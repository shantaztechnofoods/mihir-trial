// fix/idle-logout-1231 (watcher round 1, data safety) — while supabase-js has
// dropped the session and AuthContext is reconnecting it, a database / storage /
// Edge Function request would go out WITHOUT the worker's login (anon key): RLS
// refuses a write (or a read comes back empty) and the save would only stay in
// this browser. The gate makes those requests WAIT until the session is back and
// then sends them with the fresh login. Auth requests (/auth/v1) never wait, so
// the refresh itself can run. Loaded on demand (via sessionRecovery.js); the
// entry only has the tiny `sessionHold` switch in client.js. Pure: unit-tested in
// tests/idleLogout.test.mjs.

export const GATE_MAX_WAIT_MS = 10 * 60 * 1000;
export const GATE_WAIT_MSG = "Not saved — still reconnecting to the server. Your work is safe on this page; try again in a moment.";

export function createSessionGate() {
  let closed = false;
  let waiters = [];
  const settle = (err) => {
    const list = waiters;
    waiters = [];
    for (const w of list) { clearTimeout(w.t); err ? w.reject(err) : w.resolve(); }
  };
  return {
    isClosed: () => closed,
    close() { closed = true; },
    /** The session is back: every waiting request goes out now. */
    open() { closed = false; settle(null); },
    /** The session is gone for good: waiting requests fail (nothing is sent without a login). */
    fail(message) { closed = false; settle(new Error(message || GATE_WAIT_MSG)); },
    wait(maxMs = GATE_MAX_WAIT_MS) {
      if (!closed) return Promise.resolve();
      return new Promise((resolve, reject) => {
        const w = { resolve, reject, t: null };
        w.t = setTimeout(() => { waiters = waiters.filter((x) => x !== w); reject(new Error(GATE_WAIT_MSG)); }, maxMs);
        waiters.push(w);
      });
    },
    waiting: () => waiters.length,
  };
}

/** One gate per tab (lives in the on-demand chunk; client.js only holds `sessionHold`). */
export const sessionGate = createSessionGate();

export const RECONNECTING_MSG = "Reconnecting… your work is safe — don't close this page";

const DATA_URL = /\/(rest|storage|functions|graphql)\/v1\//;
/** Data requests (database, storage, Edge Functions) wait; auth requests never do. */
export const isDataRequest = (input) => DATA_URL.test(typeof input === "string" ? input : String((input && input.url) || input || ""));

/**
 * Hold one data request until the gate opens, then return [input, init] with the
 * fresh access token. Throws (the request is NOT sent) when no login came back.
 */
export async function holdRequest(gate, input, init = {}, getToken = async () => null) {
  await gate.wait();
  let token = null;
  try { token = await getToken(); } catch { token = null; }
  if (!token) throw new Error(GATE_WAIT_MSG);   // never send a save without the login
  const headers = new Headers((init && init.headers) || (input && input.headers) || undefined);
  headers.set("Authorization", `Bearer ${token}`);
  return [input, { ...init, headers }];
}

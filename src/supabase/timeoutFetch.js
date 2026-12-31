// 2026-12-06 (weak-wifi safety) — a request timeout for every Supabase call.
// On weak factory wifi a request can hang forever: the popup stays "Saving…",
// `busy` never resets and the worker cannot retry. Wrapping the client's
// `global.fetch` turns a hung request into an ordinary error after a limit.
// Pure (no React, no env) so it is unit-tested in node.

export const REQUEST_TIMEOUT_MS = 20000;          // database / auth calls
export const UPLOAD_TIMEOUT_MS = 120000;          // file uploads (photos, PDFs)
export const FUNCTION_TIMEOUT_MS = 60000;         // Edge Functions (AI Assistant)
export const TIMEOUT_MESSAGE = "The server did not answer in time — check the connection and try again.";

const urlOf = (input) => {
  if (typeof input === "string") return input;
  if (input && typeof input.url === "string") return input.url;
  return String(input || "");
};

// The limit for one request: uploads and Edge Functions get longer, every
// other call (PostgREST, auth) gets REQUEST_TIMEOUT_MS.
export function timeoutForRequest(input, init, limits = {}) {
  const base = limits.request ?? REQUEST_TIMEOUT_MS;
  const url = urlOf(input);
  const method = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
  if (url.includes("/storage/v1/object") && method !== "GET" && method !== "HEAD") return limits.upload ?? UPLOAD_TIMEOUT_MS;
  if (url.includes("/functions/v1/")) return limits.function ?? FUNCTION_TIMEOUT_MS;
  return base;
}

export function makeTimeoutError(ms) {
  const e = new Error(`${TIMEOUT_MESSAGE} (no answer after ${Math.ceil(ms / 1000)} s)`);
  e.name = "TimeoutError";
  return e;
}

// Returns a fetch that aborts after the limit. A caller's own AbortSignal is
// still honoured (whichever fires first wins).
// fix/idle-logout-1231 — `limits.hold()` may return a holder (input, init, send):
// while a dropped login is reconnected a data request waits there BEFORE its time
// limit starts, then `send` runs it with the fresh login (supabase/sessionGate.js).
export function makeTimeoutFetch(baseFetch, limits = {}) {
  return function heldFetch(input, init = {}) {
    const hold = limits.hold && limits.hold();
    return hold ? hold(input, init, timeoutFetch) : timeoutFetch(input, init);
  };
  function timeoutFetch(input, init = {}) {
    const f = baseFetch || (typeof fetch === "function" ? fetch : null);
    if (!f) return Promise.reject(new Error("fetch is not available"));
    if (typeof AbortController !== "function") return f(input, init);
    const ms = timeoutForRequest(input, init, limits);
    const ctl = new AbortController();
    const outer = init && init.signal;
    let onOuterAbort = null;
    if (outer) {
      if (outer.aborted) ctl.abort(outer.reason);
      else { onOuterAbort = () => ctl.abort(outer.reason); outer.addEventListener("abort", onOuterAbort, { once: true }); }
    }
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; ctl.abort(makeTimeoutError(ms)); }, ms);
    let started;
    try { started = Promise.resolve(f(input, { ...init, signal: ctl.signal })); } catch (e) { started = Promise.reject(e); }
    return started
      .catch((err) => { throw timedOut ? makeTimeoutError(ms) : err; })
      .finally(() => {
        clearTimeout(timer);
        if (outer && onOuterAbort) outer.removeEventListener("abort", onOuterAbort);
      });
  }
}

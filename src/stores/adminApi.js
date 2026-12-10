// Client wrapper for Supabase Edge Functions (User Management admin actions).
// All functions require a logged-in super_admin caller — the Edge Function verifies
// the JWT and rejects with 403 otherwise.

import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";

// Hardening (harden/stores-utils): the failure log below used to print the
// whole request body — including the new user's / reset password — to the
// browser console of a shared factory PC. Secrets are masked in the LOG only;
// the request itself is unchanged.
const SECRET_KEY_RE = /pass(word)?|secret|token|key$/i;
export function redactForLog(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return body;
  const out = {};
  for (const [k, v] of Object.entries(body)) out[k] = SECRET_KEY_RE.test(k) && v != null && v !== "" ? "[redacted]" : v;
  return out;
}

// fix/user-management-pro (2026-12-07): every admin call ends — success, a
// clear English error, or a time-out — so no button keeps spinning, and no raw
// JSON / developer text reaches the screen.
export const ADMIN_TIMEOUT_MS = 30000;
export const ADMIN_MSG = {
  timeout: "The server did not answer in 30 seconds. Check the internet, then look at the list: the change may already be saved.",
  network: "Cannot reach the server. Check the internet connection and try again.",
  session: "Your sign-in has expired. Sign out, sign in again, and retry.",
  forbidden: "Only an active Super Admin can manage logins.",
  server: "The server had a problem and could not finish. Refresh the list to see what was saved, then try again.",
};

const withTimeout = (p, ms) => new Promise((resolve, reject) => {
  const t = setTimeout(() => reject(Object.assign(new Error("timeout"), { isTimeout: true })), ms);
  Promise.resolve(p).then((v) => { clearTimeout(t); resolve(v); }, (e) => { clearTimeout(t); reject(e); });
});

async function readErrorBody(error) {
  let httpStatus = null, bodyText = null, bodyJson = null;
  try {
    if (error?.context && typeof error.context.text === "function") {
      httpStatus = error.context.status ?? null;
      bodyText = await error.context.text();
      try { bodyJson = JSON.parse(bodyText); } catch { /* not JSON */ }
    }
  } catch { /* body already read / unreadable */ }
  return { httpStatus, bodyText, bodyJson };
}

/**
 * Turn a supabase-js functions.invoke error into { success:false, error, ... }.
 * Exported for unit tests.
 */
export async function adminErrorResult(name, error, requestBody) {
  const { httpStatus, bodyText, bodyJson } = await readErrorBody(error);
  const sdkName = String(error?.name || "");
  console.error(`[adminApi:${name}] FAILED`, {
    sdkName, sdkMessage: error?.message, httpStatus,
    responseBody: bodyJson || bodyText, requestBody: redactForLog(requestBody),
  });
  // Our own functions always answer { error, code?, field? }: show that sentence.
  if (bodyJson && typeof bodyJson.error === "string" && bodyJson.error) {
    return { success: false, error: bodyJson.error, code: bodyJson.code || null, field: bodyJson.field || null, httpStatus, fullResponse: bodyJson };
  }
  // No request reached the function (offline, DNS, CORS) — NOT "not deployed".
  if (sdkName === "FunctionsFetchError" || (!httpStatus && /Failed to send a request|fetch failed|NetworkError|Failed to fetch|Load failed/i.test(String(error?.message || "")))) {
    return { success: false, error: ADMIN_MSG.network, code: "network" };
  }
  if (httpStatus === 404) {
    return {
      success: false,
      error: `The server function "${name}" is not installed on this Supabase project. Ask the developer to deploy it (supabase functions deploy ${name}).`,
      code: "not_deployed", notDeployed: true, httpStatus,
    };
  }
  if (httpStatus === 401) return { success: false, error: ADMIN_MSG.session, code: "session", httpStatus };
  if (httpStatus === 403) return { success: false, error: ADMIN_MSG.forbidden, code: "forbidden", httpStatus };
  return { success: false, error: ADMIN_MSG.server, code: "server", httpStatus };
}

async function callFn(name, body) {
  console.info(`[adminApi:${name}] start`, body && Object.keys(body));
  if (!isSupabaseEnabled()) {
    return { success: false, error: "Supabase mode disabled — admin API unavailable in local mode" };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase client not initialized" };

  const invokeOnce = () => withTimeout(c.functions.invoke(name, { body }), ADMIN_TIMEOUT_MS);
  let data, error;
  try {
    ({ data, error } = await invokeOnce());
    // An expired access token: refresh the session once and retry.
    if (error && error.context?.status === 401 && typeof c.auth?.refreshSession === "function") {
      let refreshed = false;
      try { const r = await c.auth.refreshSession(); refreshed = !r?.error && !!r?.data?.session; } catch { /* keep the 401 */ }
      if (refreshed) ({ data, error } = await invokeOnce());
    }
  } catch (thrown) {
    console.error(`[adminApi:${name}] threw`, thrown?.isTimeout ? "timeout" : thrown);
    if (thrown?.isTimeout) return { success: false, error: ADMIN_MSG.timeout, code: "timeout", timedOut: true };
    return { success: false, error: ADMIN_MSG.network, code: "network" };
  }

  if (error) return adminErrorResult(name, error, body);
  if (data?.error) {
    console.error(`[adminApi:${name}] returned error`, data.error);
    return { success: false, error: String(data.error), code: data.code || null, field: data.field || null };
  }
  console.info(`[adminApi:${name}] ok`);
  return { success: true, ...data };
}

// WhatsApp relay via Vercel serverless functions (api/whatsapp-send.js,
// api/whatsapp-agent.js) — NOT Supabase Edge Functions. These deploy with the
// app on every push to main, so WhatsApp works in production without the
// Supabase CLI. Same request body + { success, error, ... } response shape as
// callFn(), so the WhatsApp call sites switch over by name only. The endpoint
// is same-origin (/api/...), so no CORS and the API key never leaves our server
// as a third-party browser request.
//
// Sign-in (harden/whatsapp-api-auth): the relay refuses callers without a
// signed-in, active ERP session, so the user's Supabase access token goes in
// `Authorization: Bearer …`. In localStorage/offline mode there is no session
// and no server to check it, so the call is skipped — no request is made.
export async function callWhatsAppFn(name, body) {
  console.info(`[whatsappFn:${name}] start`, body && Object.keys(body));
  if (!isSupabaseEnabled()) {
    return { success: false, skipped: true, error: "WhatsApp needs the online (Supabase) mode — skipped in offline mode" };
  }
  let token = "";
  try {
    const { data } = (await getSupabase()?.auth.getSession()) || {};
    token = data?.session?.access_token || "";
  } catch { /* handled below as "not signed in" */ }
  if (!token) return { success: false, error: "Sign in again to use WhatsApp", httpStatus: 401 };
  try {
    const resp = await fetch(`/api/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify(body || {}),
    });
    let data = {};
    try { data = await resp.json(); } catch { /* non-JSON body */ }
    if (!resp.ok) {
      const err = data?.error || `${name} returned HTTP ${resp.status}`;
      console.error(`[whatsappFn:${name}] FAILED`, { httpStatus: resp.status, responseBody: data });
      return { success: false, error: err, httpStatus: resp.status, fullResponse: data };
    }
    if (data?.error) {
      console.error(`[whatsappFn:${name}] returned error`, data.error);
      return { success: false, error: data.error };
    }
    console.info(`[whatsappFn:${name}] ok`);
    return { success: true, ...data };
  } catch (thrown) {
    console.error(`[whatsappFn:${name}] threw`, thrown);
    return { success: false, error: `Network error calling ${name}: ${thrown?.message || String(thrown)}` };
  }
}

export const adminCreateUser     = (p) => callFn("admin-create-user",     p);
export const adminDeactivateUser = (p) => callFn("admin-deactivate-user", p);
export const adminDeleteUser     = (p) => callFn("admin-delete-user",     p);
export const adminResetPassword  = (p) => callFn("admin-reset-password",  p);
// Google Drive backup (Settings → Data & Backup). action: status | connect | run | download
export const driveBackup         = (action) => callFn("drive-backup", { action });

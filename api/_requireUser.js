// Shared sign-in gate for the browser-called WhatsApp functions (api/whatsapp-*.js,
// except whatsapp-webhook.js, which Chakra calls and which checks its own HMAC
// signature instead).
//
// The leading underscore keeps Vercel (and deploy/node-api/server.js, which only
// loads files with a default export) from serving this file as an endpoint.
//
// What it checks, server-side:
//   1. an `Authorization: Bearer <access_token>` header is present      → else 401
//   2. Supabase Auth accepts the token (GET /auth/v1/user)             → else 401
//   3. the caller's public.users row has status = 'active'            → else 403
// Step 3 reads with the CALLER's token, so RLS (users_select: id = auth.uid())
// is what lets the row through — no service-role key is needed here.
//
// Env (server only, never in git): SUPABASE_URL + SUPABASE_ANON_KEY, falling
// back to VITE_SUPABASE_URL + VITE_SUPABASE_ANON_KEY (same Vercel project env).
// If they are missing the gate fails CLOSED with 500. Keys are never logged.

function bearerToken(req) {
  const h = req?.headers?.authorization ?? req?.headers?.Authorization ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(String(Array.isArray(h) ? h[0] : h).trim());
  return m ? m[1] : "";
}

/**
 * Returns { id, email } of the signed-in, active caller, or null after it has
 * already sent the 401/403/500 response. Usage in a handler:
 *   const user = await requireActiveUser(req, res); if (!user) return;
 */
export async function requireActiveUser(req, res, { fetchImpl = fetch, env = process.env } = {}) {
  const token = bearerToken(req);
  if (!token) { res.status(401).json({ error: "Sign in required" }); return null; }

  const url  = String(env.SUPABASE_URL || env.VITE_SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anon = String(env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || "").trim();
  if (!url || !anon) {
    console.error("[requireActiveUser] SUPABASE_URL / SUPABASE_ANON_KEY not set on the server");
    res.status(500).json({ error: "Server sign-in check is not configured" });
    return null;
  }

  const headers = { apikey: anon, Authorization: `Bearer ${token}` };
  try {
    const u = await fetchImpl(`${url}/auth/v1/user`, { headers, signal: AbortSignal.timeout(8000) });
    if (!u.ok) { res.status(401).json({ error: "Session expired — please sign in again" }); return null; }
    const user = await u.json().catch(() => null);
    if (!user?.id) { res.status(401).json({ error: "Session expired — please sign in again" }); return null; }

    const p = await fetchImpl(`${url}/rest/v1/users?id=eq.${encodeURIComponent(user.id)}&select=status`,
      { headers, signal: AbortSignal.timeout(8000) });
    const rows = p.ok ? await p.json().catch(() => []) : [];
    if (!Array.isArray(rows) || rows[0]?.status !== "active") {
      res.status(403).json({ error: "Account is not active" });
      return null;
    }
    return { id: user.id, email: user.email || null };
  } catch (e) {
    console.error("[requireActiveUser] check failed:", e?.name || "error");
    res.status(503).json({ error: "Could not verify sign-in — try again" });
    return null;
  }
}

// Shared sign-in check for the Vercel /api/whatsapp-* relays (security 2026-12-11,
// OWASP A01/A07). The leading "_" keeps Vercel from turning this file into a route.
//
// Before this, the relays answered anyone on the internet: whatsapp-media was an
// open proxy (SSRF), and the others let anyone use the ERP's Vercel quota. Now each
// call must carry the signed-in user's Supabase access token:
//   Authorization: Bearer <access_token>
// The token is verified on the server with the project URL + anon key from env
// (auth.getUser asks Supabase Auth, so a forged or expired token fails), and the
// is_active_user() RPC (migration 005) runs as that user, so a disabled account
// is refused too — the same check the Edge Function copies already make.
//
// Fails closed: if the server env is missing, nobody gets through.
import { createClient } from "@supabase/supabase-js";

export function bearerToken(req) {
  const h = req?.headers?.authorization ?? req?.headers?.Authorization ?? "";
  const m = /^Bearer\s+(\S+)\s*$/i.exec(String(h));
  return m ? m[1] : "";
}

// Returns true when the caller may continue. Otherwise it has already sent the
// 401/403/500 response and the handler must return.
// deps.createClient is for tests only.
export async function requireUser(req, res, deps = {}) {
  const token = bearerToken(req);
  if (!token) { res.status(401).json({ error: "Sign in to use WhatsApp" }); return false; }

  const url  = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anon) {
    console.error("[api auth] SUPABASE_URL / SUPABASE_ANON_KEY missing in the Vercel env");
    res.status(500).json({ error: "Server not configured" });
    return false;
  }

  try {
    const make = deps.createClient || createClient;
    const client = make(url, anon, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    });
    const { data, error } = await client.auth.getUser(token);
    if (error || !data?.user) { res.status(401).json({ error: "Invalid session — sign in again" }); return false; }
    const { data: active, error: rpcErr } = await client.rpc("is_active_user");
    if (rpcErr) {
      console.error("[api auth] is_active_user failed:", rpcErr.message);
      res.status(403).json({ error: "Could not verify your account" });
      return false;
    }
    if (active !== true) { res.status(403).json({ error: "Account disabled or not an ERP user" }); return false; }
    return true;
  } catch (e) {
    console.error("[api auth] check threw:", e?.message || e);
    res.status(401).json({ error: "Could not verify session" });
    return false;
  }
}

// whatsapp-media may only fetch from the WhatsApp provider (Chakra HQ). Extra hosts
// can be allowed with the comma-separated env WA_MEDIA_HOSTS (e.g. a CDN Chakra
// moves files to); each entry matches the host itself and its subdomains.
export const DEFAULT_MEDIA_HOSTS = ["chakrahq.com"];

export function allowedMediaHosts(env = process.env) {
  const extra = String(env.WA_MEDIA_HOSTS || "").split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
  return [...DEFAULT_MEDIA_HOSTS, ...extra];
}

export function isAllowedMediaUrl(u, hosts = allowedMediaHosts()) {
  let p;
  try { p = new URL(String(u || "")); } catch { return false; }
  if (p.protocol !== "https:") return false;
  if (p.username || p.password) return false;
  if (p.port && p.port !== "443") return false;
  const host = p.hostname.toLowerCase();
  return hosts.some((h) => host === h || host.endsWith("." + h));
}

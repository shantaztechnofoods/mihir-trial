// whatsapp-send — Secure WhatsApp message relay via Chakra HQ API
//
// Supports TWO modes:
//   1. Template message (outbound, no 24h window needed):
//      { to, templateName, mapping?, apiKey, pluginId, phoneNumberId }
//   2. Session message (only within 24h of user's last message):
//      { to, message, apiKey, pluginId, phoneNumberId }
//
// pluginId = Chakra HQ WhatsApp plugin UUID
// phoneNumberId = WhatsApp Phone Number ID from Chakra HQ

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.106.1";

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// 080 hardening: only a signed-in, ACTIVE ERP user may use this relay. Before,
// any POST with the public anon key was accepted (an open relay). The caller's
// JWT is checked with auth.getUser(), then public.users.status via the
// is_active_user() RPC run AS THE CALLER (RLS / SECURITY DEFINER as usual).
// Deploy with the Supabase CLI (supabase functions deploy whatsapp-send), not Vercel.
async function requireActiveUser(req: Request): Promise<Response | null> {
  const authHeader = req.headers.get("Authorization") || "";
  if (!/^Bearer\s+\S+/i.test(authHeader)) return json(401, { error: "Sign in to use WhatsApp" });
  const url = Deno.env.get("SUPABASE_URL");
  const anon = Deno.env.get("SUPABASE_ANON_KEY");
  if (!url || !anon) return json(500, { error: "Server not configured (SUPABASE_URL / SUPABASE_ANON_KEY missing)" });
  const userClient = createClient(url, anon, { global: { headers: { Authorization: authHeader } } });
  try {
    const { data, error } = await userClient.auth.getUser();
    if (error || !data?.user) return json(401, { error: "Invalid session — sign in again" });
    const { data: active, error: rpcErr } = await userClient.rpc("is_active_user");
    if (rpcErr) { console.error("[whatsapp-send] is_active_user failed:", rpcErr.message); return json(403, { error: "Could not verify your account" }); }
    if (active !== true) return json(403, { error: "Account disabled or not an ERP user" });
  } catch (e) {
    console.error("[whatsapp-send] auth check threw:", (e as Error).message);
    return json(401, { error: "Could not verify session" });
  }
  return null;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST")    return json(405, { error: "POST only" });
  const denied = await requireActiveUser(req);
  if (denied) return denied;

  try {
    const body = await req.json();
    const { to, message, templateName, mapping, apiKey, pluginId, phoneId } = body;

    if (!to)       return json(400, { error: "Missing 'to'" });
    if (!apiKey)   return json(400, { error: "Missing 'apiKey' — add the API key in WhatsApp Settings" });
    if (!pluginId) return json(400, { error: "Missing 'pluginId' — add the Plugin ID in WhatsApp Settings" });

    // Normalize phone: strip +, spaces, dashes
    const phone = String(to).replace(/[\s+\-()]/g, "");
    if (!/^\d{10,15}$/.test(phone)) return json(400, { error: `Invalid phone number: ${phone}` });

    const BASE = "https://api.chakrahq.com/v1/ext/plugin/whatsapp";
    const headers = {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type":  "application/json",
    };

    // ── MODE 1: Template Message (outbound alerts — no 24h window needed) ──
    if (templateName) {
      const url = `${BASE}/${pluginId}/phoneNumber/${phone}/send-template-message`;
      const payload: Record<string, unknown> = {
        whatsappPhoneNumberId: phoneId || "",
        templateName,
      };
      if (mapping && Array.isArray(mapping)) {
        payload.mapping = mapping;
      }
      if (body.imageUrl)    payload.imageUrl = body.imageUrl;
      if (body.videoUrl)    payload.videoUrl = body.videoUrl;
      if (body.documentUrl) payload.documentUrl = body.documentUrl;
      if (body.language)    payload.language = body.language;

      const resp = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload) });
      const result = await resp.json().catch(() => ({}));

      if (!resp.ok) {
        console.error("[whatsapp-send] Template error:", resp.status, result);
        return json(resp.status, {
          error: result?._errors?.[0] || result?.error?.message || `Chakra HQ returned ${resp.status}`,
          details: result,
        });
      }
      return json(200, {
        success: true,
        messageId: result?._data?.externalId || result?._data?.id || null,
        deliveryStatus: result?._data?.deliveryStatus || null,
      });
    }

    // ── MODE 2: Session Message (free-form text, 24h window required) ──
    if (message) {
      const apiVersion = "v21.0";
      const url = `${BASE}/${pluginId}/api/${apiVersion}/${phoneId}/messages`;
      const payload = {
        messaging_product: "whatsapp",
        to: phone,
        type: "text",
        text: { body: message },
      };

      const resp = await fetch(url, { method: "POST", headers, body: JSON.stringify(payload) });
      const result = await resp.json().catch(() => ({}));

      if (!resp.ok) {
        console.error("[whatsapp-send] Session error:", resp.status, result);
        return json(resp.status, {
          error: result?._errors?.[0] || result?.error?.message || `Chakra HQ returned ${resp.status}`,
          details: result,
        });
      }
      return json(200, {
        success: true,
        messageId: result?._data?.whatsappMessageId || result?._data?.id || null,
      });
    }

    return json(400, { error: "Provide either 'message' (session) or 'templateName' (template)" });
  } catch (err) {
    console.error("[whatsapp-send] Unexpected error:", err);
    return json(500, { error: err.message || "Internal server error" });
  }
});

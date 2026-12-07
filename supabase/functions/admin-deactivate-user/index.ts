// admin-deactivate-user
// Body: { userId, status }  status = "active" | "disabled"
//
// fix/deactivated-session: disabling also ends the user's sessions. supabase-js
// has no admin "sign out by user id" (auth.admin.signOut needs the user's own
// JWT), so we ban the auth user (auth.admin.updateUserById ban_duration). A
// banned user's refresh token is refused and they cannot sign in, so open tabs
// lose their session at the next token refresh; the ERP tab also re-checks the
// users row on refocus / every 5 min and signs out on status "disabled".
// Enabling lifts the ban (ban_duration "none") BEFORE the row turns active.
const BAN_FOREVER = "876000h"; // 100 years, the documented "ban" value
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL              = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY         = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin":  "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST")    return json(405, { error: "Method not allowed" });

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader) return json(401, { error: "Missing Authorization" });

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: { user }, error: userErr } = await userClient.auth.getUser();
  if (userErr || !user) return json(401, { error: "Invalid session" });

  const service = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: caller } = await service.from("users").select("role_key, status, full_name").eq("id", user.id).single();
  if (!caller || caller.status !== "active" || caller.role_key !== "super_admin")
    return json(403, { error: "Super Admin only" });

  let body: { userId?: string; status?: string };
  try { body = await req.json(); } catch { return json(400, { error: "Invalid JSON body" }); }
  const { userId, status } = body;
  if (!userId)                                    return json(400, { error: "userId required" });
  if (!status || !["active","disabled"].includes(status))
                                                  return json(400, { error: "status must be active|disabled" });
  if (userId === user.id && status === "disabled") return json(403, { error: "Cannot disable yourself" });

  const { data: target } = await service.from("users").select("full_name, username, status, role_key").eq("id", userId).single();
  if (!target) return json(404, { error: "User not found" });
  // A Super Admin can never be disabled by another Super Admin (regression-hunt
  // 13 #2): the ERP hides the controls, and this is the server-side guard.
  if (status === "disabled" && target.role_key === "super_admin")
    return json(403, { error: "Cannot disable a Super Admin" });

  if (status === "active") {
    // Lift the ban first: an "active" row whose auth user is still banned could
    // not sign in at all.
    const { error: unbanErr } = await service.auth.admin.updateUserById(userId, { ban_duration: "none" });
    if (unbanErr) return json(500, { error: `Could not re-enable sign-in: ${unbanErr.message}` });
  }

  const { error: updErr } = await service.from("users").update({ status }).eq("id", userId);
  if (updErr) return json(500, { error: updErr.message });

  // End the disabled user's sessions. The row is already "disabled" (RLS refuses
  // their writes), so a failure here is reported but does not undo the disable.
  let sessionsEnded: boolean | null = null;
  let sessionError: string | null = null;
  if (status === "disabled") {
    const { error: banErr } = await service.auth.admin.updateUserById(userId, { ban_duration: BAN_FOREVER });
    sessionsEnded = !banErr;
    if (banErr) {
      sessionError = banErr.message;
      console.warn("[admin-deactivate-user] could not end sessions", banErr.message);
    }
  }

  await service.from("audit_log").insert({
    user_id: user.id, user_name: caller.full_name, user_role: caller.role_key,
    type: status === "disabled" ? "user_disabled" : "user_enabled",
    module: "User Mgmt",
    action: `User ${status === "disabled" ? "Disabled" : "Enabled"}: ${target.full_name} (${target.username})`,
    ref: userId,
    old_value: { status: target.status }, new_value: { status, sessionsEnded },
  });

  return json(200, { success: true, sessionsEnded, ...(sessionError ? { warning: `User disabled, but sessions could not be ended: ${sessionError}` } : {}) });
});

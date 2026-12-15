// admin-deactivate-user — Body: { userId, status: active|disabled }. Disable bans the auth user (ends sessions); enable lifts the ban first.
// fix/user-management-pro (2026-12-07): the logic lives in ./userAdmin.js (the
// same file in all four admin-* folders, unit-tested in Node). This file only
// wires the Supabase clients. Deploy BOTH files:
//   supabase functions deploy admin-deactivate-user
// (Dashboard editor: index.ts + userAdmin.js in the same function.)
// Caller must be an active Super Admin (checked in serveAdmin).

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.106.1";
import { serveAdmin, handleSetStatus } from "./userAdmin.js";

const SUPABASE_URL              = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY         = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

serve((req: Request) => serveAdmin(req, {
  userClientFor: (authHeader: string) => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  serviceClient: () => createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  }),
  // A new client with no session, used once to sign the user out of every device.
  freshClient: () => createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  }),
}, handleSetStatus));

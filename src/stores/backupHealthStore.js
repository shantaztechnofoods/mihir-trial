// Database backup health — public.db_backup_health() (migration 095, 2026-12-11).
// Read-only for the app: Super Admin gets { last_ok_at, last_status, last_error, ... };
// anyone else gets null. The RPC also learns this deployment's own Supabase URL
// (VITE_SUPABASE_URL) the first time, so the daily pg_cron job knows where the
// db-backup edge function lives without anyone typing it.
// Offline / localStorage mode: there is no server backup, so this returns null.
import { isSupabaseEnabled, SUPABASE_URL } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";

export async function fetchBackupHealth() {
  if (!isSupabaseEnabled()) return null;
  const c = getSupabase();
  if (!c) return null;
  try {
    const projectUrl = String(SUPABASE_URL || "").replace(/\/$/, "");
    const { data, error } = await c.rpc("db_backup_health", { p_project_url: projectUrl || null });
    if (error) {
      // RPC missing (migration 095 not applied yet) or not allowed → no alert, just a console note.
      console.warn("[backupHealth] unavailable:", error.message || error);
      return null;
    }
    return data && typeof data === "object" ? data : null;
  } catch (e) {
    console.warn("[backupHealth] failed:", e?.message || e);
    return null;
  }
}

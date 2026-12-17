// Settings store — single row in public.settings keyed by 'org'.
// Dual path: localStorage when Supabase disabled, Supabase + local cache when enabled.

import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { markStaleMap, isStaleList } from "../utils/fetchAll.js";
import { scheduleCacheWrite, dropCacheWrite, flushCacheWrite } from "../utils/idleCache.js";
import { settingsCatchUp } from "../utils/settingsStamp.js";

const LOCAL_KEY = "erp_settings";
let settingsCachedOnce = false;   // watcher round 1 on #705: the first server read is cached at once

// Hardening (harden/stores-utils): only a plain object is a settings value. A
// corrupt / hand-edited cache ("\"abc\"", "[1,2]", "42") used to be returned
// as-is and App spread it into settings ({ ...prev, ..."abc" } → keys 0,1,2),
// which the next Save then wrote to the database.
export function getSettingsLocal() {
  flushCacheWrite(LOCAL_KEY);   // 2026-12-17 (scale): a pending idle cache write lands first
  try {
    const s = localStorage.getItem(LOCAL_KEY);
    if (s) {
      const v = JSON.parse(s);
      if (v && typeof v === "object" && !Array.isArray(v)) return v;
    }
  } catch {}
  return null;
}
// 2026-12-09 (H1, weak wifi) — a failed load returns the cache flagged stale
// (see fetchAll.markStaleMap) so the realtime refetch keeps the live settings.
// No cache stays null, as before.
function staleSettingsLocal() { const v = getSettingsLocal(); return v ? markStaleMap(v) : v; }
function setSettingsLocal(v) {
  dropCacheWrite(LOCAL_KEY);
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(v)); } catch {}
}

export async function loadSettings() {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[settings:load] start", { mode });
  if (!isSupabaseEnabled()) {
    const v = getSettingsLocal();
    console.info("[settings:load] local result", v ? "found" : "empty");
    return v;
  }
  const c = getSupabase();
  if (!c) {
    console.warn("[settings:load] supabase client null, falling back to local");
    return getSettingsLocal();
  }
  // Migration 053 — read through get_org_settings(), which strips the
  // WhatsApp / AI secret keys for everyone but a super admin (direct SELECT on
  // settings is super-admin only from 053 on). Until the migration is applied
  // the function does not exist, so fall back to the old table read.
  let value = null;
  const rpc = await c.rpc("get_org_settings");
  if (!rpc.error) {
    value = rpc.data ?? null;
    console.info("[settings:load] supabase rpc result", value ? "found" : "empty");
  } else if (isMissingFunctionError(rpc.error)) {
    console.warn("[settings:load] get_org_settings not deployed yet — falling back to settings table");
    const { data, error } = await c.from("settings").select("value").eq("key", "org").maybeSingle();
    if (error) {
      console.error("[settings:load] supabase error", error);
      return staleSettingsLocal();
    }
    console.info("[settings:load] supabase result", data ? "found" : "empty");
    value = data?.value ?? null;
  } else {
    console.error("[settings:load] supabase rpc error", rpc.error);
    return staleSettingsLocal();
  }
  // 2026-12-17 (scale): the big settings row is cached when idle. Watcher round 1 (finding 5):
  // the FIRST server read of this page load is written at once, so a crash / tab kill right
  // after login still leaves the fresh settings cached for the next (offline) start.
  if (value) { scheduleCacheWrite(LOCAL_KEY, value); if (!settingsCachedOnce) { settingsCachedOnce = true; flushCacheWrite(LOCAL_KEY); } }
  return value || null;
}

// 2026-12-17 (scale to 200 users) — the catch-up (tab visible / back online) reads
// the small updated_at first and the big settings row only when it changed
// (decideSettingsReread). Returns null when unchanged (the caller keeps what it has).
// Where updated_at is not readable (RLS: super admin only) it reads the row as before.
//
// Watcher round 1 (finding 3): the full read goes through `read` (App passes its
// latest-wins wrapper), and `read` is called ONLY when the row changed — an
// "unchanged" or failed probe starts nothing and does not count as the newest
// refresh, so a full read already in flight is never thrown away.
let lastSettingsStamp = null;
let settingsStampHidden = false;   // this user cannot read updated_at → read the row directly, no extra request
export async function loadSettingsIfChanged({ read = loadSettings } = {}) {
  if (!isSupabaseEnabled()) return read();
  const c = getSupabase();
  if (!c || settingsStampHidden) return read();
  const r = await settingsCatchUp({
    lastStamp: lastSettingsStamp,
    probe: () => c.from("settings").select("updated_at").eq("key", "org").maybeSingle(),
    read,
    isStale: isStaleList,
  });
  // The small probe failed (weak Wi-Fi): keep what is on screen, try again on the next wake.
  if (r.result === "probe-failed") { console.warn("[settings:load] updated_at check failed — keeping current settings", r.error); return null; }
  if (r.result === "unchanged") { console.info("[settings:load] unchanged since last read — skipped"); return null; }
  if (r.hidden) settingsStampHidden = true;
  lastSettingsStamp = r.stamp;
  return r.value;
}

// "function public.get_org_settings() does not exist" (42883) or PostgREST's
// schema-cache variant (PGRST202) — the migration has not been applied yet.
function isMissingFunctionError(err) {
  if (!err) return false;
  if (err.code === "42883" || err.code === "PGRST202") return true;
  return /function .* does not exist|could not find the function|schema cache/i.test(err.message || err.details || err.hint || "");
}

export async function saveSettings(value) {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[settings:save] start", { mode, keys: Object.keys(value || {}) });
  setSettingsLocal(value); // always cache
  if (!isSupabaseEnabled()) {
    console.info("[settings:save] local-only ok");
    return { success: true };
  }
  const c = getSupabase();
  if (!c) {
    console.warn("[settings:save] supabase client null, saved local only");
    return { success: false, error: "Supabase client not initialized" };
  }
  const { error } = await c.from("settings").upsert({ key: "org", value }, { onConflict: "key" });
  if (error) {
    console.error("[settings:save] supabase upsert failed", error);
    return { success: false, error: error.message };
  }
  console.info("[settings:save] supabase ok");
  return { success: true };
}

// Migration 072 — save single keys (report.master, departmentHeads) through
// save_org_setting(), which Super Admin AND Admin may call. `value` is the full
// new settings object (cached locally); `writes` = [{ key, value }].
export async function saveSettingsKeys(value, writes) {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[settings:saveKeys] start", { mode, keys: (writes || []).map((w) => w.key) });
  setSettingsLocal(value); // always cache
  if (!isSupabaseEnabled()) return { success: true };
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase client not initialized" };
  // savedKeys (2026-12-17, watcher #699): the keys already saved before a failure, so the caller
  // rolls back only the ones that were not saved.
  const savedKeys = [];
  for (const w of writes || []) {
    const { error } = await c.rpc("save_org_setting", { p_key: w.key, p_value: w.value });
    if (error) {
      console.error("[settings:saveKeys] rpc failed", w.key, error);
      if (isMissingFunctionError(error)) return { success: false, error: "Saving this setting needs database update 072 — ask the Super Admin.", savedKeys };
      return { success: false, error: error.message, savedKeys };
    }
    savedKeys.push(w.key);
  }
  return { success: true };
}

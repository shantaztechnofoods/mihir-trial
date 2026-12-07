// Roles store — public.roles CRUD.
// Reads already live in authStore.fetchAllRoles(); this file owns mutations.

import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";

function toRow(key, r) {
  return {
    key,
    label:   r.label || key,
    icon:    r.icon  || null,
    color:   r.color || null,
    badge:   r.badge || null,
    pages:   r.pages   || [],
    actions: r.actions || {},
  };
}

export async function createRole(key, role) {
  console.info("[roles:create] start", { key, label: role.label });
  if (!isSupabaseEnabled()) { console.info("[roles:create] local-only no-op"); return { success: true }; }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  const { error } = await c.from("roles").insert(toRow(key, role));
  if (error) { console.error("[roles:create] failed", error); return { success: false, error: error.message }; }
  console.info("[roles:create] supabase ok");
  return { success: true };
}

export async function updateRole(key, role) {
  console.info("[roles:update] start", { key });
  if (!isSupabaseEnabled()) { return { success: true }; }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  const payload = toRow(key, role); delete payload.key;
  // `.select("key")` is load-bearing (same trap as posStore.updatePO): an
  // UPDATE that matched ZERO rows — RLS (roles_update is super-admin only) or
  // no such key — is not an error to PostgREST, and the role screen used to
  // report "saved" for a change that never reached the database.
  const { data, error } = await c.from("roles").update(payload).eq("key", key).select("key");
  if (error) { console.error("[roles:update] failed", error); return { success: false, error: error.message }; }
  if (!Array.isArray(data) || data.length === 0) {
    console.error("[roles:update] matched no rows", { key });
    return { success: false, error: `Role ${key} was not updated — no such role, or you are not allowed to change it`, noRows: true };
  }
  console.info("[roles:update] supabase ok");
  return { success: true };
}

export async function deleteRole(key) {
  console.info("[roles:delete] start", { key });
  if (!isSupabaseEnabled()) { return { success: true }; }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  // Zero-row check: roles_delete refuses system roles (is_system = true) and
  // non-super-admins SILENTLY (0 rows, no error). The role then vanished from
  // the screen and a "role deleted" audit was written, but it was still there.
  const { data, error } = await c.from("roles").delete().eq("key", key).select("key");
  if (error) { console.error("[roles:delete] failed", error); return { success: false, error: error.message }; }
  if (!Array.isArray(data) || data.length === 0) {
    console.error("[roles:delete] matched no rows", { key });
    return { success: false, error: `Role ${key} was not deleted — it is a system role, does not exist, or you are not allowed to delete it`, noRows: true };
  }
  console.info("[roles:delete] supabase ok");
  return { success: true };
}

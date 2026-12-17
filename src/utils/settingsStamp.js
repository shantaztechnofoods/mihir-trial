// 2026-12-17 (owner 16:45 / 18:22, scale to 200 users) — settings re-read on wake.
//
// The org settings row is ~768 KB (logo + photos). Every catch-up (tab visible /
// back online) used to download it whole. Now the catch-up first asks for the
// row's updated_at (a few bytes) and downloads the row only when it changed.
//
// Note: settings SELECT is super-admin only (migration 053, RLS). For any other
// user the updated_at read comes back with no row, so the answer is "unknown" and
// the row is read in full, exactly as before (phase 2 adds a version RPC for them).
// A realtime settings event (someone saved) always reads the row.

/**
 * @param {string|null} lastStamp  updated_at of the row we last downloaded (null = never)
 * @param {{ data?: { updated_at?: string } | null, error?: any }} probe  result of
 *        select("updated_at").eq("key","org").maybeSingle()
 * @returns {{ action: "skip" | "load", stamp: string | null, hidden: boolean }}
 *   skip  — the row is unchanged since lastStamp: no download
 *   load  — changed, unknown (no row visible / error) or never downloaded: read the row
 *   stamp — the updated_at to remember once the row is read (null when unknown)
 *   hidden — no error and no row: this user cannot read updated_at (RLS), so the
 *            caller stops asking for it (no extra request on every wake)
 */
export function decideSettingsReread(lastStamp, probe) {
  const stamp = probe && !probe.error && probe.data && probe.data.updated_at ? String(probe.data.updated_at) : null;
  const hidden = !!probe && !probe.error && !(probe.data && probe.data.updated_at);
  if (stamp && lastStamp && stamp === String(lastStamp)) return { action: "skip", stamp, hidden: false };
  return { action: "load", stamp, hidden };
}

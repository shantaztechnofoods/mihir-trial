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

/**
 * 2026-12-17 (watcher round 1 on #705, finding 3) — one settings catch-up, pure.
 *
 * The full row is read ONLY through `read()`, and `read` is called only when the
 * row changed (or the stamp is unknown). "Unchanged" and "probe failed" return
 * without calling `read`, so the caller's latest-wins sequence (makeLatest) is NOT
 * bumped: a full settings read already in flight (a realtime settings event) still
 * lands. Before this, the probe's `null` went through makeLatest and counted as the
 * newest refresh, so that in-flight read's result was thrown away.
 *
 * @param {{ lastStamp: string|null, probe: () => Promise<any>, read: () => Promise<any>, isStale?: (v:any)=>boolean }} o
 * @returns {Promise<{ result: "unchanged"|"probe-failed"|"read", value?: any, stamp: string|null, hidden: boolean }>}
 */
export async function settingsCatchUp({ lastStamp = null, probe, read, isStale = () => false } = {}) {
  let p;
  try { p = await probe(); } catch (e) { p = { data: null, error: e }; }
  if (p && p.error) return { result: "probe-failed", stamp: lastStamp, hidden: false, error: p.error };
  const d = decideSettingsReread(lastStamp, p);
  if (d.action === "skip") return { result: "unchanged", stamp: lastStamp, hidden: false };
  const value = await read();
  // A failed read (stale cache / nothing) never moves the stamp forward.
  const stamp = value && !isStale(value) && d.stamp ? d.stamp : lastStamp;
  return { result: "read", value, stamp, hidden: d.hidden };
}

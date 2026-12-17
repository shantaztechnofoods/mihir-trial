// 2026-12-17 (data-safety hunt #5, owner 16:40) — a company-settings save that the database refused
// stayed on screen: handleSaveSettings sets the new settings first (optimistic) and, on failure, only
// showed the "Not saved" toast. The page then showed values that were never stored, and the next
// load silently brought the old ones back. Same rollback as handleSetWorkingDay / handleSaveModules.
//
// rollbackSettings(current, before, attempted) puts back ONLY the keys this save changed, and only
// where the screen still holds the value this save put there — a change made meanwhile (another
// save, the working-day bell, realtime) is kept. A key the save added is removed again.
const same = (a, b) => a === b || (typeof a === "object" && a !== null && typeof b === "object" && b !== null && JSON.stringify(a) === JSON.stringify(b));

// opts.savedKeys: keys the database DID save before the failure (saveSettingsKeys, one key at a time;
// "report.master" names the top-level key "report"). Those keep the new value.
export function rollbackSettings(current, before, attempted, opts = {}) {
  const saved = new Set((Array.isArray(opts.savedKeys) ? opts.savedKeys : []).map((k) => String(k).split(".")[0]));
  const cur = current && typeof current === "object" ? current : {};
  const old = before && typeof before === "object" ? before : {};
  const tried = attempted && typeof attempted === "object" ? attempted : {};
  const out = { ...cur };
  let changed = false;
  for (const k of Object.keys(tried)) {
    if (saved.has(k)) continue;                    // the database saved this key: keep it
    if (same(old[k], tried[k])) continue;          // this save did not change it
    if (!same(cur[k], tried[k])) continue;         // changed again meanwhile: keep the newer value
    if (Object.prototype.hasOwnProperty.call(old, k)) out[k] = old[k]; else delete out[k];
    changed = true;
  }
  return changed ? out : cur;
}

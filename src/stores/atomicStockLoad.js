// SHANTAZ ERP — loads stores/atomicStockStore.js (migration 116) on first use, so the App chunk
// does not grow (speed guard, owner 2026-12-17 16:32). A failed load (offline, a stale build)
// throws; the callers then use their old path, exactly as before 116 — nothing was sent yet.
let loading = null;
export function loadAtomicStock() {
  if (!loading) loading = import("./atomicStockStore.js").catch((e) => { loading = null; throw e; });
  return loading;
}

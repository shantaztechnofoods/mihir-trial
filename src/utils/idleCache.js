// 2026-12-17 (owner 16:45 / 18:22, scale to 200 users) — the offline cache copy of a
// big table (items, machines, hand-overs, …) is written when the phone is idle.
//
// Every refetch used to JSON.stringify the WHOLE table and write it to localStorage
// at once, in the same task that delivered the data — on a low-end phone that froze
// taps for a moment after every realtime update. Now the store hands the list to
// scheduleCacheWrite(); it is written in requestIdleCallback (setTimeout fallback),
// newest value per key only. Same data, same keys.
//
// Safety:
//   • flushCacheWrite(key) writes a pending value at once — the stores' cache READS
//     (readLocalJson, items / settings getLocal) call it first, so a read always sees
//     the newest list.
//   • dropCacheWrite(key) — a direct (synchronous) cache write of the same key wins;
//     an older pending idle write never overwrites it. Any other write of the key made
//     meanwhile (another tab, a direct setItem) wins too: the idle write is skipped when
//     the stored text is no longer what it was when the write was scheduled.
//   • the page being hidden or closed writes everything pending at once.

const pending = new Map();   // key → { value, before } (latest only; before = stored text when scheduled)
let handle = null;
let idleKind = "";
let hooked = false;

const env = () => (typeof window !== "undefined" ? window : null);
const storage = () => { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; } };

function readRaw(key) { const s = storage(); try { return s ? s.getItem(key) : null; } catch { return null; } }
function writeOne(key, entry) {
  const s = storage();
  if (!s || !entry) return;
  // Someone else wrote this key after we scheduled (another tab, a direct write): theirs is newer.
  if (readRaw(key) !== entry.before) return;
  try { s.setItem(key, JSON.stringify(entry.value)); } catch { /* full / blocked: the cache is best-effort, as before */ }
}

function cancelHandle() {
  const w = env();
  if (handle == null) return;
  try {
    if (idleKind === "idle" && w && typeof w.cancelIdleCallback === "function") w.cancelIdleCallback(handle);
    else clearTimeout(handle);
  } catch { /* ignore */ }
  handle = null; idleKind = "";
}

function runIdle(deadline) {
  handle = null; idleKind = "";
  // One key per slice while the browser says there is time; the rest next idle period.
  for (const [key, entry] of pending) {
    pending.delete(key);
    writeOne(key, entry);
    const left = deadline && typeof deadline.timeRemaining === "function" ? deadline.timeRemaining() : 0;
    if (!(deadline && deadline.didTimeout) && left < 8) break;
  }
  if (pending.size) schedule();
}

function schedule() {
  if (handle != null) return;
  const w = env();
  if (w && typeof w.requestIdleCallback === "function") {
    idleKind = "idle";
    handle = w.requestIdleCallback(runIdle, { timeout: 3000 });
  } else {
    idleKind = "timeout";
    handle = setTimeout(() => runIdle(null), 250);
  }
}

function hookPageHide() {
  if (hooked) return;
  const w = env();
  if (!w || typeof w.addEventListener !== "function") return;
  hooked = true;
  const flushAll = () => flushCacheWrites();
  try {
    w.addEventListener("pagehide", flushAll);
    if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushAll(); });
  } catch { /* ignore */ }
}

/** Write `value` under `key` when the browser is idle (newest value per key wins). */
export function scheduleCacheWrite(key, value) {
  if (!storage()) return;
  // Keep the text that was stored when the FIRST still-pending write was scheduled.
  const before = pending.has(key) ? pending.get(key).before : readRaw(key);
  pending.set(key, { value, before });
  hookPageHide();
  schedule();
}

/** Write a pending value for `key` now (no-op when nothing is pending). */
export function flushCacheWrite(key) {
  if (!pending.has(key)) return;
  const v = pending.get(key);
  pending.delete(key);
  writeOne(key, v);
  if (!pending.size) cancelHandle();
}

/** Write everything pending now. */
export function flushCacheWrites() {
  for (const key of [...pending.keys()]) flushCacheWrite(key);
  cancelHandle();
}

/** Forget a pending idle write for `key` (a direct write of the same key is newer). */
export function dropCacheWrite(key) {
  pending.delete(key);
  if (!pending.size) cancelHandle();
}

/** For tests: is a write pending for `key`? */
export function cacheWritePending(key) { return pending.has(key); }

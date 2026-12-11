// SHANTAZ ERP — pending-jobs stock safety (2026-12-11, owner, bug hunt E2 / E3).

// E2 — "Issue now" takes the part out of stock first, then records the
// receipt. When the receipt is refused (already received on another device)
// the stock is put back. That add-back used to be fire-and-forget: a refused
// or thrown add-back lost the stock silently. This runs it ONCE (a blind
// retry could add the stock twice when the first try did land) and reports
// whether it really happened, so the caller can say so and log it.
export async function returnIssuedStock(addBack) {
  let mv;
  try { mv = await addBack(); } catch (e) { return { success: false, error: (e && e.message) || String(e) || "stock add-back failed" }; }
  if (mv && mv.success === false) return { success: false, error: mv.error || "stock add-back refused" };
  return { success: true };
}

// E3 — one key per "Part received" dialog. A retry of the SAME dialog (the
// first save landed but its answer was lost on weak wifi) sends the same key,
// so the database / local store hands back the first receipt instead of
// recording it twice. A new dialog gets a new key, so two real partial
// receipts of the same quantity are both kept.
export function newReceiptKey() {
  try { if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") return `rcv-${globalThis.crypto.randomUUID()}`; } catch { /* fall through */ }
  return `rcv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// The receipt this job already holds for a key, or null.
export function receiptForKey(job, key) {
  const k = String(key || "").trim();
  if (!k || !job) return null;
  return (Array.isArray(job.receipts) ? job.receipts : []).find((r) => r && r.clientRef === k) || null;
}

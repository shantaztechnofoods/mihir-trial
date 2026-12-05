// Pure helper for the Super Admin "Correct stock" form in ItemDetailModal.
// The write itself is handleInventoryCorrection (handlers.js) — unchanged.

// Only a Super Admin who also holds inventory.adjust may correct stock.
// handleInventoryCorrection refuses anyone but super_admin on its own.
export function canCorrectStock(role, canDo = () => false) {
  return role === "super_admin" && !!canDo("inventory", "adjust");
}

// Validates the form and builds the "Current X → New Y (diff ±Z)" preview.
export function stockCorrectionPreview(current, newQtyRaw, reasonRaw) {
  const cur = Number(current) || 0;
  const raw = String(newQtyRaw ?? "").trim();
  const reason = String(reasonRaw ?? "").trim();
  const newQty = raw === "" ? NaN : Number(raw);
  if (!Number.isFinite(newQty)) return { valid: false, newQty: null, diff: null, label: "", error: "Enter the new quantity." };
  if (newQty < 0) return { valid: false, newQty, diff: null, label: "", error: "Quantity cannot be negative." };
  const diff = Math.round((newQty - cur) * 1000) / 1000;
  const sign = diff > 0 ? "+" : diff < 0 ? "−" : "±";
  const label = `Current ${cur} → New ${newQty} (diff ${sign}${Math.abs(diff)})`;
  if (diff === 0) return { valid: false, newQty, diff, label, error: "New quantity is the same as current stock." };
  if (!reason) return { valid: false, newQty, diff, label, error: "Enter a reason." };
  return { valid: true, newQty, diff, label, error: "" };
}

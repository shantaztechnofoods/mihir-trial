// Outward History "Qty" cell. Quantities in different units (pcs, kg, m…)
// must never be added together: one unit → "12 pcs"; mixed units →
// "3 items", with the per-unit totals in the tooltip.
export function historyQtyLabel(items) {
  if (!Array.isArray(items) || items.length === 0) return null;
  const byUnit = new Map();
  for (const i of items) {
    if (!i) continue;
    const unit = String(i.unit || "").trim() || "units";
    const q = Number(i.issueQty) || 0;
    byUnit.set(unit, Math.round(((byUnit.get(unit) || 0) + q) * 10000) / 10000);
  }
  if (byUnit.size === 0) return null;
  const parts = [...byUnit.entries()].map(([u, q]) => `${q} ${u}`);
  const title = parts.join(" · ");
  if (byUnit.size === 1) return { text: parts[0], title };
  const n = items.filter(Boolean).length;
  return { text: `${n} item${n !== 1 ? "s" : ""}`, title };
}

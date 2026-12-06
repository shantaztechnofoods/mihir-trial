// Vendor ↔ PO matching. Pure functions — no React, no Supabase — so they can be
// unit-tested from Node (tests/vendorsPending.test.mjs).
//
// A PO belongs to a vendor by its vendorId first. Only a PO without a vendorId
// (older rows) falls back to the vendor name, so renaming a vendor keeps its
// PO count and history.

export const normVendorName = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();

export function poBelongsToVendor(po, vendor) {
  if (!po || !vendor) return false;
  if (po.vendorId) return po.vendorId === vendor.id;
  return !!vendor.name && normVendorName(po.vendor) === normVendorName(vendor.name);
}

export function posForVendor(pos, vendor) {
  return (pos || []).filter((p) => poBelongsToVendor(p, vendor));
}

// PO count per vendor id, one pass over the POs.
export function poCountsByVendorId(pos, vendors) {
  const ids = new Set((vendors || []).map((v) => v.id));
  const byName = new Map();
  for (const v of vendors || []) {
    const k = normVendorName(v.name);
    if (k && !byName.has(k)) byName.set(k, v.id);
  }
  const counts = {};
  for (const p of pos || []) {
    if (!p) continue;
    const id = p.vendorId ? (ids.has(p.vendorId) ? p.vendorId : null) : byName.get(normVendorName(p.vendor));
    if (id != null) counts[id] = (counts[id] || 0) + 1;
  }
  return counts;
}

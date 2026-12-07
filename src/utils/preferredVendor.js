// src/utils/preferredVendor.js — the vendor name to pre-fill for an item
// (Inward: fewer repeated taps, owner approval 2026-12-05).
// Order: vendorLinks "Preferred" → single vendorId → legacy item.vendor name.
// Returns "" when the item has no preferred vendor.
export function preferredVendorName(item, vendorList = []) {
  if (!item) return "";
  const list = Array.isArray(vendorList) ? vendorList : [];
  // vendor_links is jsonb: a non-list value ({} / a string) used to crash
  // Inward's item pick with ".find is not a function"; null vendors too.
  const links = Array.isArray(item.vendorLinks) ? item.vendorLinks : [];
  const link = links.find((l) => l && l.role === "Preferred");
  if (link) {
    const v = list.find((x) => x && x.id === link.vendorId);
    if (v?.name || link.vendorName) return v?.name || link.vendorName;
  }
  if (item.vendorId) {
    const v = list.find((x) => x && x.id === item.vendorId);
    if (v?.name) return v.name;
  }
  return item.vendor && item.vendor !== "—" ? String(item.vendor) : "";
}

// SHANTAZ ERP — Inward vendor pre-fill (pure, unit-tested).
// Pre-fill only the item's PREFERRED vendor (owner approval 2026-12-05).
// Since #404 a Supabase item's `vendor` is filled from its first vendor link
// even when that link is only "Approved"; preferredVendorName() falls back to
// item.vendor, so Inward started pre-filling a non-preferred vendor. An item
// with vendor links but no Preferred link pre-fills nothing (old behaviour).
// Legacy items without links keep their typed item.vendor.
import { preferredVendorName } from "../../utils/preferredVendor.js";

export function inwardPrefillVendor(item, vendorList = []) {
  if (!item) return "";
  const links = Array.isArray(item.vendorLinks) ? item.vendorLinks.filter(Boolean) : [];
  if (links.length && !links.some((l) => l.role === "Preferred") && !item.vendorId) return "";
  return preferredVendorName(item, vendorList);
}

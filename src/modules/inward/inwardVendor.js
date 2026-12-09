// SHANTAZ ERP — Inward vendor pre-fill (pure, unit-tested).
// Pre-fill the item's vendor by PREFERENCE ORDER: 1st (Preferred) → 2nd (Approved) →
// 3rd (Backup) link (utils/vendorPreference.js). The CURRENT vendor-list name wins over
// the name stored in the link. 2026-12-07: the 1st/2nd/3rd ranking is honoured here too;
// before, an item with no 1st preference pre-filled nothing (190632c, report 09 B1). That
// fix's point stays: the SAVED order (or item.vendor, which fromRow takes from the first
// saved link) never decides — a 3rd preference is never picked over a 2nd.
// Links with no known role fall back to the item's own vendorId; legacy items without
// links keep their typed item.vendor (preferredVendorName).
import { preferredVendorName } from "../../utils/preferredVendor.js";
import { sortVendorLinks, VENDOR_ROLE_RANK } from "../../utils/vendorPreference.js";
import { sameId } from "../../utils/sameId.js";

export function inwardPrefillVendor(item, vendorList = []) {
  if (!item) return "";
  const list = Array.isArray(vendorList) ? vendorList : [];
  const all = Array.isArray(item.vendorLinks) ? item.vendorLinks.filter(Boolean) : [];
  for (const l of sortVendorLinks(all)) {
    if (VENDOR_ROLE_RANK[l.role] == null) break;   // sorted: only unknown roles are left
    const v = list.find((x) => x && sameId(x.id, l.vendorId));
    const name = v?.name || l.vendorName;
    if (name) return String(name);
  }
  if (all.length && !item.vendorId) return "";
  return preferredVendorName(item, vendorList);
}

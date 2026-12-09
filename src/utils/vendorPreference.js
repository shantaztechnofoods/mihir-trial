// SHANTAZ ERP — vendor 1st / 2nd / 3rd preference per item (pure, unit-tested).
// The ranking has lived in items.vendor_links (migration 002) since the first build
// (8e3687c, 2026-05-28) as the link role: Preferred = 1st, Approved = 2nd, Backup = 3rd.
// Every screen sorts linked vendors with this order (Item form, item popup, Low Stock,
// PO wizard, Vendor PO wizard, Inward pre-fill, reports). Stored values never change;
// this file only names the rank in the owner's words. Owner, 7 Dec 2026 17:10: old logic
// is never removed — tests/vendorPreference.test.mjs + tests/e2e/vendor-preference.mjs.
export const VENDOR_ROLES = ["Preferred", "Approved", "Backup"];
export const VENDOR_ROLE_RANK = { Preferred: 0, Approved: 1, Backup: 2 };
const SHORT = { Preferred: "1st", Approved: "2nd", Backup: "3rd" };

// "1st" / "2nd" / "3rd" ("" for an unknown role).
export function vendorRankShort(role) {
  return SHORT[role] || "";
}

// "1st Preference" / "2nd Preference" / "3rd Preference" ("" for an unknown role).
export function vendorRankLabel(role) {
  return SHORT[role] ? `${SHORT[role]} Preference` : "";
}

// Item-form option text, e.g. "1st Preference (Preferred)".
export function vendorRoleOptionLabel(role) {
  return SHORT[role] ? `${vendorRankLabel(role)} (${role})` : String(role || "");
}

// Linked vendors in preference order: 1st, 2nd, 3rd, then unknown roles; ties keep their
// saved order. A non-list (corrupt jsonb) gives []; null entries are dropped.
export function sortVendorLinks(links) {
  if (!Array.isArray(links)) return [];
  return links
    .filter((l) => l && typeof l === "object")
    .map((l, i) => [l, i])
    .sort((a, b) => ((VENDOR_ROLE_RANK[a[0].role] ?? 3) - (VENDOR_ROLE_RANK[b[0].role] ?? 3)) || a[1] - b[1])
    .map(([l]) => l);
}

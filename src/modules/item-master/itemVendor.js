// SHANTAZ ERP — Item Master vendor name (pure, unit-tested).
// The Vendor column / sort / search / export show the Preferred (else first)
// linked vendor. The CURRENT name from the vendor list wins over the name
// stored in the link (vendor_links[].vendorName), so a renamed vendor shows its
// new name; the stored name / item.vendor is only the fallback for a vendor
// that is no longer in the list or a legacy item without links.
export function vendorNameFromList(links, vendorList) {
  if (!Array.isArray(links) || !links.length) return "";
  const l = links.find((x) => x && x.role === "Preferred") || links[0];
  if (!l?.vendorId) return "";
  return (vendorList || []).find((v) => v.id === l.vendorId)?.name || "";
}

export function itemVendorName(item, vendorList) {
  if (!item) return "";
  return vendorNameFromList(item.vendorLinks, vendorList) || item.vendor || "";
}

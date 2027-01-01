// src/modules/machine-tracker/storePartSerials.js — 2027-01-01 (owner 10:34: "सीरियल भी देख सकना चाहिए वो ... तो सीरियल में
// एडिट भी कर सकना चाहिए। ... वो पुराने गलत डाले थे ना, वो नए वाले उनसे डलवाऊंगा"). The store may correct / add the PART
// serial numbers of critical parts (never the machine's main serial, BOM or identity). Mirrors the database rule of
// migration 119 (store_part_serial_editor): an active non-admin login with outward.bom AND (inward.submit OR the
// Stores department) — by default the Store Manager only (Production has outward.bom but not inward.submit).
// Pure: no React, no DOM, no database. The database functions stay the authority.
export const isStorePartSerialEditor = (user, canDo) => !!user && user.status !== "disabled"
  && !["super_admin", "Admin"].includes(user.role) && typeof canDo === "function"
  && !!canDo("outward", "bom")
  && (!!canDo("inward", "submit") || (Array.isArray(user.departments) && user.departments.includes("Stores")));

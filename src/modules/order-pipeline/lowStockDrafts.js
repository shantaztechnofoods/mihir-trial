// src/modules/order-pipeline/lowStockDrafts.js — "Create draft POs for low stock" (IDEA-1, 2026-12-11).
// Pure helpers, no React. ADD-only: nothing here changes an existing PO rule.
//   * groupLowStockByVendor — the Low Stock column's items grouped by each item's default vendor
//     (the 1st linked vendor in preference order, the same one "+ Create PO" pre-selects).
//     An item with no vendor, or whose vendor is not in the Vendor list, goes to `unassigned`
//     and is never ordered. An item whose suggested qty is 0 goes to `nothingToOrder`.
//   * lowStockRecommendedQty — the Low Stock card's "Recommended" qty, max(2×min − stock, min). ONE source:
//     the card, the order-qty modal, "+ Create PO" and the drafts all use it (manager decision 2026-12-11: no new number).
//   * suggestedDraftQty     — the draft line qty = that same Recommended qty (0 when it is not a positive number).
//   * buildDraftPO          — one DRAFT PO (status "draft") shaped exactly like the PO wizard's
//     Save Draft; it is saved through the existing handleCreatePO path, so PO numbering, the
//     po_created audit and approval stay as they are. Drafts are never sent or approved here.
//   * createLowStockDrafts  — creates the drafts one after another through that same path.
import { sortVendorLinks } from "../../utils/vendorPreference.js";
import { DEFAULT_PURCHASE_TYPE_KEY, calculateGSTBreakdown, getPurchaseType, todayIso } from "../../utils/gst.js";
import { isoToDisplayDate } from "../../utils/parseDate.js";
import { normalizePOSettings } from "../../utils/poTemplate.js";
import { poLineAmount } from "./poMath.js";

export const LOW_STOCK_DRAFTS_BUTTON = "Create draft POs for low stock";
export const LOW_STOCK_DRAFTS_TITLE = "Draft POs for low stock";
export const LOW_STOCK_DRAFTS_CONFIRM = "Create draft POs";
export const LOW_STOCK_DRAFTS_UNASSIGNED = "Unassigned (no vendor) — not created";
export const LOW_STOCK_DRAFTS_NOTE = "Draft from Low Stock";
export const LOW_STOCK_DRAFTS_AUDIT = "po_low_stock_drafts";

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

/** Only a login with Order Pipeline → Create may use the button (same gate as "+ New PO"). */
export function canCreateLowStockDrafts(canDo) {
  return typeof canDo === "function" && canDo("pipeline", "create") === true;
}

/**
 * The Low Stock card's "Recommended" order qty: max(2×min − stock, min).
 * Kept exactly as the card has always worked it out (same expression, no rounding, no coercion), so the
 * number on the card does not change. The card, the order-qty modal, "+ Create PO" and the draft POs all call this.
 */
export function lowStockRecommendedQty(item) {
  return Math.max(item.min * 2 - item.stock, item.min);
}

/** Draft line qty = the card's Recommended qty; 0 when that is not a positive number (nothing to order). */
export function suggestedDraftQty(item) {
  const q = lowStockRecommendedQty(item || {});
  return Number.isFinite(q) && q > 0 ? q : 0;
}

/** Rate for the draft line: last purchase rate, else the item's default rate, else 0 (same order as the PO wizard). */
export function draftLineRate(item) {
  const last = num(item?.lastPurchaseRate);
  if (last > 0) return last;
  const def = num(item?.defaultPurchaseRate);
  return def > 0 ? def : 0;
}

/**
 * The item's default vendor as a Vendor-list entry, or null.
 * 1st linked vendor in preference order (Preferred → Approved → Backup), else the legacy
 * single vendorId / vendor name. Never falls back to "the first vendor in the list".
 */
export function resolveDefaultVendor(item, vendorList = []) {
  const list = Array.isArray(vendorList) ? vendorList.filter(Boolean) : [];
  const byId = (id) => (id == null || id === "" ? null : list.find((v) => String(v.id) === String(id)) || null);
  const byName = (name) => {
    const n = String(name || "").trim().toLowerCase();
    if (!n || n === "—") return null;
    return list.find((v) => String(v.name || "").trim().toLowerCase() === n) || null;
  };
  const link = sortVendorLinks(item?.vendorLinks)[0];
  if (link) return byId(link.vendorId) || byName(link.vendorName);
  return byId(item?.vendorId) || byName(item?.vendor);
}

/**
 * Group low-stock items by default vendor.
 * @returns {{ groups: Array<{vendor, items: Array<{item, qty, rate}>}>, unassigned: Array<{item, qty}>, nothingToOrder: Array<{item}> }}
 * Groups are sorted by item count (most first), then vendor name; items keep their order.
 */
export function groupLowStockByVendor(lowItems, vendorList = []) {
  const byVendor = new Map();
  const unassigned = [];
  const nothingToOrder = [];
  const seen = new Set();
  for (const item of Array.isArray(lowItems) ? lowItems : []) {
    if (!item || !item.code || seen.has(item.code)) continue;
    seen.add(item.code);
    const qty = suggestedDraftQty(item);
    if (qty <= 0) { nothingToOrder.push({ item }); continue; }
    const vendor = resolveDefaultVendor(item, vendorList);
    if (!vendor) { unassigned.push({ item, qty }); continue; }
    const key = String(vendor.id ?? vendor.name);
    if (!byVendor.has(key)) byVendor.set(key, { vendor, items: [] });
    byVendor.get(key).items.push({ item, qty, rate: draftLineRate(item) });
  }
  const groups = [...byVendor.values()].sort(
    (a, b) => b.items.length - a.items.length || String(a.vendor.name).localeCompare(String(b.vendor.name)),
  );
  return { groups, unassigned, nothingToOrder };
}

/** Total of a group's lines (qty × rate), before GST. */
export function groupSubtotal(group) {
  return (group?.items || []).reduce((s, l) => s + l.qty * l.rate, 0);
}

/** Lines of a group whose rate is ₹0 (the preview flags them; the same rule as the PO wizard's ₹0 check). */
export function zeroRateDraftLines(group) {
  return (group?.items || []).filter((l) => !(l.rate > 0));
}

/**
 * One DRAFT PO for a vendor group, shaped like the PO wizard's Save Draft payload.
 * categoryOf(code) gives the Item Master category (lines need it); settings gives the active company / template.
 */
export function buildDraftPO(group, { settings = {}, categoryOf = () => "Other" } = {}) {
  const cfg = normalizePOSettings(settings);
  const lineItems = (group?.items || []).map(({ item, qty, rate }) => ({
    code: item.code, name: item.name, category: item.category || categoryOf(item.code) || "Other",
    unit: item.unit, qty, rate, amount: qty * rate,
    designFile: item.designFile || "", designName: item.designName || "", attachDesign: false,
    gstRate: item.gstRate != null ? Number(item.gstRate) : 0,
  }));
  const purchaseType = DEFAULT_PURCHASE_TYPE_KEY;
  const subtotal = lineItems.reduce((s, l) => s + poLineAmount(l), 0);
  const { cgst, sgst, igst, gst, total } = calculateGSTBreakdown(subtotal, purchaseType, lineItems);
  const poDate = todayIso();
  return {
    vendor: group.vendor.name,
    vendorId: group.vendor.id ?? null,
    priority: (group.items || []).some(({ item }) => item.status === "critical") ? "urgent" : "high",
    delivery: "",
    notes: LOW_STOCK_DRAFTS_NOTE,
    lineItems,
    companyId: cfg.activeCompanyId,
    template: cfg.template,
    purchaseType,
    poDate,
    subtotal, gst, cgst, sgst, igst,
    amount: total,
    status: "draft",
    gstType: getPurchaseType(purchaseType)?.gstType || null,
    date: isoToDisplayDate(poDate),
  };
}

/**
 * Create the drafts one after another through the existing PO-create path.
 *   getCreatePO()   → the current handleCreatePO (re-read before each PO, so the PO number comes from fresh state)
 *   afterEach(id)   → awaited after each saved PO (the page waits until the new PO is on screen)
 * Refuses everything when the login may not create POs. A failed PO is reported, the rest still go.
 * @returns {Promise<{ refused?: boolean, created: string[], failed: Array<{vendor: string, error: string}> }>}
 */
export async function createLowStockDrafts(groups, { canDo, getCreatePO, settings, categoryOf, afterEach } = {}) {
  if (!canCreateLowStockDrafts(canDo)) return { refused: true, created: [], failed: [] };
  const created = [];
  const failed = [];
  for (const group of Array.isArray(groups) ? groups : []) {
    if (!group?.vendor || !group.items?.length) continue;
    const draft = buildDraftPO(group, { settings, categoryOf });
    let res;
    try {
      const create = typeof getCreatePO === "function" ? getCreatePO() : null;
      res = create ? await create(draft) : { success: false, error: "PO create is not available" };
    } catch (e) {
      res = { success: false, error: e?.message || String(e) };
    }
    if (res && res.success && res.id) {
      created.push(res.id);
      if (typeof afterEach === "function") { try { await afterEach(res.id); } catch { /* keep going */ } }
    } else {
      failed.push({ vendor: group.vendor.name, error: res?.error || "Not saved" });
    }
  }
  return { created, failed };
}

/** The one summary audit row written after the batch (each PO also writes its own po_created). */
export function lowStockDraftsAuditEntry({ created = [], failed = [], unassigned = [] } = {}) {
  return {
    type: LOW_STOCK_DRAFTS_AUDIT,
    module: "Purchase",
    action: `Draft POs from low stock: ${created.length} created${created.length ? ` (${created.join(", ")})` : ""}`,
    ref: created[0] || null,
    details: {
      created,
      failedVendors: failed.map((f) => f.vendor),
      unassignedItems: unassigned.map((u) => u.item?.code).filter(Boolean),
    },
  };
}

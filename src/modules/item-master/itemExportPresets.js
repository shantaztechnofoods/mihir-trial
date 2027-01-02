// SHANTAZ ERP — Item Master ONE Export presets (owner 2027-01-01 18:08–18:11: "ek import or ek export").
// Pure; loaded only with the Export dialog chunk (ItemExportDialog.jsx).
// Export presets shown first in the single Export dialog. "full" is the old header Export, unchanged: the same
// columns, the rows the table shows (filters + sort), file item-master-<date>.xlsx. The others are sheet exports
// (Nickname first + hidden meta sheet), which only Super Admin / Admin may use (itemSheetAllowed).
import { displayItemCode } from "../../utils/itemCode.js";   // owner 2027-01-02 16:36: placeholder → empty Code cell
export const EXPORT_PRESETS = Object.freeze([
  { id: "stock", label: "Stock", hint: "Nickname, name, code, stock and unit", keys: ["name", "code", "stock", "unit"], withData: true, file: "stock", sheet: true },
  { id: "min", label: "Minimum stock", hint: "Nickname, name, code, minimum stock and unit", keys: ["name", "code", "min", "unit"], withData: true, file: "minimum-stock", sheet: true },
  { id: "full", label: "Full item list", hint: "Every item with code, stock, rate, status, vendor and location", keys: null, withData: true, file: "item-master", sheet: false },
  { id: "blank", label: "Blank template", hint: "Only the column headers, to fill in and import", keys: ["name", "code", "stock", "unit", "category", "min"], withData: false, file: "item-template", sheet: true },
]);
export function exportPresetsFor(canSheet) {
  return EXPORT_PRESETS.filter((p) => canSheet || !p.sheet);
}
// The old header Export rows, exactly as before (moved here from InventoryPage).
export function fullItemListRows(list) {
  return (list || []).map((i) => ({ Code: displayItemCode(i.code), Name: i.name, Category: i.category, Unit: i.unit, Stock: i.stock, Min: i.min, "Rate ₹": i.lastPurchaseRate || 0, Status: i.status, Critical: i.isCritical ? "Yes" : "", Vendor: i.vendor || "", Location: i.location || "" }));
}

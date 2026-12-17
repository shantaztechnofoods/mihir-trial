// SHANTAZ ERP — vendors module writes (folder-replace Phase C, docs/SHELL-CONTEXT.md).
// Moved verbatim from src/app/App.jsx (via the former modules/purchase/handlers.js); App.jsx calls
// createVendorsHandlers(shell) every render, right after it builds the shell object, and wires the
// returned handlers into the pages exactly as before.
import { createVendor, updateVendor, archiveVendor, restoreVendor, listVendors } from "../../stores/vendorsStore.js";
import { reclassifyImportRows, normVendorKey, ARCHIVED_MATCH_MESSAGE } from "./vendorImport.js";
import { isStaleList } from "../../utils/fetchAll.js";
import { sameId } from "../../utils/sameId.js";
import { posForVendor } from "./vendorMatch.js";
import { makeInFlight } from "../../utils/inFlight.js";
import { settle } from "../../utils/settle.js";

// Used only when the shell has no inFlightRef (unit-test harnesses); App.jsx always passes one.
const FALLBACK_IN_FLIGHT = makeInFlight();

export function createVendorsHandlers(shell) {
  const { canDo, inFlightRef, items, logAudit, notSaved, pos, saveFailed, setVendorList, vendorList } = shell;
  // Hunt (po-vendors, 2026-12-07): the vendors.* permission is checked inside the handler as well as on the
  // button (same as the PO handlers), and Add / Edit hold an in-flight lock so a double tap cannot create
  // the vendor twice. Archive / Restore are already locked by App.jsx (`guarded.deleteVendor` / `restoreVendor`).
  // Without a canDo function (unit-test harnesses) nothing is refused, as before.
  const denied = (action) => typeof canDo === "function" && !canDo("vendors", action);
  const refuse = (what, error) => { notSaved(what, error); return { success: false, error }; };
  const locked = (key, fn) => (inFlightRef?.current || FALLBACK_IN_FLIGHT).run(key, fn);

  // ── Vendor handlers ── (routed through vendorsStore: Supabase when enabled, localStorage otherwise)
  const handleAddVendor = (v) => {
    if (denied("add")) return Promise.resolve(refuse("Vendor add", "you do not have permission to add vendors."));
    return locked("vendor-add", () => addVendor(v));
  };
  const addVendor = async (v) => {
    const res = await settle(createVendor(v));
    if (!res.success) { notSaved("Vendor add", res.error); return { success: false, error: res.error }; }
    setVendorList((prev) => [...prev, res.vendor]);
    logAudit({ type: "vendor_add", module: "Vendor", action: `Vendor Added: ${res.vendor.name}`, ref: res.vendor.name, vendor: res.vendor.name });
    return { success: true, vendor: res.vendor };
  };

  const handleEditVendor = (upd) => {
    if (denied("edit")) return Promise.resolve(refuse("Vendor edit", "you do not have permission to edit vendors."));
    return locked(`vendor-edit:${upd?.id ?? ""}`, () => editVendor(upd));
  };
  const editVendor = async (upd) => {
    const res = await settle(updateVendor(upd));
    if (!res.success) { notSaved("Vendor edit", res.error); return { success: false, error: res.error }; }
    setVendorList((prev) => prev.map((v) => v.id === res.vendor.id ? res.vendor : v));
    logAudit({ type: "vendor_edit", module: "Vendor", action: `Vendor Updated: ${res.vendor.name}`, ref: res.vendor.name, vendor: res.vendor.name });
    return { success: true, vendor: res.vendor };
  };

  // Phase 4: vendor delete = hard delete when unused, archive when referenced.
  // Owner rule (2026-11-05): a vendor is never deleted — it is always
  // ARCHIVED (hidden from lists and selectors, kept for PO / item history)
  // and comes back from Vendors → Archived (N).
  const handleDeleteVendor = async (id) => {
    if (denied("delete")) return refuse("Vendor archive", "you do not have permission to archive vendors.");
    const v = vendorList.find((x) => x.id === id);
    if (!v) return { success: false, error: "vendor not found" };
    const hasPOs           = posForVendor(pos, v).length > 0;
    const hasLinkedItems   = Object.values(items).some((arr) => (arr || []).some((it) =>
      (it.vendorLinks || []).some((l) => l.vendorId === v.id) || it.vendor === v.name
    ));
    const res = await settle(archiveVendor(v));
    if (!res.success) { saveFailed("Vendor archive", res.error); return { success: false, error: res.error }; }
    setVendorList((prev) => prev.map((x) => x.id === id ? (res.vendor || { ...v, archived: true }) : x));
    logAudit({
      type: "vendor_archived", module: "Vendor",
      action: `Vendor Archived: ${v.name}${hasPOs || hasLinkedItems ? ` (referenced by ${hasPOs ? "POs" : ""}${hasPOs && hasLinkedItems ? " + " : ""}${hasLinkedItems ? "items" : ""})` : ""}`,
      ref: v.name, vendor: v.name,
    });
    return { success: true, mode: "archived" };
  };

  const handleRestoreVendor = async (v) => {
    if (!v) return { success: false, error: "vendor not found" };
    if (denied("delete")) return refuse("Vendor restore", "you do not have permission to restore vendors.");
    const res = await settle(restoreVendor(v));
    if (!res.success) { saveFailed("Vendor restore", res.error); return { success: false, error: res.error }; }
    setVendorList((prev) => prev.map((x) => x.id === v.id ? (res.vendor || { ...v, archived: false }) : x));
    logAudit({ type: "vendor_restored", module: "Vendor", action: `Vendor Restored: ${v.name}`, ref: v.name, vendor: v.name });
    return { success: true };
  };

  // Per-row vendor import. Replaces the previous all-or-nothing bulk insert so a single
  // failing row no longer kills the whole batch. Rows tagged _status:"update" merge
  // missing fields into the existing vendor (operator requirement #5); rows tagged
  // _status:"ready" become new vendors. Returns { imported, updated, failed, failures }
  // so the toast can show "Imported X · Updated Y · Failed Z".
  // 2026-12-17 (data-safety hunt #11, owner 16:40): one import at a time (in-flight lock — a second
  // tap / second import gets "Already saving"), each row under its own record lock, and every row
  // checked again against a FRESH vendor list read right before the import (another device may have
  // added the same vendor since the file was read): a "new" row whose name now exists fills that
  // vendor's blank fields instead of creating a second one.
  const handleBulkAddVendors = (importRows) => locked("vendor-import", () => bulkAddVendors(importRows));
  const bulkAddVendors = async (importRowsIn) => {
    let imported = 0, updated = 0, failed = 0;
    const failures = [];
    if (!Array.isArray(importRowsIn) || importRowsIn.length === 0) {
      return { imported, updated, failed, failures };
    }
    if (denied("add")) {
      notSaved("Vendor import", "you do not have permission to add vendors.");
      return { imported, updated, failed: importRowsIn.length, failures: importRowsIn.map((r) => ({ name: r?.name, error: "no permission" })) };
    }
    const fresh = await settle(Promise.resolve(listVendors()).then((list) => (Array.isArray(list) && !isStaleList(list) ? { success: true, list } : { success: false, error: "could not read the latest vendor list" })));
    if (!fresh.success) {
      notSaved("Vendor import", `${fresh.error} — nothing was imported. Please try again.`);
      return { imported, updated, failed: importRowsIn.length, failures: importRowsIn.map((r) => ({ name: r?.name, error: fresh.error })) };
    }
    const freshList = fresh.list;
    const importRows = reclassifyImportRows(importRowsIn, freshList);
    const vendorById = (id) => freshList.find((v) => sameId(v.id, id)) || vendorList.find((v) => sameId(v.id, id));
    const buildNewVendor = (r) => ({
      id:            r._localId || `V${Date.now().toString(36)}${Math.random().toString(36).slice(2,5)}`,
      name:          r.name,
      contactPerson: r.contactPerson || "",
      phone:         r.phone         || "",
      email:         r.email         || "",
      gst:           r.gst           || "",
      address:       r.address       || "",
      location:      r.location      || "",
      category:      r.category      || "",
      paymentTerms:  r.paymentTerms  || "30 days",
      status:        "active",
      priority:      "Approved",
      leadDays:      0,
      performance:   0,
      notes:         "",
      rating:        4.0,
      years:         1,
      annualValue:   "₹0",
      poCount:       0,
    });
    for (const row of importRows) {
      try {
        if (row._status === "archived") { failed++; failures.push({ name: row.name, error: ARCHIVED_MATCH_MESSAGE }); continue; }
        if (row._status === "duplicate") continue;   // same name twice in this import: the first row covers it
        if (row._status === "update" && row._existingId) {
          // Merge "missing fields only" — never overwrite a field that already has data.
          const existing = vendorById(row._existingId);
          if (!existing) { failed++; failures.push({ name: row.name, error: "existing vendor not found" }); continue; }
          if (existing.archived) { failed++; failures.push({ name: row.name, error: "matches an archived vendor — restore it first" }); continue; }
          const fillIfBlank = (key) => existing[key] && String(existing[key]).trim() ? existing[key] : (row[key] || existing[key] || "");
          const merged = {
            ...existing,
            contactPerson: fillIfBlank("contactPerson"),
            phone:         fillIfBlank("phone"),
            email:         fillIfBlank("email"),
            gst:           fillIfBlank("gst"),
            address:       fillIfBlank("address"),
            location:      fillIfBlank("location"),
            category:      fillIfBlank("category"),
            paymentTerms:  fillIfBlank("paymentTerms"),
          };
          // Skip the network call if nothing actually changed
          const dirty = ["contactPerson","phone","email","gst","address","location","category","paymentTerms"]
            .some((k) => (existing[k] || "") !== (merged[k] || ""));
          if (!dirty) { continue; }
          const ures = await locked(`vendor-edit:${merged.id ?? ""}`, () => settle(updateVendor(merged)));
          if (ures?.success) {
            updated++;
            // A vendor only the fresh list had (saved on another device) is added, never dropped from the list.
            setVendorList((prev) => (prev.some((v) => sameId(v.id, merged.id)) ? prev.map((v) => (sameId(v.id, merged.id) ? (ures.vendor || merged) : v)) : [...prev, ures.vendor || merged]));
            logAudit({ type: "vendor_edit", module: "Vendor", action: `Vendor Updated via Import: ${merged.name}`, ref: merged.name, vendor: merged.name });
          } else {
            failed++; failures.push({ name: row.name, error: ures?.error || "update failed" });
          }
        } else {
          const newVendor = buildNewVendor(row);
          const cres = await locked(`vendor-import-row:${normVendorKey(newVendor.name)}`, () => settle(createVendor(newVendor)));
          if (cres?.success) {
            imported++;
            setVendorList((prev) => [...prev, cres.vendor || newVendor]);
            logAudit({ type: "vendor_add", module: "Vendor", action: `Vendor Imported: ${newVendor.name}`, ref: newVendor.name, vendor: newVendor.name });
          } else {
            failed++; failures.push({ name: row.name, error: cres?.error || "create failed" });
          }
        }
      } catch (e) {
        failed++; failures.push({ name: row?.name, error: e?.message || String(e) });
      }
    }
    if (failures.length) saveFailed("Vendor import (some rows)", failures);
    return { imported, updated, failed, failures };
  };

  return { handleAddVendor, handleEditVendor, handleDeleteVendor, handleRestoreVendor, handleBulkAddVendors };
}

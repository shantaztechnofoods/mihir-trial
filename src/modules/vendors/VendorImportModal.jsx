// src/modules/vendors/VendorImportModal.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useRef } from "react";
import { parseRows as vendorParseRows } from "./vendorImport.js";
import { loadXLSX } from "../../shared/loadXlsx.js";
import { Btn } from "../../shared/ui/primitives.jsx";

// ─── VENDOR IMPORT MODAL ──────────────────────────────────────────────────────

export function VendorImportModal({ vendorList, onImport, onClose, busy = false }) {
  const fileRef = useRef(null);
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  const [rows,      setRows]      = useState(null);
  const [fileName,  setFileName]  = useState("");
  const [error,     setError]     = useState("");

  // Header → field mapping, address merging and Credit Days normalisation all live
  // in src/utils/vendorImport.js so they are unit-testable from Node against the
  // operator's real accounting-sheet column headers. See FIELD_MAP in that file.

  const parseFile = async (file) => {
    setError(""); setRows(null); setFileName(file.name);
    try {
      const data  = await file.arrayBuffer();
      const XLSX  = await loadXLSX();
      const wb    = XLSX.read(data, { type: "array" });
      const ws    = wb.Sheets[wb.SheetNames[0]];
      const raw   = XLSX.utils.sheet_to_json(ws, { defval: "" });
      if (!raw.length) { setError("The file appears to be empty."); return; }

      // Classify rows using the shared util (pure, Node-testable). Result entries
      // carry _status="ready" (new vendor) or _status="update" (existing — only
      // blank fields will be filled in by handleBulkAddVendors).
      const parsed = vendorParseRows(raw, vendorList);
      setRows(parsed);
    } catch {
      setError("Could not read the file. Make sure it is a valid CSV or Excel (.xlsx) file.");
    }
  };

  const readyCount  = (rows || []).filter((r) => r._status === "ready").length;
  const updateCount = (rows || []).filter((r) => r._status === "update").length;
  const archivedCount = (rows || []).filter((r) => r._status === "archived").length;

  const handleImport = () => {
    if (busy) return;   // 2026-12-17 (hunt #11): the import is already running
    const toImport = (rows || []).filter((r) => r._status === "ready" || r._status === "update");
    // Pass rows-with-status to the App-side processor so each row is created OR
    // merged into the existing vendor independently. One bad row can no longer kill
    // the whole batch (operator requirement #4).
    const importRows = toImport.map((r, i) => ({
      _status:     r._status,
      _existingId: r._existingId || null,
      _localId:    `V${Date.now().toString(36)}${i.toString(36)}`,
      name:          r.name,
      contactPerson: r.contactPerson,
      phone:         r.phone,
      email:         r.email,
      gst:           r.gst,
      address:       r.address,
      location:      r.location,
      category:      r.category,
      paymentTerms:  r.paymentTerms || "30 days",
    }));
    onImport(importRows, readyCount, updateCount);
  };

  return (
    <div className="modal-backdrop fk fixed inset-0 z-50 flex items-center justify-center p-4"
         style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}
         onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl overflow-hidden"
           style={{ background: "var(--surface-elevated)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 46%, transparent)", boxShadow: "0 32px 80px rgb(var(--fl-shade, 16 35 28) / 0.22)", animation: "slideUp 0.2s ease both" }}>

        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between flex-shrink-0">
          <div>
            <div className="text-sm font-black text-slate-900">Import Vendors</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Upload a CSV or Excel file exported from Google Sheets</div>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-slate-900 text-lg leading-none">✕</button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-5">

          {/* Column guide */}
          <div className="rounded-xl p-4 space-y-3" style={{ background: "color-mix(in srgb, var(--fl-action, #0B5D44) 11%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 30%, transparent)" }}>
            <div>
              <div className="text-[11px] font-semibold text-blue-300 mb-1.5">Supported columns — use these exact header names in your sheet</div>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { label: "Vendor Name",   req: true,  hint: "Required" },
                  { label: "Mobile Number", req: false, hint: "Optional" },
                  { label: "GST Number",    req: false, hint: "Optional" },
                  { label: "Address",       req: false, hint: "Optional" },
                  { label: "Contact Person",req: false, hint: "Optional" },
                  { label: "Email",         req: false, hint: "Optional" },
                  { label: "Location",      req: false, hint: "Optional" },
                  { label: "Category",      req: false, hint: "Optional" },
                ].map(({ label, req, hint }) => (
                  <div key={label} className="flex items-center gap-2">
                    <span className="text-[10px] font-mono font-semibold"
                          style={{ color: req ? "var(--fl-action-ink, #0B5D44)" : "var(--fl-muted, #4C6057)" }}>{label}</span>
                    <span className="text-[9px] px-1.5 py-0.5 rounded-full"
                          style={{ background: req ? "color-mix(in srgb, var(--fl-action, #0B5D44) 27%, transparent)" : "color-mix(in srgb, var(--fl-ink, #10231C) 4%, transparent)",
                                   color: req ? "var(--fl-action-ink, #0B5D44)" : "var(--fl-muted, #4C6057)",
                                   border: req ? "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 39%, transparent)" : "1px solid var(--fl-line, #C3CFC7)" }}>
                      {hint}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="text-[10px] text-slate-500 pt-1" style={{ borderTop: "1px solid var(--fl-line, #C3CFC7)" }}>
              Only <span className="text-blue-300 font-semibold">Vendor Name</span> is required. All other columns are optional — missing fields can be filled in later by editing the vendor.
            </div>
          </div>

          {/* Drop zone */}
          <div onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) parseFile(f); }}
               onDragOver={(e) => e.preventDefault()}
               onClick={() => fileRef.current?.click()}
               // Keyboard: the file input is hidden, so the drop zone itself is the button.
               role="button" tabIndex={0}
               onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.currentTarget.click(); } }}
               className="rounded-xl border-2 border-dashed cursor-pointer flex flex-col items-center justify-center py-10 transition-all"
               style={{ fontWeight: "inherit", borderColor: "var(--border-rim)" }}
               onMouseEnter={(e) => e.currentTarget.style.borderColor = "color-mix(in srgb, var(--fl-action, #0B5D44) 30%, transparent)"}
               onMouseLeave={(e) => e.currentTarget.style.borderColor = "color-mix(in srgb, var(--fl-ink, #10231C) 10%, transparent)"}>
            <input ref={fileRef} type="file" accept=".csv,.xlsx,.xls" className="hidden"
                   onChange={(e) => { const f = e.target.files[0]; if (f) parseFile(f); e.target.value = ""; }} />
            <div className="text-4xl mb-3">{fileName ? "📄" : "📂"}</div>
            <div className="text-sm font-semibold text-slate-900 mb-1">{fileName || "Click or drag file here"}</div>
            <div className="text-[11px] text-slate-500">Supports .csv and .xlsx (Excel) — exported from Google Sheets</div>
          </div>

          {error && (
            <div className="text-[11px] text-red-600 px-4 py-3 rounded-xl"
                 style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 14%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 30%, transparent)" }}>{error}</div>
          )}

          {/* Preview table */}
          {rows && rows.length === 0 && (
            <div className="text-center py-6 text-slate-500 text-sm">No valid vendor rows found in this file.</div>
          )}
          {rows && rows.length > 0 && (
            <div>
              <div className="flex items-center justify-between mb-3">
                <div className="text-[11px] font-semibold text-slate-500">{rows.length} row{rows.length !== 1 ? "s" : ""} detected</div>
                <div className="flex items-center gap-3 text-[10px]">
                  {readyCount  > 0 && <span className="font-bold text-green-700">{readyCount} new</span>}
                  {updateCount > 0 && <span className="font-bold text-yellow-300">{updateCount} existing — missing fields will be filled in</span>}
                  {archivedCount > 0 && <span className="font-bold text-red-600">{archivedCount} skipped — {archivedCount === 1 ? "matches an archived vendor" : "match archived vendors"}, restore first</span>}
                </div>
              </div>
              <div className="rounded-xl overflow-hidden" style={{ border: "1px solid var(--fl-line, #C3CFC7)" }}>
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)" }}>
                        {["Status","Vendor Name","Contact Person","Mobile","Email","GST"].map((h) => (
                          <th key={h} className="text-left text-[10px] font-semibold text-slate-500 px-3 py-2 whitespace-nowrap">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((r, i) => (
                        <tr key={i} style={{ borderTop: "1px solid var(--fl-line, #C3CFC7)" }}>
                          <td className="px-3 py-2.5 whitespace-nowrap">
                            {r._status === "archived"
                              ? <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full text-red-600" title={r._message} style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 14%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 30%, transparent)" }}>✕ {r._message}</span>
                              : r._status === "ready"
                              ? <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full text-green-700" style={{ background: "color-mix(in srgb, var(--fl-ok, #0B5D44) 14%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)" }}>✓ New</span>
                              : <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full text-yellow-300" style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 18%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 33%, transparent)" }}>↻ Update existing</span>}
                          </td>
                          <td className="px-3 py-2.5 text-[11px] font-semibold text-slate-900 whitespace-nowrap">{r.name}</td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-400 whitespace-nowrap">{r.contactPerson || <span style={{ color: "var(--text-faint)" }}>—</span>}</td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-400 whitespace-nowrap">{r.phone || <span style={{ color: "var(--text-faint)" }}>—</span>}</td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-400 max-w-[160px] truncate">{r.email || <span style={{ color: "var(--text-faint)" }}>—</span>}</td>
                          <td className="px-3 py-2.5 text-[11px] text-slate-400 whitespace-nowrap">{r.gst || <span style={{ color: "var(--text-faint)" }}>—</span>}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-between gap-3 flex-shrink-0">
          <div className="text-[10px] text-slate-600">
            {rows
              ? (readyCount + updateCount > 0
                  ? `${readyCount} new · ${updateCount} update${updateCount !== 1 ? "s" : ""}`
                  : "Nothing to import — every row had no Vendor Name.")
              : "Upload a file to preview and import"}
          </div>
          <div className="flex items-center gap-3">
            <Btn variant="ghost" size="sm" onClick={onClose}>Cancel</Btn>
            <button onClick={handleImport} disabled={busy || !rows || (readyCount + updateCount) === 0} aria-busy={busy}
                    className="text-xs font-black px-5 py-2 rounded-xl text-white transition-opacity"
                    style={{ background: "var(--fl-action, #0B5D44)", boxShadow: "0 1px 2px rgb(var(--fl-shade, 16 35 28) / 0.14)",
                             opacity: (busy || !rows || (readyCount + updateCount) === 0) ? 0.4 : 1,
                             cursor: (busy || !rows || (readyCount + updateCount) === 0) ? "not-allowed" : "pointer", color: "var(--fl-on-action, #FFFFFF)" }}>
              {busy ? "Importing…" : (() => {
                const total = readyCount + updateCount;
                return `Import${total > 0 ? ` ${total} Vendor${total !== 1 ? "s" : ""}` : ""}`;
              })()}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

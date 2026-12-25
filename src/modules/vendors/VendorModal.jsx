// src/modules/vendors/VendorModal.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useRef } from "react";
import { Btn, SaveLabel } from "../../shared/ui/primitives.jsx";
import { useDialogFocus } from "../../shared/ui/useDialogFocus.js";
import "./vendors.css";
import "./flow-vendors.css";   // Flow redesign (2026-12-24)

// ─── VENDOR MODAL ─────────────────────────────────────────────────────────────

export function VendorModal({ initialVendor, onSave, onClose, existingNames = [], saving = false }) {
  const isEdit = Boolean(initialVendor);
  // Real dialog for keyboard and screen readers: focus moves in, Tab stays inside, focus returns on close.
  const dlgRef = useRef(null);
  useDialogFocus(dlgRef);
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
  // fix/vendor-profile-form (2026-12-15): a vendor read from the database has leadDays / performance null
  // when blank (vendorsStore.fromRow). null in an <input value> is an uncontrolled input (React warns, and
  // the first keystroke flips it to controlled); blank text fields are "" here, the saved values unchanged.
  const [form, setForm] = useState(isEdit ? {
    ...initialVendor,
    leadDays:    initialVendor.leadDays    ?? "",
    performance: initialVendor.performance ?? "",
  } : {
    name: "", contactPerson: "", phone: "", email: "", gst: "", location: "", category: "",
    paymentTerms: "30 days", status: "active", priority: "Approved", leadDays: "", performance: "",
    address: "", notes: "", rating: 4.0, years: 1, annualValue: "₹0", poCount: 0,
  });
  const [errors, setErrors] = useState({});

  const upd = (k) => (e) => setForm((p) => ({ ...p, [k]: e.target.value }));

  const handleSave = () => {
    const e = {};
    if (!String(form.name ?? "").trim())  e.name  = "Required";
    // POs, item links and vendor stats find a vendor by its NAME, so two
    // vendors with the same name got their POs and totals mixed together.
    else {
      const key = (s) => String(s || "").trim().replace(/\s+/g, " ").toLowerCase();
      const own = isEdit ? key(initialVendor.name) : null;
      if (key(form.name) !== own && existingNames.some((n) => key(n) === key(form.name)))
        e.name = `A vendor named "${form.name.trim()}" already exists`;
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    const id = initialVendor?.id || `V${String(Date.now()).slice(-4)}`;
    // The form closes only when the save really worked: VendorsPage's onSave closes it on success and
    // leaves it open (with the error toast) on failure, so the typed details are not lost.
    onSave({ ...form, id, leadDays: Number(form.leadDays) || 0, performance: Number(form.performance) || 0 });
  };

  const ILabel = ({ text, req, id }) => (
    <div id={id} className="fk-label text-[11px] font-medium tracking-tight mb-1.5"
         style={{ color: "var(--fl-ink, #10231C)" }}>
      {text}{req && <span className="text-red-400 ml-0.5" aria-hidden="true">*</span>}
    </div>
  );
  const inpCls = (err) =>
    `w-full bg-slate-50 border ${err ? "border-red-500/60" : "border-slate-200"} rounded-xl px-4 py-2.5 text-xs text-slate-900 placeholder-slate-500 outline-none modal-input`;
  const selStyle = { background: "var(--surface-input)", color: "var(--text)" };

  return (
    <div className="modal-backdrop vendor-dim fk fixed inset-0 z-50 flex items-center justify-center p-4"
         style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)" }}
         onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div ref={dlgRef} role="dialog" aria-modal="true" aria-label={isEdit ? "Edit vendor" : "Add new vendor"} className="w-full max-w-2xl max-h-[90vh] flex flex-col rounded-2xl overflow-hidden"
           style={{ background: "var(--surface-elevated)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 46%, transparent)", boxShadow: "0 32px 80px rgb(var(--fl-shade, 16 35 28) / 0.22)", animation: "slideUp 0.2s ease both" }}>

        <div className="fk-dlg-head px-6 py-4 border-b border-slate-200 flex items-center justify-between flex-shrink-0">
          <div>
            <div className="fk-dlg-title text-sm font-black text-slate-900">{isEdit ? "Edit Vendor" : "Add New Vendor"}</div>
            <div className="text-[11px] text-slate-500 mt-0.5">Vendor details &amp; terms</div>
          </div>
          <button onClick={onClose} aria-label="Close" className="text-slate-500 hover:text-slate-900 text-lg leading-none">✕</button>
        </div>

        <div className="p-6 overflow-y-auto">
          <div className="fk-fields grid grid-cols-2 gap-4">
            <div className="fk-sect col-span-2"><b aria-hidden="true">1</b>Who is the vendor?</div>
            <div className="col-span-2">
              <ILabel id="vend-vendor-company-name" text="Vendor / Company Name" req />
              <input aria-labelledby="vend-vendor-company-name" value={form.name} onChange={upd("name")} placeholder="e.g. Bharat Lubricants Pvt Ltd" className={inpCls(errors.name)} />
              {errors.name && <div className="text-[10px] text-red-600 mt-1">{errors.name}</div>}
            </div>
            <div>
              <ILabel id="vend-contact-person" text="Contact Person" />
              <input aria-labelledby="vend-contact-person" value={form.contactPerson} onChange={upd("contactPerson")} placeholder="e.g. Ramesh Patel" className={inpCls(false)} />
            </div>
            <div>
              <ILabel id="vend-vendor-priority" text="Vendor Priority" />
              <select aria-labelledby="vend-vendor-priority" value={form.priority} onChange={upd("priority")} className={inpCls(false)} style={selStyle}>
                <option value="Preferred">Preferred</option>
                <option value="Approved">Approved</option>
                <option value="Backup">Backup</option>
              </select>
            </div>
            <div className="fk-sect col-span-2"><b aria-hidden="true">2</b>How to reach them</div>
            <div>
              <ILabel id="vend-phone" text="Phone" req />
              <input aria-labelledby="vend-phone" value={form.phone} onChange={upd("phone")} placeholder="+91 98765 43210" className={inpCls(errors.phone)} />
              {errors.phone && <div className="text-[10px] text-red-600 mt-1">{errors.phone}</div>}
            </div>
            <div>
              <ILabel id="vend-email" text="Email" />
              <input aria-labelledby="vend-email" value={form.email} onChange={upd("email")} placeholder="orders@vendor.com" className={inpCls(false)} />
            </div>
            <div>
              <ILabel id="vend-gst-number" text="GST Number" />
              <input aria-labelledby="vend-gst-number" value={form.gst} onChange={upd("gst")} placeholder="24AABCB1234L1ZN" className={inpCls(false)} />
            </div>
            <div>
              <ILabel id="vend-location" text="Location" />
              <input aria-labelledby="vend-location" value={form.location} onChange={upd("location")} placeholder="City, State" className={inpCls(false)} />
            </div>
            <div className="fk-sect col-span-2"><b aria-hidden="true">3</b>Buying terms</div>
            <div>
              <ILabel id="vend-category-specialty" text="Category / Specialty" />
              <input aria-labelledby="vend-category-specialty" value={form.category} onChange={upd("category")} placeholder="Oils & Lubricants" className={inpCls(false)} />
            </div>
            <div>
              <ILabel id="vend-payment-terms" text="Payment Terms" />
              <select aria-labelledby="vend-payment-terms" value={form.paymentTerms} onChange={upd("paymentTerms")} className={inpCls(false)} style={selStyle}>
                {["Immediate","7 days","15 days","30 days","45 days","60 days"].map((t) => <option key={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <ILabel id="vend-status" text="Status" />
              <select aria-labelledby="vend-status" value={form.status} onChange={upd("status")} className={inpCls(false)} style={selStyle}>
                <option value="preferred">Preferred</option>
                <option value="active">Active</option>
                <option value="review">Under Review</option>
                <option value="poor">Poor</option>
              </select>
            </div>
            <div>
              <ILabel id="vend-lead-days" text="Lead Days" />
              <input aria-labelledby="vend-lead-days" type="number" min="0" value={form.leadDays} onChange={upd("leadDays")} placeholder="3" className={inpCls(false)} />
            </div>
            <div>
              <ILabel id="vend-on-time-delivery" text="On-time Delivery %" />
              <input aria-labelledby="vend-on-time-delivery" type="number" min="0" max="100" value={form.performance} onChange={upd("performance")} placeholder="90" className={inpCls(false)} />
            </div>
            <div className="col-span-2">
              <ILabel id="vend-address" text="Address" />
              <input aria-labelledby="vend-address" value={form.address} onChange={upd("address")} placeholder="Full address" className={inpCls(false)} />
            </div>
            <div className="col-span-2">
              <ILabel id="vend-notes" text="Notes" />
              <textarea aria-labelledby="vend-notes" rows={2} value={form.notes} onChange={upd("notes")} placeholder="Internal notes about this vendor..."
                        className={`${inpCls(false)} resize-none`} style={{ minHeight: 56 }} />
            </div>
          </div>
        </div>

        <div className="px-6 py-4 border-t border-slate-200 flex items-center justify-end gap-3 flex-shrink-0">
          <Btn variant="ghost" size="sm" onClick={onClose}>Cancel</Btn>
          <button onClick={handleSave} disabled={saving} aria-busy={saving || undefined}
                  className="text-xs font-black px-5 py-2 rounded-xl text-white"
                  style={{ background: "var(--fl-action, #0B5D44)", boxShadow: "0 1px 2px rgb(var(--fl-shade, 16 35 28) / 0.14)", color: "var(--fl-on-action, #FFFFFF)" }}>
            {/* big-ui: spinner + "Saving…" while VendorsPage's savingVendor is on (the form closes on success) */}
            <SaveLabel busy={saving}>{isEdit ? "Save Changes" : "Add Vendor"}</SaveLabel>
          </button>
        </div>
      </div>
    </div>
  );
}

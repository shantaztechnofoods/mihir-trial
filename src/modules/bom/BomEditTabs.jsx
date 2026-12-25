// src/modules/bom/BomEditTabs.jsx — BOM edit tab bar (owner 2026-12-14 17:47: "पर्टिकुलर जिसके डिटेल
// पे क्लिक किया तो उसके डिटेल का ही"). REAL tabs: a tap shows ONLY that section of BOM edit; the other
// sections are hidden with CSS (display:none) but stay mounted, so nothing typed in another tab is
// lost and "Save BOM" still saves every section exactly as before. UI only — no data, permission
// or save path changes. The bar stays on top (sticky), keeps the chosen tab while the drawer is
// open (BOMDrawer holds the value), works with ← → Home End, and scrolls sideways on a phone.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";

export const BOM_EDIT_TABS = [
  ["details", "Details"], ["parts", "Parts"], ["time", "Department times"], ["checklists", "Checklists"],
  ["photo", "Photo"], ["trial", "Trial report"], ["links", "Linked machines"],
];
const useIsoLayoutEffect = typeof window !== "undefined" ? useLayoutEffect : useEffect;   // no server warning in unit renders
const IDS = BOM_EDIT_TABS.map(([id]) => id);
export const bomEditTabOk = (id) => IDS.includes(id);
/** The next tab for a key press on the bar (← → Home End), or null for any other key. */
export function bomEditTabKey(active, key) {
  const i = Math.max(0, IDS.indexOf(active));
  if (key === "ArrowRight") return IDS[(i + 1) % IDS.length];
  if (key === "ArrowLeft") return IDS[(i - 1 + IDS.length) % IDS.length];
  if (key === "Home") return IDS[0];
  if (key === "End") return IDS[IDS.length - 1];
  return null;
}

// Only the chosen section shows. Scoped to the BOM edit body (.org-bom-edit) that carries the
// data-bom-tab attribute this bar sets, so no other screen is touched.
const HIDE = IDS.map((id) => `.org-bom-edit[data-bom-tab="${id}"] [data-org-step]:not([data-org-step="${id}"])`).join(",");
const CSS = `
${HIDE}{display:none!important}
.org-bom-edit[data-bom-tab]{max-width:1000px}
.org-bom-edit[data-bom-tab="trial"]{max-width:1180px}
.bte-tabs{position:sticky;top:0;z-index:4;display:flex;gap:6px;overflow-x:auto;padding:8px 2px;margin:-4px 0 0;background:var(--surface-page,#f4f6fa);scrollbar-width:none;scroll-padding:0 24px;border-bottom:1px solid rgba(17,24,39,.08)}
.bte-tabs::-webkit-scrollbar{display:none}
.bte-tabs button{flex-shrink:0;min-height:40px;padding:0 14px;border-radius:999px;border:1px solid rgba(17,24,39,.14);background:#fff;font-size:13px;font-weight:600;color:#334155;white-space:nowrap;display:inline-flex;align-items:center;gap:6px}
.bte-tabs button:not([aria-selected="true"]):hover{border-color:rgba(38,64,176,.45);color:#1D3187}
.bte-tabs button:focus-visible{outline:2px solid #2640B0;outline-offset:2px}
.bte-tabs button[data-bom-edit-tab][aria-selected="true"]{background:#2640B0;border-color:#2640B0;color:#fff!important}
.bte-tabs .bte-tab-n{font-size:11px;font-weight:700;opacity:.65;font-variant-numeric:tabular-nums}
.bte-tabs button[aria-selected="true"] .bte-tab-n{opacity:.85}
.org-bom-edit[data-bom-tab] > [data-org-step]{scroll-margin-top:64px}
@media (max-width:640px){
  .bte-tabs{margin-left:-16px;margin-right:-16px;padding-left:16px;padding-right:16px;-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 14px,#000 calc(100% - 28px),transparent 100%);mask-image:linear-gradient(90deg,transparent 0,#000 14px,#000 calc(100% - 28px),transparent 100%)}
  .bte-tabs button{min-height:44px;font-size:14px}
}
@media (prefers-reduced-motion:no-preference){.bte-tabs button{transition:background-color .15s ease,border-color .15s ease,color .15s ease}}
`;

/** Tab bar for BOM edit. `value` / `onChange` let the drawer remember the tab while it is open;
 *  without them the bar keeps its own state. `jumpTo` (e.g. "details" when the BOM key is wrong)
 *  opens that tab so an error is never hidden in another tab. */
export function BomEditTabs({ value, onChange, jumpTo = null }) {
  const ref = useRef(null);
  const [own, setOwn] = useState("details");
  const active = bomEditTabOk(value) ? value : own;
  const picked = useRef(false);
  const pick = (id, focus = false) => {
    if (!bomEditTabOk(id)) return;
    picked.current = true; setOwn(id); if (onChange) onChange(id);
    if (focus) { const b = ref.current && ref.current.querySelector(`[data-bom-edit-tab="${id}"]`); if (b) b.focus(); }
  };
  useEffect(() => { if (jumpTo) pick(jumpTo); }, [jumpTo]);   // eslint-disable-line react-hooks/exhaustive-deps
  useIsoLayoutEffect(() => {
    const nav = ref.current;
    const root = nav && nav.closest(".org-bom-edit");
    if (!root) return;
    root.setAttribute("data-bom-tab", active);
    root.querySelectorAll("[data-org-step]").forEach((s) => {
      const id = s.getAttribute("data-org-step");
      s.setAttribute("role", "tabpanel"); s.setAttribute("aria-labelledby", `bom-edit-tab-${id}`);
    });
    // keep the chosen tab in view on a phone (sideways only — never moves the page)
    const btn = nav.querySelector(`[data-bom-edit-tab="${active}"]`);
    if (btn) {
      const l = btn.offsetLeft, r = l + btn.offsetWidth;
      if (l < nav.scrollLeft + 16) nav.scrollLeft = Math.max(0, l - 24);
      else if (r > nav.scrollLeft + nav.clientWidth - 28) nav.scrollLeft = r - nav.clientWidth + 40;
    }
    // a new tab starts at its top, just under the bar
    if (picked.current) {
      picked.current = false;
      const sc = nav.closest(".overflow-y-auto");
      const prev = nav.previousElementSibling;   // the bar's place in the body before it sticks
      if (sc) {
        const natural = (prev ? prev.getBoundingClientRect().bottom : root.getBoundingClientRect().top) - sc.getBoundingClientRect().top + sc.scrollTop;
        if (sc.scrollTop > natural) sc.scrollTop = Math.max(0, natural);
      }
    }
  }, [active]);
  useEffect(() => {   // leaving edit mode: show every section again for any other use of the body
    const root = ref.current && ref.current.closest(".org-bom-edit");
    return () => { if (root) root.removeAttribute("data-bom-tab"); };
  }, []);
  const onKey = (e) => { const n = bomEditTabKey(active, e.key); if (n) { e.preventDefault(); pick(n, true); } };
  return (
    <nav ref={ref} className="bte-tabs" role="tablist" aria-label="BOM edit sections" data-bom-edit-tabs="" data-active={active} onKeyDown={onKey}>
      <style>{CSS}</style>
      {BOM_EDIT_TABS.map(([id, label], i) => (
        <button key={id} id={`bom-edit-tab-${id}`} type="button" role="tab" data-bom-edit-tab={id}
                aria-selected={active === id ? "true" : "false"} aria-controls={`org-step-${id}`} tabIndex={active === id ? 0 : -1}
                onClick={() => pick(id)}>
          <span className="bte-tab-n" aria-hidden="true">{i + 1}</span>{label}
        </button>
      ))}
    </nav>
  );
}

/** An error that belongs to another tab (e.g. "BOM Key is required" while Parts is open) shows
 *  above Save BOM with a button that opens its tab, so a Save never fails silently. */
export function BomTabError({ tab, msg, onGo }) {
  const name = (BOM_EDIT_TABS.find(([id]) => id === tab) || [tab, tab])[1];
  return (
    <div role="alert" data-bom-tab-error={tab} className="text-[12px] font-semibold rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-3"
         style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 14%, transparent)", color: "var(--fl-stuck, #B93420)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 33%, transparent)" }}>
      <span className="flex-1 min-w-0">⚠ {name}: {msg}</span>
      <button type="button" onClick={() => onGo(tab)} className="min-h-[44px] px-4 rounded-lg font-bold bg-white" style={{ border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 46%, transparent)" }}>Open {name}</button>
    </div>
  );
}

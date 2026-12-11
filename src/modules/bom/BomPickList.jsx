// src/modules/bom/BomPickList.jsx — "Pick list" at BOM issue (idea 6, 2026-12-11).
// READ-ONLY view: each part to pick with its photo, code, name, qty and rack /
// location, in walking order (rack → place → code). The tick-off is local
// React state only — nothing is saved, no stock / BOM / issue logic is touched.
// Print: the browser's Print gives a clean paper list (bomPickList.css @media print).
// Rendered in a portal on <body> so print can show it alone, across pages.
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { safeImageSrc } from "../../utils/safeUrl.js";
import { buildPickList, groupByRack } from "./pickList.js";
import "./bomPickList.css";

const fmtQty = (n) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 1000) / 1000));

export function BomPickList({ bomKey, bom, items, units = 1, serialNo = "", onClose }) {
  const lines = useMemo(() => buildPickList(bom && bom.items, items, units), [bom, items, units]);
  const groups = useMemo(() => groupByRack(lines), [lines]);
  const [picked, setPicked] = useState({});   // local only — never saved
  const toggle = (code) => setPicked((prev) => ({ ...prev, [code]: !prev[code] }));
  const pickedN = lines.filter((l) => picked[l.code]).length;
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return (
    <div className="bom-pick-list" role="dialog" aria-modal="true" aria-label={`Pick list ${bomKey}`} data-bom-pick-list>
      <div className="bpl-head">
        <div className="bpl-title">
          <div className="bpl-h1">Pick list · {bomKey}</div>
          <div className="bpl-sub">
            {bom && bom.label ? `${bom.label} · ` : ""}{units} {units === 1 ? "machine" : "machines"}
            {serialNo ? ` · S/N ${serialNo}` : ""} · sorted by rack
          </div>
        </div>
        <div className="bpl-count" data-pick-count aria-live="polite">{pickedN}/{lines.length}</div>
        <button type="button" className="bpl-close" onClick={onClose} aria-label="Close pick list" data-pick-close>✕</button>
      </div>
      <div className="bpl-body">
        {lines.length === 0 && <div className="bpl-empty">No parts on this BOM.</div>}
        {groups.map((g) => (
          <section key={g.rack || "__none"} className="bpl-group" data-pick-rack={g.rack || "No location"}>
            <h3 className="bpl-rack">{g.rack || "No location"}</h3>
            {g.lines.map((l) => {
              const src = safeImageSrc(l.photo);
              const on = !!picked[l.code];
              return (
                <button key={l.code} type="button" className={`bpl-row${on ? " is-picked" : ""}`} aria-pressed={on}
                        onClick={() => toggle(l.code)} data-pick-line={l.code}>
                  <span className="bpl-photo" aria-hidden="true">
                    {src ? <img src={src} alt="" loading="lazy" data-pick-photo /> : <span className="bpl-noimg">{String(l.code).slice(0, 3)}</span>}
                    {on && <span className="bpl-tick">✓</span>}
                  </span>
                  <span className="bpl-text">
                    <span className="bpl-name">{l.name}</span>
                    <span className="bpl-code">{l.code}</span>
                    <span className="bpl-loc" data-pick-loc>{l.location || "No location"}</span>
                  </span>
                  <span className="bpl-qty">
                    <span className="bpl-qty-n" data-pick-qty>{fmtQty(l.qty)}</span>
                    <span className="bpl-qty-u">{l.unit}</span>
                    {l.stock < l.qty && <span className="bpl-short">Stock {fmtQty(l.stock)}</span>}
                  </span>
                  <span className="bpl-print-box" aria-hidden="true" />
                </button>
              );
            })}
          </section>
        ))}
        <p className="bpl-note">Tap a part when picked. Ticks are not saved. Use Print in your browser for a paper copy.</p>
      </div>
    </div>
  );
}

// Button + overlay together, so the BOM drawer only adds one line.
export function BomPickListButton(props) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-bom-pick-list-open onClick={() => setOpen(true)} title="Parts to pick, sorted by rack"
              className="bpl-open text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-all">
        <LeadIcon e="📋" />Pick list
      </button>
      {open && createPortal(<BomPickList {...props} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}

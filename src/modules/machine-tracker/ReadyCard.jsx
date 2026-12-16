// 2026-12-16 (owner, ideas 1/2/4/5 from the power-5 video) — ONE "Machine Ready"
// card after THIS user accepts a machine into the final stage Ready. It
// replaces the two toasts that overlapped ("<BOM> accepted" + "🎉 Machine
// Ready"). UI only: read-only facts, and the Customer report button calls the
// page's existing openReport("customer", id) — only when that is allowed.
import React, { useEffect, useRef } from "react";
import { X, FileText, CircleCheckBig } from "lucide-react";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { BomPhotoThumb } from "../bom/index.js";
import { readyCardFacts, READY_CARD_AUTO_MS } from "./readyCardFacts.js";
import "./readyCard.css";

export function ReadyCard({ machine, handovers, readyAt, photoUrl, onClose, onCustomerReport = null }) {
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); closeRef.current?.(); } };
    window.addEventListener("keydown", onKey);
    const t = setTimeout(() => closeRef.current?.(), READY_CARD_AUTO_MS);
    return () => { window.removeEventListener("keydown", onKey); clearTimeout(t); };
  }, []);
  if (!machine) return null;
  const f = readyCardFacts({ machine, handovers, readyAt });
  const facts = [
    f.totalText ? { k: "total", label: "Total time", value: f.totalText } : null,
    f.deptOnTime ? { k: "ontime", label: "Departments on time", value: `${f.deptOnTime.onTime} of ${f.deptOnTime.total}` } : null,
    { k: "at", label: "Ready at", value: f.readyAtText },
  ].filter(Boolean);
  return (
    <div className="rc-backdrop no-print" data-ready-card-backdrop onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
      <FocusDialog className="rc-card" data-ready-card={machine.id} aria-labelledby="rc-title">
        <button type="button" className="rc-x" aria-label="Close" data-ready-card-close onClick={() => onClose?.()}><X size={18} strokeWidth={2.4} /></button>
        <div className="rc-photo">
          <BomPhotoThumb url={photoUrl} size={96} eager fallback={<div className="rc-key" aria-hidden="true">{f.bomKey || "—"}</div>} />
          <span className="rc-seal" aria-hidden="true"><CircleCheckBig size={18} strokeWidth={2.6} /></span>
        </div>
        <h2 id="rc-title" className="rc-title">Machine Ready</h2>
        <p className="rc-sub">{f.model}{f.serialNo ? ` · S/N ${f.serialNo}` : ""}</p>
        {f.trialBy ? <span className="rc-chip" data-ready-card-trial>Trial signed by {f.trialBy}</span> : null}
        <dl className="rc-facts">
          {facts.map((x) => (
            <div key={x.k} className="rc-fact" data-ready-fact={x.k}><dt>{x.label}</dt><dd>{x.value}</dd></div>
          ))}
        </dl>
        {onCustomerReport ? (
          <button type="button" className="rc-btn" data-ready-card-report onClick={() => { onClose?.(); onCustomerReport(); }}>
            <FileText size={18} strokeWidth={2.2} aria-hidden="true" />Customer report
          </button>
        ) : null}
      </FocusDialog>
    </div>
  );
}

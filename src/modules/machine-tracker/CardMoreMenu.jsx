// src/modules/machine-tracker/CardMoreMenu.jsx — the "⋯ More" menu on a Machine
// Tracker card (owner 2026-12-15 17:48, UI only; findings MT-02 / MT-03).
// The card shows one primary action; the rarely used ones (Report Issue,
// ON HOLD, Customer report, serials, History) and, last behind a divider,
// Delete live here. Every button keeps its own handler, canDo gate and
// confirmation — they are only PLACED inside this panel.
//
// An inline disclosure, not a floating popover: the card clips overflow, and
// the panel's children stay MOUNTED while it is closed (the Serials button
// owns its sheet; closing the menu must not close that sheet). Closed = the
// `hidden` attribute. Tap an action → the menu closes; Escape closes it and
// returns focus to the ⋯ button. Motion: 180 ms fade/slide, none with reduced
// motion (mtPolish.css). Tested by tests/mtUiPolish1.test.mjs.
import React, { useEffect, useId, useRef, useState } from "react";
import { MoreHorizontal } from "lucide-react";

export function CardMoreMenu({ mid, children }) {
  const [open, setOpen] = useState(false);
  const btnRef = useRef(null);
  const panelId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape" || document.querySelector(".modal-backdrop, [aria-modal=true]")) return;
      e.stopPropagation(); setOpen(false);
      try { btnRef.current?.focus(); } catch { /* focus only */ }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);
  // An action tapped inside the panel closes it (after its own onClick ran).
  // Clicks from a portaled sheet bubble here through React — ignore those.
  const onPanelClick = (e) => {
    if (!e.currentTarget.contains(e.target)) return;
    if (e.target.closest && e.target.closest("button")) setOpen(false);
  };
  return (
    <div className="mt-more" data-card-more={mid ?? ""} data-open={open ? "" : undefined}>
      <button ref={btnRef} type="button" className="mt-more-btn" data-card-more-toggle={mid ?? ""}
              aria-expanded={open} aria-controls={panelId} aria-label="More actions" title="More actions"
              onClick={() => setOpen((o) => !o)}>
        <MoreHorizontal size={18} strokeWidth={2.2} aria-hidden="true" /><span className="mt-more-txt" aria-hidden="true">More</span>
      </button>
      <div id={panelId} role="group" aria-label="More actions" className="mt-more-panel" hidden={!open} onClick={onPanelClick}>
        <div className="mt-more-list">{children}</div>
      </div>
    </div>
  );
}

export default CardMoreMenu;

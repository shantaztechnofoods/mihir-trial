// src/modules/machine-tracker/MtHeaderMore.jsx — the ⋯ button of the slim phone
// header (owner item 4, 2026-12-15 23:20). DISPLAY ONLY: it re-opens the full
// header, where Reports / Departments called / Settings / theme are the same
// buttons as before (no copy of any handler). Hidden unless the header is
// collapsed (mtHeader.css); never shown on a laptop.
//
// It is rendered into the page's own sticky .page-header (a portal) as that
// header's last child, so the shared Topbar and its actions row are untouched.
import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { MoreHorizontal } from "lucide-react";

export function MtHeaderMore({ rootRef, onOpen }) {
  const [head, setHead] = useState(null);
  useEffect(() => {
    const root = rootRef && rootRef.current;
    const h = root ? root.querySelector(":scope > .page-header") : null;
    if (h !== head) setHead(h);
  });
  if (!head) return null;
  return createPortal(
    <button type="button" className="mt-hd-more" data-mt-hd-more
            aria-label="Show all top buttons" title="Show all top buttons"
            onClick={(e) => {
              if (onOpen) onOpen();
              // keyboard activation: move focus to the first top button that came back
              if (e.detail === 0) {
                const first = head.querySelector(":scope > .page-header-actions button");
                if (first) setTimeout(() => first.focus(), 0);
              }
            }}>
      <MoreHorizontal size={20} aria-hidden="true" />
    </button>,
    head,
  );
}

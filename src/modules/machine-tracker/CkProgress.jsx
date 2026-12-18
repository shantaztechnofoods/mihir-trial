// src/modules/machine-tracker/CkProgress.jsx — "Fill checklist · 6/8" (checklist progress: 6 of 8 points ticked) inside the card's existing
// Fill checklist button (owner 2026-12-18 11:14, item 10). Read only; same row, so the card
// height does not change. Nothing shows before the first response (the button says "N left").
import React from "react";

export function CkProgress({ p }) {
  if (!p) return null;
  return <span className="mt-ck-progress" style={{ fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }} data-checklist-progress={`${p.done}/${p.total}`} aria-label={`${p.done} of ${p.total} checklist points ticked`} title={`${p.done} of ${p.total} checklist points ticked`}> · {p.done}/{p.total}</span>;
}

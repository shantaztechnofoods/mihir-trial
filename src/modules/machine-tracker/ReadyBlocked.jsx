// src/modules/machine-tracker/ReadyBlocked.jsx — 2026-12-23 (owner 11:26, MT audit C4). DISPLAY + NAVIGATION ONLY.
// Under a disabled "Finish → Ready": why Ready is blocked ("Waiting for Mechanical: Belt guard rattles · Ready
// needs every job closed") and a 44 px "Show job" button that opens the machine's existing Pending jobs sheet.
// No job is closed here and the Ready rule is unchanged (readyRules.js). Text 14 px, amber (wait), AA contrast.
import React from "react";
import { Clock } from "lucide-react";

export function ReadyBlockedNote({ note, mid, onOpen }) {
  if (!note) return null;
  return (
    <div role="status" data-ready-block={mid} className="mt-ready-block"
         style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, flexBasis: "100%", fontSize: 14, fontWeight: 600, lineHeight: 1.35, color: "#92400e" }}>
      <Clock size={16} strokeWidth={2.2} aria-hidden="true" style={{ flexShrink: 0 }} />
      <span style={{ flex: "1 1 180px", minWidth: 0 }}>{note.text} · Ready needs every job closed</span>
      {onOpen && (
        <button type="button" data-ready-block-open={mid} onClick={onOpen} className="mtx-sec"
                style={{ minHeight: 44, color: "#92400e", border: "1px solid rgba(180,83,9,0.45)", background: "rgba(245,158,11,0.10)" }}>
          {note.n > 1 ? `Show jobs (${note.n})` : "Show job"}
        </button>
      )}
    </div>
  );
}

// Admin "Undo" for one Inward / Manual Outward log row (2026-12-05, owner approved).
// Compact inline confirm with a required reason — no popup. The parent passes
// onUndo only for super_admin / Admin users with inventory.adjust; everyone sees
// the "Undone by X · reason" note once an entry is undone.
import React, { useState } from "react";
import { canUndoEntry, undoneInfo } from "../../utils/stockEntryUndo.js";

export function UndoneNote({ kind, entry, undoneMap }) {
  const info = undoneInfo(kind, entry, undoneMap);
  if (!info) return null;
  return (
    <div className="text-[10px] font-semibold mt-0.5" style={{ color: "#B91C1C", textDecoration: "none" }} data-undone-note>
      Undone by {info.undoneBy || "admin"}{info.reason ? ` · ${info.reason}` : ""}
    </div>
  );
}

export default function UndoEntryControl({ kind, entry, onUndo, undoneMap }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!onUndo) return null;
  const check = canUndoEntry(kind, entry, { isAdmin: true, canAdjust: true, undoneMap });
  if (!check.ok) return null;

  if (!open) {
    return (
      <button type="button" onClick={() => { setOpen(true); setError(""); }}
              className="ml-2 text-[10px] font-bold px-2 py-0.5 rounded-md border"
              style={{ color: "#B91C1C", borderColor: "rgba(185,28,28,0.3)", background: "rgba(185,28,28,0.05)" }}
              title="Reverse this entry's stock (admin only)">
        Undo
      </button>
    );
  }

  const submit = async () => {
    if (busy) return;
    if (!reason.trim()) { setError("Enter a reason."); return; }
    setBusy(true); setError("");
    try {
      const r = await onUndo(kind, entry, reason.trim());
      if (r && r.success === false) { setError(r.error || "Undo failed — nothing was changed."); return; }
      setOpen(false); setReason("");
    } finally { setBusy(false); }
  };

  return (
    <div className="mt-1.5 flex flex-wrap items-center gap-1.5" data-undo-confirm>
      <input value={reason} onChange={(e) => setReason(e.target.value)} autoFocus
             onKeyDown={(e) => { if (e.key === "Enter") submit(); if (e.key === "Escape") setOpen(false); }}
             aria-label="Reason for undo" placeholder="Reason (required)"
             className="text-[10px] px-2 py-1 rounded-md border border-slate-200 bg-slate-50 text-slate-900 outline-none"
             style={{ minWidth: 140 }} />
      <button type="button" onClick={submit} disabled={busy}
              className="text-[10px] font-bold px-2 py-1 rounded-md disabled:opacity-50"
              style={{ background: "#B91C1C", color: "#ffffff" }}>
        {busy ? "Undoing…" : "Undo entry"}
      </button>
      <button type="button" onClick={() => { setOpen(false); setReason(""); setError(""); }}
              className="text-[10px] px-2 py-1 rounded-md text-slate-500">Cancel</button>
      {error && <div className="w-full text-[10px] text-red-600">{error}</div>}
    </div>
  );
}

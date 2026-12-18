// src/modules/machine-tracker/ReasonChips.jsx — the quick reason chips row (owner 2026-12-18 11:04 IST).
// Same look as the Hold chips (.mtx-chips / .mtx-chip, 44px tall, 14px text). A tap writes the chip
// into the existing reason box through `setText(fn)` — the same updater the 🎤 (VoiceNoteRecorder)
// uses — so the box, its rules and its save path stay exactly as they were.
import React from "react";
import { REASON_CHIP_LISTS, activeReasonChip, applyReasonChip } from "./reasonChips.js";

export function ReasonChips({ kind, value, setText, disabled = false, label = "Quick reasons", tone = "bad" }) {
  const list = REASON_CHIP_LISTS[kind] || [];
  if (!list.length || typeof setText !== "function") return null;
  const on = activeReasonChip(value, list);
  return (
    <div className="mtx-chips" role="group" aria-label={label} data-reason-chips={kind}>
      {list.map((c) => (
        <button key={c} type="button" className={`mtx-chip${tone === "ok" ? " mtx-chip-ok" : ""}`} data-reason-chip={c}
                aria-pressed={on === c} disabled={disabled}
                onClick={() => setText((prev) => applyReasonChip(prev, c, list))}>
          {c}
        </button>
      ))}
    </div>
  );
}

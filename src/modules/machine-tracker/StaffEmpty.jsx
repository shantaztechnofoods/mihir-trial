// src/modules/machine-tracker/StaffEmpty.jsx — moved verbatim from MachinePage.jsx (pure move, 2026-12-07).
import React from "react";

// Empty state: a small line drawing + one line saying what happens next.
export function StaffEmpty({ text }) {
  return (
    <div className="wu-empty">
      <svg viewBox="0 0 64 48" width="56" height="42" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round">
        <path d="M8 18l24-10 24 10-24 10z" /><path d="M8 18v16l24 10 24-10V18" /><path d="M32 28v16" />
      </svg>
      <span>{text}</span>
    </div>
  );
}

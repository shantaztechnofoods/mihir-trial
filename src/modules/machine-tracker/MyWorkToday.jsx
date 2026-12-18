// src/modules/machine-tracker/MyWorkToday.jsx — the compact "My work today" panel at the top of Machine
// Tracker (2026-12-17, owner 16:34). DISPLAY + NAVIGATION ONLY: every row is one big tap target that
// jumps to the exact card (mtJump.js), and for an admin first opens the list that holds it (the same
// tab / filter state the tiles and Today chips set). Counts come from ./myWorkToday.js. Styles: the "My work today"
// panel section at the end of src/world-ui.css (entry CSS; the page CSS chunk is at its size budget).
// `embedded`: drawn inside the head's existing "My work today" panel (no second title, no second box).
import React from "react";
import { ChevronRight } from "lucide-react";
import { rowAria } from "./myWorkToday.js";

export function MyWorkToday({ data, onGo, embedded = false, role = "staff" }) {
  if (!data) return null;
  const body = data.empty ? (
    <p className="mwt-zero" data-mwt-zero>Nothing waiting for you right now ✓</p>
  ) : (
    // One .mwt-body: on a phone every chip of every group sits on ONE sideways line (src/world-ui.css)
    <div className="mwt-body">{data.groups.map((g, gi) => (
      <div key={g.dept || `g${gi}`} className="mwt-group" data-mwt-group={g.dept || ""}>
        {g.dept && <h3 className="mwt-dept">{g.dept}</h3>}
        <ul className="mwt-rows">
          {g.rows.map((r) => (
            <li key={r.key}>
              <button type="button" className={`mwt-row is-${r.tone}`} data-mwt-row={r.key} data-mwt-dept={g.dept || undefined}
                      data-n={r.n} data-late={r.late != null ? r.late : undefined} aria-label={rowAria(r, g.dept)}
                      onClick={() => onGo && onGo(r)}>
                <span className="mwt-text">
                  {g.dept && <span className="mwt-chipdept" aria-hidden="true">{g.dept}</span>}
                  <span className="mwt-label">{r.label}</span>
                  {r.late > 0 && <span className="mwt-late" data-mwt-late>{r.late} late</span>}
                  {r.sub && <span className="mwt-sub">{r.sub}</span>}
                </span>
                <span className="mwt-n tabular-nums" aria-hidden="true">{r.n}</span>
                <ChevronRight size={18} strokeWidth={2.2} aria-hidden="true" className="mwt-go" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    ))}</div>
  );
  if (embedded) return <div className="mwt is-embedded" data-my-work-today={role} data-mwt-total={data.total}>{body}</div>;
  return (
    <section className="mwt" data-my-work-today={role} data-mwt-total={data.total} aria-label="My work today">
      <h2 className="mwt-title">My work today</h2>
      {body}
    </section>
  );
}

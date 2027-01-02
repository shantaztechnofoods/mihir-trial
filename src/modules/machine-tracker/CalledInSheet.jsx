// src/modules/machine-tracker/CalledInSheet.jsx — "Called for this machine" at the top of the
// card's View pending sheet (owner 2026-12-18 10:59: the items behind the Machine Tracker "Called"
// button must show on that machine's sheet too). The list comes from calledJobsForMachine
// (modules/pending-jobs/calledForMachine.js): the SAME selector and the SAME open rule as the
// Called button, so the two always agree. Read-only rows; the actions stay where they were:
//   * "Mark done in the jobs list" opens the existing Pending Jobs drawer (same handlers, same
//     canDo gates as everywhere — Work completed / Part received live there);
//   * "Show all called" (Admin only, where the Called button exists) opens the existing panel.
import React from "react";
import { PhoneCall } from "lucide-react";
import { fmtDate } from "../../shared/format.js";
import { jobRaisedLine } from "./jobWho.js";   // 2027-01-01 18:39 (owner): who called it — person, department, time (own small shared chunk)
// Styles inline (sheet tokens, light + dark): the Machine Tracker CSS chunk is at its size budget.
// No text under 12px; buttons 44px tall. The global :focus-visible ring (index.css) applies.
const BAD = "var(--p-badTx, #B42318)";
const ST = {
  box: { marginBottom: 14, padding: "12px 14px", borderRadius: 14, display: "flex", flexDirection: "column", gap: 8, background: "var(--p-badBg, #FDECEC)", color: "var(--p-tx1, #0C1B1E)",
         boxShadow: "inset 0 0 0 1px var(--p-badLine, rgba(180, 35, 24, .4)), inset 4px 0 0 var(--p-badSolid, #C8282E)" },
  t: { margin: 0, display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 900, color: BAD },
  n: { marginLeft: "auto", fontSize: 12, fontWeight: 800 },
  ul: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 6 },
  li: { padding: "8px 10px", borderRadius: 10, background: "var(--p-s1, #FFFFFF)", boxShadow: "inset 0 0 0 1px var(--p-line, #D9E2E4)" },
  line: { fontSize: 13, lineHeight: 1.35, overflowWrap: "anywhere" },
  meta: { marginTop: 2, fontSize: 12, color: "var(--p-tx3, #56696E)" },
  acts: { display: "flex", flexWrap: "wrap", gap: 8 },
  btn: { flex: "1 1 auto", minHeight: 44, padding: "0 14px", borderRadius: 10, border: 0, cursor: "pointer", font: "inherit", fontSize: 13, fontWeight: 800, background: "var(--p-badSolid, #C8282E)", color: "#FFFFFF" },
  ghost: { background: "transparent", color: BAD, boxShadow: "inset 0 0 0 1px var(--p-badLine, rgba(180, 35, 24, .4))" },
};

const when = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${fmtDate(d)} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
};

export function CalledInSheet({ called = [], users = [], onOpenAll = null, onOpenCalled = null }) {
  const list = Array.isArray(called) ? called : [];
  if (!list.length) return null;
  return (
    <section className="mjs-called" style={ST.box} data-sheet-called={list.length} aria-label="Departments called for this machine">
      <h3 className="mjs-called-t" style={ST.t}><PhoneCall size={16} aria-hidden="true" />Called for this machine <span className="mjs-called-n" style={ST.n}>{list.length} open</span></h3>
      <ul className="mjs-called-list" style={ST.ul}>
        {list.map((p) => (
          <li key={p.id} style={ST.li} data-sheet-called-item={p.id}>
            <div className="mjs-called-line" style={ST.line}><b style={{ color: BAD }}>Called: {p.assignedDepartment || "Unassigned"}</b> — <span>{p.description || "Issue"}</span></div>
            <div className="mjs-called-meta" style={ST.meta}>{[p.raisedInDepartment ? `from ${p.raisedInDepartment}` : "", when(p.raisedAt), "open"].filter(Boolean).join(" · ")}</div>
            {jobRaisedLine(p, users) && <div className="mjs-called-who" data-sheet-called-who={p.id} style={{ ...ST.meta, fontWeight: 700 }}>{jobRaisedLine(p, users)}</div>}
          </li>
        ))}
      </ul>
      {(onOpenAll || onOpenCalled) && (
        <div className="mjs-called-acts" style={ST.acts}>
          {onOpenAll && <button type="button" className="mjs-called-btn" style={ST.btn} data-sheet-called-done onClick={onOpenAll}>Mark done in the jobs list</button>}
          {onOpenCalled && <button type="button" className="mjs-called-btn is-ghost" style={{ ...ST.btn, ...ST.ghost }} data-sheet-called-open onClick={onOpenCalled}>Show all called</button>}
        </div>
      )}
    </section>
  );
}

export default CalledInSheet;

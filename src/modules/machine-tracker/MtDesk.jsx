// src/modules/machine-tracker/MtDesk.jsx — "Operate any department" (Production Head) / "Find a machine or job" (Admin),
// under "What to do now" (owner 2027-01-01 18:37–18:41, see mtDesk.js for the owner's words). Its own on-demand chunk,
// loaded from AdminPreview.jsx (itself on demand), so the Machine Tracker page chunk does not grow (speed guard).
//
//   By department — Rack · Assembly · Mechanical · Electrical · Trial · Ready chips with counts; every machine of the
//                   picked department with its state in plain words and ONE main button that runs the page's OWN
//                   opener behind the SAME gate the machine card uses (Accept sheet, Finish & Transfer sheet, Release
//                   ON HOLD sheet, Dispatch sheet, the rack's Send button) plus "Jobs (N)" (the machine's Pending jobs
//                   sheet, where Part received / Work completed live). A button the login may not use stays visible,
//                   greyed, with its reason.
//   Pending jobs  — every job, Open / Completed / All, by department, searchable; each row says WHO called it (name ·
//                   department · time) and WHO completed it (name · department · time) — jobWho.js.
//   Dispatched    — every dispatched machine, searchable by customer / serial / vehicle / gate pass; "Open the full
//                   Dispatched list" opens the existing section (gate pass print, photo, undo) and scrolls to it.
// DISPLAY ONLY: no handler, permission, count rule or data lives here. Text ≥ 12 px, buttons ≥ 44 px, no emoji.
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";
import { Boxes, ClipboardList, Truck, Search, ChevronRight, Info, X } from "lucide-react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { tapHaptic } from "../../utils/haptics.js";
import { DESK_DEPTS, DESK_NEXT, JOB_FILTERS, deskRows, deskCounts, deskJobs, deskDispatched, deskMachineName } from "./mtDesk.js";
import { formatDuration } from "../../utils/handoverLogic.js";
import { rptFmtD } from "../../shared/printFormat.js";
import "./mtDesk.css";

const LIMIT = 40;
// "since 31 Dec 2026, 3:40 pm · 2h 10m" in IST (owner rules 30 / 31) — the same words as "What to do now" (kept here so the
// two on-demand chunks share no file and no extra shared chunk is made).
function sinceLine(x, now = Date.now()) {
  const t = x ? new Date(x).getTime() : NaN;
  if (!Number.isFinite(t)) return "";
  try {
    const d = new Date(t);
    const day = d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
    const tm = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" }).toLowerCase();
    return `since ${day}, ${tm} · ${formatDuration(Math.max(0, (now - t) / 60000))}`;
  } catch { return ""; }
}
const JOB_DEPTS = ["Assembly", "Mechanical", "Electrical", "Trial", "Stores"];
const esc = (v) => String(v == null ? "" : v).replace(/["\\]/g, "\\$&");
const reduceMotion = () => { try { return !!window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const flash = (el) => { if (!el) return false; el.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" }); el.classList.add("mt-arrive"); setTimeout(() => el.classList.remove("mt-arrive"), 1400); return true; };
const NO_PERM = "Your login cannot do this here — ask an admin for the permission";

/** Open the existing Dispatched section (DispatchControls.jsx listens), then scroll to it. */
export function openDispatchedSection() {
  try { window.dispatchEvent(new CustomEvent("mt-open-dispatched")); } catch { /* old browser: the section stays where it is */ }
  setTimeout(() => flash(document.querySelector("[data-dispatched-section]")), 120);
}

function Btn({ label, tone = "go", disabled = false, why = "", onClick, ...rest }) {
  return (
    <span className="dsk-act">
      <button type="button" className={`dsk-btn is-${tone}`} disabled={disabled} title={disabled ? why : undefined}
              onClick={disabled ? undefined : () => { tapHaptic(); if (onClick) onClick(); }} {...rest}>{label}</button>
      {disabled && why && <span className="dsk-why">{why}</span>}
    </span>
  );
}

function stateText(r, now) {
  const m = r.m;
  if (r.state === "hold") return { tone: "bad", text: `ON HOLD: ${m.holdReason || "no reason written"}`, since: sinceLine(m.holdAt, now) };
  if (r.state === "accept") return { tone: "wait", text: `Waiting to be accepted${r.from ? ` · sent from ${r.from}` : ""}`, since: sinceLine(r.handover && (r.handover.releasedAt || r.handover.sentAt), now) };
  if (r.state === "rack") return { tone: "rack", text: `Assembled on the rack · to ${(r.handover && r.handover.toDepartment) || "the next department"}`, since: sinceLine(r.handover && r.handover.sentAt, now) };
  if (r.state === "ready") return { tone: "ok", text: `Ready${m.completedDate ? ` since ${rptFmtD(m.completedDate)}` : ""} · waiting to be dispatched`, since: "" };
  return { tone: "go", text: "Working in this department", since: sinceLine(m.departmentEnteredAt, now) };
}

function MainButton({ r, dept, acts }) {
  const m = r.m;
  if (r.state === "hold") return <Btn tone="stop" label="Release hold" disabled={!acts.canRelease || !acts.canRelease(m)} why={NO_PERM} onClick={() => acts.release(m)} data-dsk-act="release" />;
  if (r.state === "accept") {
    const ok = !!r.handover && !!acts.canAccept && acts.canAccept(r.handover, m);
    return <Btn tone="wait" label={`Accept into ${dept}`} disabled={!ok} why={dept === "Ready" ? "Accept into Ready is for an admin (Machines → Accept into Ready)" : NO_PERM} onClick={() => acts.accept(r.handover)} data-dsk-act="accept" />;
  }
  if (r.state === "rack") {
    return <Btn tone="rack" label="Go to rack" onClick={() => { const slot = m.serialNo ? document.querySelector(`[data-slot][data-serial="${esc(m.serialNo)}"]`) : null; if (!flash(slot && (slot.querySelector("[data-rack-send]") || slot))) flash(document.querySelector("[data-mt-rack-section]")); }} data-dsk-act="rack" />;
  }
  if (r.state === "ready") {
    const ok = !!acts.canDispatch && acts.canDispatch(m);
    return <Btn tone="go" label="Dispatch" disabled={!ok} why={NO_PERM} onClick={() => acts.dispatch(m)} data-dsk-act="dispatch" />;
  }
  const next = DESK_NEXT[dept] || "";
  const ok = !!acts.canFinish && acts.canFinish(m);
  return <Btn tone="go" label={next ? `Finish & send to ${next}` : "Finish & Transfer"} disabled={!ok} why={m.pendingHandoverId ? "Already sent — waiting to be accepted" : NO_PERM} onClick={() => acts.finish(m)} data-dsk-act="finish" />;
}

function DeptView({ rowsInput, acts, now }) {
  const counts = useMemo(() => deskCounts(rowsInput), [rowsInput]);
  const first = DESK_DEPTS.find((d) => counts[d] > 0) || "Assembly";
  const [dept, setDept] = useState(first);
  const rows = deskRows({ ...rowsInput, dept });
  return (
    <div data-dsk-view="dept">
      <div className="dsk-chips" role="group" aria-label="Pick a department">
        {DESK_DEPTS.map((d) => (
          <button key={d} type="button" className={`dsk-chip${counts[d] ? " has" : ""}`} aria-pressed={dept === d} data-dsk-dept={d} data-n={counts[d]}
                  onClick={() => { tapHaptic(); setDept(d); }}>
            <span>{d}</span><b className="tabular-nums">{counts[d]}</b>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="dsk-empty" data-dsk-empty>{dept === "Rack" ? "No assembled machine is waiting on the rack." : dept === "Ready" ? "No Ready machine is waiting to be dispatched." : `No machine is in ${dept} right now.`}</p>
      ) : (
        <ul className="dsk-rows">
          {rows.map((r) => {
            const st = stateText(r, now);
            return (
              <li key={r.m.id} className={`dsk-row is-${st.tone}`} data-dsk-row={r.state} data-dsk-mid={r.m.id}>
                <div className="dsk-row-main">
                  <button type="button" className="dsk-name" data-dsk-go={r.m.id} onClick={() => { tapHaptic(); acts.jobs ? acts.jobs(r.m) : acts.openCard(r.m); }} title="Show this machine's pending jobs and history">
                    <b>{deskMachineName(r.m)}</b>{r.m.bomLabel ? <span className="dsk-sub">{r.m.bomLabel}</span> : null}<ChevronRight size={16} aria-hidden="true" />
                  </button>
                  <span className="dsk-state">{st.text}</span>
                  {st.since && <span className="dsk-since">{st.since}</span>}
                </div>
                <div className="dsk-row-btns">
                  <MainButton r={r} dept={dept} acts={acts} />
                  {acts.jobs && <Btn tone="tool" label={`Jobs (${r.jobs})`} onClick={() => acts.jobs(r.m)} data-dsk-jobs={r.m.id} />}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {dept === "Rack" && <button type="button" className="dsk-link" data-dsk-rack-view onClick={() => flash(document.querySelector("[data-mt-rack-section]"))}>Open the Production Rack View</button>}
    </div>
  );
}

function JobsView({ rowsInput, users, acts }) {
  const [filter, setFilter] = useState("open");
  const [dept, setDept] = useState("");
  const [q, setQ] = useState("");
  const [all, setAll] = useState(false);
  const machines = rowsInput.all || [...(rowsInput.active || []), ...(rowsInput.completed || [])];
  const rows = deskJobs({ pendingItems: rowsInput.pendingItems, machines, users, filter, dept, q });
  const shown = all ? rows : rows.slice(0, LIMIT);
  return (
    <div data-dsk-view="jobs">
      <div className="dsk-tools">
        <div className="dsk-seg" role="group" aria-label="Which jobs">
          {JOB_FILTERS.map(([k, w]) => <button key={k} type="button" aria-pressed={filter === k} data-dsk-job-filter={k} onClick={() => { setFilter(k); setAll(false); }}>{w}</button>)}
        </div>
        <label className="dsk-field"><span>Department</span>
          <select value={dept} data-dsk-job-dept onChange={(e) => { setDept(e.target.value); setAll(false); }}>
            <option value="">All departments</option>
            {JOB_DEPTS.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        <label className="dsk-field dsk-search"><span className="sr-only">Search jobs</span><Search size={16} aria-hidden="true" />
          <input type="search" value={q} data-dsk-job-search onChange={(e) => { setQ(e.target.value); setAll(false); }} placeholder="Search machine, serial, part, name" />
        </label>
      </div>
      <p className="dsk-count" data-dsk-job-count={rows.length}>{rows.length} job{rows.length === 1 ? "" : "s"}</p>
      {rows.length === 0 ? <p className="dsk-empty" data-dsk-empty>{q ? "No job matches this search." : filter === "done" ? "No completed job yet." : "No open job."}</p> : (
        <ul className="dsk-rows">
          {shown.map(({ p, m, name, open, part, who }) => (
            <li key={p.id} className={`dsk-job${open ? "" : " is-done"}`} data-dsk-job={p.id} data-dsk-job-open={open ? "1" : "0"}>
              <div className="dsk-row-main">
                <span className="dsk-job-t"><b>{p.description || p.itemName || p.itemCode || "Job"}</b>{part && p.qty != null ? <span className="dsk-sub"> · {p.itemCode || p.itemName} × {p.qty}</span> : null}</span>
                <button type="button" className="dsk-name is-small" disabled={!m || !acts.jobs} onClick={() => m && acts.jobs && acts.jobs(m)} data-dsk-job-machine={p.machineId}>{name}{m && acts.jobs ? <ChevronRight size={16} aria-hidden="true" /> : null}</button>
                <span className="dsk-who" data-dsk-raised={p.id}>{who.raised || "Called by — not recorded"}</span>
                {p.assignedDepartment && <span className="dsk-for">For {p.assignedDepartment}</span>}
                <span className={`dsk-who ${open ? "is-open" : "is-done"}`} data-dsk-done={p.id}>{open ? "Not done yet" : who.done}</span>
              </div>
            </li>
          ))}
          {rows.length > LIMIT && <li><button type="button" className="dsk-link" data-dsk-more onClick={() => setAll((v) => !v)} aria-expanded={all}>{all ? "Show fewer" : `Show all ${rows.length}`}</button></li>}
        </ul>
      )}
    </div>
  );
}

function DispatchedView({ rowsInput, onFull = null }) {
  const [q, setQ] = useState("");
  const rows = deskDispatched(rowsInput.all || [], q);
  return (
    <div data-dsk-view="dispatched">
      <div className="dsk-tools">
        <label className="dsk-field dsk-search"><span className="sr-only">Search dispatched machines</span><Search size={16} aria-hidden="true" />
          <input type="search" value={q} data-dsk-dispatch-search onChange={(e) => setQ(e.target.value)} placeholder="Search customer, serial, vehicle or gate pass" />
        </label>
        <button type="button" className="dsk-btn is-tool" data-dsk-open-dispatched onClick={onFull || openDispatchedSection}>Open the full Dispatched list</button>
      </div>
      {rows.length === 0 ? <p className="dsk-empty" data-dsk-empty>{q ? "No dispatched machine matches this search." : "No machine has been dispatched yet."}</p> : (
        <ul className="dsk-rows">
          {rows.slice(0, LIMIT).map((m) => { const d = m.dispatch || {}; return (
            <li key={m.id} className="dsk-row is-ok" data-dsk-dispatched={m.id}>
              <div className="dsk-row-main">
                <span className="dsk-job-t"><b>{deskMachineName(m)}</b>{m.bomLabel ? <span className="dsk-sub"> · {m.bomLabel}</span> : null}</span>
                <span className="dsk-state">{d.customer || "Customer not written"}{d.address ? ` · ${d.address}` : ""}</span>
                <span className="dsk-since">{[d.gatePassNo, d.vehicleNo ? `Vehicle ${d.vehicleNo}` : "", d.dispatchDate ? rptFmtD(d.dispatchDate) : "", d.dispatchedByName ? `By ${d.dispatchedByName}` : ""].filter(Boolean).join(" · ")}</span>
              </div>
            </li>
          ); })}
        </ul>
      )}
    </div>
  );
}

function Desk({ rowsInput = {}, acts = {}, users = [], ph = false, now = Date.now() }) {
  const counts = useMemo(() => deskCounts(rowsInput), [rowsInput]);
  const openJobs = useMemo(() => deskJobs({ pendingItems: rowsInput.pendingItems, filter: "open" }).length, [rowsInput.pendingItems]);
  const sentN = useMemo(() => deskDispatched(rowsInput.all || []).length, [rowsInput.all]);
  const [tab, setTab] = useState("");
  // 19:39 audit: the Production Head page's own layout fixes (mtDesk.css) are scoped by data-ph-desk on its page flow
  const barRef = useRef(null);
  useEffect(() => {
    const flow = ph && barRef.current ? barRef.current.closest("[data-mtf-flow]") : null;
    if (!flow) return undefined;
    flow.setAttribute("data-ph-desk", "");
    return () => flow.removeAttribute("data-ph-desk");
  }, [ph]);
  const machinesN = DESK_DEPTS.reduce((n, d) => n + counts[d], 0);
  // One fixed-height bar (48 px + 12 px gap, every width) that AdminPreview reserves before this chunk arrives, so the
  // page never shifts; the open card below it appears only after a tap.
  const TABS = [["dept", ph ? "Operate" : "Machines", ph ? "Operate any department — every machine by department" : "All machines by department", Boxes, machinesN],
    ["jobs", "Jobs", "Pending jobs — who called, who completed", ClipboardList, openJobs], ["dispatched", "Dispatched", "Dispatched machines", Truck, sentN]];
  return (
    <>
      <div ref={barRef} className="dsk-bar" role="group" aria-label={ph ? "Operate any department" : "Find a machine, job or dispatch"} data-dsk={ph ? "ph" : "admin"} data-dsk-open={tab || undefined}>
        {TABS.map(([k, w, long, Icon, n]) => (
          <button key={k} type="button" className="dsk-tab" aria-pressed={tab === k} aria-expanded={tab === k} data-dsk-tab={k} data-n={n} title={long} aria-label={`${long}: ${n}`}
                  onClick={() => { tapHaptic(); setTab((cur) => (cur === k ? "" : k)); }}>
            <Icon size={18} aria-hidden="true" /><span>{w}</span><b className="tabular-nums">{n}</b>
          </button>
        ))}
      </div>
      {tab && (
        <section className="dsk" data-dsk-card={tab} aria-label={TABS.find((t) => t[0] === tab)[2]}>
          <div className="dsk-head">
            <h2 className="dsk-h2">{tab === "dept" ? (ph ? "Operate any department" : "All machines by department") : tab === "jobs" ? "Pending jobs — who called, who completed" : "Dispatched machines"}</h2>
            {ph && tab === "dept" && (
              <p className="dsk-help" data-dsk-help><Info size={16} aria-hidden="true" />
                <span>1. Pick a department. 2. Find the machine. 3. Tap its button — the same popup the department uses opens. Every action is saved with your name as Production Head.</span>
              </p>
            )}
          </div>
          {tab === "dept" && <DeptView rowsInput={rowsInput} acts={acts} now={now} />}
          {tab === "jobs" && <JobsView rowsInput={rowsInput} users={users} acts={acts} />}
          {tab === "dispatched" && <DispatchedView rowsInput={rowsInput} />}
        </section>
      )}
    </>
  );
}

/** The chunk's one export: the desk inside its own error box (a fault here never takes the tracker down). */
export default function MtDesk(props) {
  return <SafeBoundary name="mt-desk" label="Operate any department" render={() => <Desk {...props} />} />;
}

/** 2027-01-01 18:54 (owner: "dispatched k button ki placement upar rakhho jisme me dekh saku ki kitne machine dispatched hua he"):
 *  the "Dispatched (N)" button at the top of Machine Tracker (MtNavSummary.jsx, every tab) opens this list in a pop-up.
 *  onFull: switch to the Production tab's full Dispatched section (gate pass print, photo, undo) and open it. */
export function DispatchedDialog({ machines = [], onClose, onFull = null }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const n = deskDispatched(machines).length;
  const body = (
    <div className="dsk-backdrop" data-dispatched-dialog onClick={(e) => e.target === e.currentTarget && onClose()}>
      <FocusDialog aria-label={`Dispatched machines: ${n}`} className="dsk dsk-dialog">
        <div className="dsk-dialog-head">
          <h2 className="dsk-h2"><Truck size={20} aria-hidden="true" /> Dispatched <span className="tabular-nums">({n})</span></h2>
          <button type="button" className="dsk-btn is-tool" data-dispatched-dialog-close onClick={onClose}><X size={16} aria-hidden="true" /> Close</button>
        </div>
        <DispatchedView rowsInput={{ all: machines }} onFull={onFull ? () => { onClose(); onFull(); } : null} />
      </FocusDialog>
    </div>
  );
  return typeof document !== "undefined" ? createPortal(body, document.body) : body;
}

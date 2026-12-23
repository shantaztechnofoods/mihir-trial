// 2026-12-15 (owner-approved item 6, 23:20): the Finish & Transfer and Accept sheets open on a
// "boarding pass" — FROM → TO with a big arrow, machine model + serial in large mono, time spent vs
// planned and checklist / pending status chips — above the existing form fields. DISPLAY ONLY:
// every value comes from what the sheet already computed; nothing here reads or writes ERP data,
// validates, or gates a button. CSS: boardingPass.css (reduced motion honoured there).
import React from "react";
import { formatDuration } from "../../utils/handoverLogic.js";
import "./boardingPass.css";
import { StageIcon } from "../../shared/ui/StageIcon.jsx";   // 2026-12-17 (owner 16:26, premium item 1): department icon beside From / To

const ArrowIcon = () => (
  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6"
       strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M4 12h15M13 6l6 6-6 6" />
  </svg>
);

/** tone: "ok" | "wait" | "bad" | "info" */
export function PassChip({ tone = "info", children, ...rest }) {
  return <span className={`bp-chip is-${tone}`} {...rest}><i aria-hidden="true" />{children}</span>;
}

/**
 * kind:    "finish" | "accept" (data hook only)
 * model:   BOM key (e.g. M-20); name: the BOM label, optional
 * serial:  machine serial, optional
 * from / to / toLabel: route text ("To" or "Returns to")
 * stats:   [{ k, v, tone? }] — up to 3 cells under the perforation
 * chips:   React nodes (PassChip) — status line at the bottom
 */
export function BoardingPass({ kind, model, name, serial, from, to, toLabel = "To", statsLabel = "", stats = [], chips = null }) {
  return (
    <section className="bp-ticket" data-boarding-pass={kind} aria-label={`${from} to ${to}`}>
      <div className="bp-top">
        <div className="bp-id">
          <div className="bp-model">{model}{name && name !== model ? ` · ${name}` : ""}</div>
          {serial ? <div className="bp-serial" title={serial}>{serial}</div> : null}
        </div>
        <div className="bp-route">
          <div className="bp-stop">
            <span className="bp-k">From</span>
            <b className="bp-v" data-bp-from><StageIcon stage={from} size={16} />{from}</b>
          </div>
          <span className="bp-arrow"><ArrowIcon /></span>
          <div className="bp-stop is-to">
            <span className="bp-k">{toLabel}</span>
            <b className="bp-v" data-bp-to><StageIcon stage={to} size={16} />{to}</b>
          </div>
        </div>
      </div>
      <div className="bp-perf" aria-hidden="true" />
      {statsLabel && stats.length > 0 ? <div className="bp-stats-k">{statsLabel}</div> : null}
      {stats.length > 0 && (
        <dl className="bp-stats" style={{ gridTemplateColumns: `repeat(${stats.length}, minmax(0, 1fr))` }}>
          {stats.map((s) => (
            <div key={s.k} className={[s.tone ? `is-${s.tone}` : "", s.bare ? "is-bare" : ""].filter(Boolean).join(" ") || undefined}>
              <dt>{s.k}</dt>
              <dd>{s.v}</dd>
            </div>
          ))}
        </dl>
      )}
      {chips ? <div className="bp-chips">{chips}</div> : null}
    </section>
  );
}

const ChecklistChip = ({ ckTotal, ckLeft }) => (ckTotal > 0
  ? <PassChip tone={ckLeft ? "wait" : "ok"} data-bp-checklist>Checklist · {ckTotal - ckLeft} of {ckTotal} done</PassChip> : null);

// Open pending jobs on this machine (tracking only — they never block, except Trial → Ready, which the handler checks).
const OpenJobsChip = ({ openN }) => (
  <PassChip tone={openN ? "wait" : "ok"} data-bp-pending>{openN ? `${openN} open job${openN === 1 ? "" : "s"}` : "No open jobs"}</PassChip>);

/** Finish & Transfer: Target / Actual / Status (On time | Delay …) + checklist and pending chips. */
export function FinishPass({ machine, name, fromDepartment, toLabel, to, expectedMin, actualMinutes, overrunMinutes, isOverrun, ckTotal = 0, ckLeft = 0, openN = 0, owedN = 0 }) {
  return (
    <BoardingPass kind="finish" model={machine.bomKey} name={name} serial={machine.serialNo || ""} from={fromDepartment} toLabel={toLabel} to={to} statsLabel="Time"
      stats={[
        { k: "Target", v: formatDuration(expectedMin) },
        { k: "Actual", v: formatDuration(actualMinutes), tone: isOverrun ? "bad" : undefined },
        { k: "Status", bare: true, v: <PassChip tone={isOverrun ? "bad" : "ok"} data-bp-time>{isOverrun ? `Delay ${formatDuration(overrunMinutes)}` : "On time"}</PassChip> },
      ]}
      chips={<>
        <ChecklistChip ckTotal={ckTotal} ckLeft={ckLeft} />
        <OpenJobsChip openN={openN} />
        {owedN > 0 && <PassChip tone="wait" data-bp-new-pending>+{owedN} new pending item{owedN === 1 ? "" : "s"}</PassChip>}
      </>} />
  );
}

/** Accept: acceptance Window / Waiting / Status (On time | Accept overdue — 2026-12-23 MT audit M12, never "On hold") + checklist, pending and signature chips. */
export function AcceptPass({ handover, machine, bomDefs, timing, late, signed, openN = 0, ckTotal = 0, ckLeft = 0 }) {
  const hm = machine || null;
  return (
    <BoardingPass kind="accept" model={handover.bomKey || hm?.bomKey || ""} name={hm?.bomLabel || (bomDefs || {})[handover.bomKey]?.label || ""}
      serial={handover.serialNo || hm?.serialNo || ""} from={handover.fromDepartment || "—"} to={handover.toDepartment}
      stats={[
        { k: "Window", v: formatDuration(timing?.timeoutMinutes) },
        { k: "Waiting", v: formatDuration(timing?.minutes), tone: late ? "bad" : undefined },
        { k: "Status", bare: true, v: <PassChip tone={late ? "bad" : "ok"} data-bp-time>{late ? "Accept overdue" : "On time"}</PassChip> },
      ]}
      chips={<>
        <ChecklistChip ckTotal={ckTotal} ckLeft={ckLeft} />
        <OpenJobsChip openN={openN} />
        <PassChip tone={signed ? "ok" : "info"} data-bp-signed>{signed ? "Signed" : "Not signed yet"}</PassChip>
      </>} />
  );
}

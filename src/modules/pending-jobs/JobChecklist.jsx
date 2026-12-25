// src/modules/pending-jobs/JobChecklist.jsx — the "Mark jobs done" drawer as a
// checklist (owner item 5, 2026-12-15 23:20). Display + selection only: the
// per-row buttons come from Machine Tracker (renderActions, unchanged gates)
// and "Mark selected done" calls the EXISTING per-job done handler (resolve)
// once per ticked row. No new database logic, no new permission.
import React from "react";
import { pendingItemIsDone, pendingItemIsPart } from "../../stores/pendingItemsStore.js";
import { sameId } from "../../utils/sameId.js";
import { jobCheckTitle, jobCheckMeta, jobCanBulkDone, togglePick, livePicks, bulkDoneDefaultNote, runMarkSelectedDone } from "./jobChecklist.js";
import { MarkSelectedDoneBar } from "./MarkSelectedDoneBar.jsx";
import "./jobChecklist.css";
import "./flow-pj.css";   // 2026-12-24: FLOW design layer (visual only), loads after jobChecklist.css
import { PartThumb } from "../../shared/ui/PartThumb.jsx";   // 2026-12-17 (owner 16:26, premium item 2): the owed part's photo

// The drawer header: machine + serial ONCE (the rows do not repeat them).
export function JobsDrawerHead({ machine: m, parts = 0, work = 0, done = 0, onClose }) {
  const where = m?.status === "completed" ? "Ready" : (m?.currentDepartment || m?.stage || "—");
  return (
    <div className="pjc-head" data-jobs-drawer-head>
      <div className="min-w-0">
        <div className="pjc-head-title">Pending jobs · {m?.bomKey || "Machine"}</div>
        <div className="pjc-head-sub">{m?.serialNo ? <>S/N <span className="pjc-serial">{m.serialNo}</span> · </> : null}now in {where}</div>
        <div className="pjc-head-counts">
          <span className={parts ? "is-warn" : ""}>{parts} part{parts === 1 ? "" : "s"}</span>
          <span className={work ? "is-warn" : ""}>{work} work pending</span>
          <span className={done ? "is-ok" : ""}>{done} completed</span>
        </div>
      </div>
      <button type="button" aria-label="Close" onClick={onClose} className="pjc-close">✕</button>
    </div>
  );
}

// One machine's rows: tick box + short title + one muted line; done rows struck
// through and dimmed; the detail is one tap away on a phone (Show details).
export function JobChecklistGroup({ machine: m, list = [], pick, setPick, canTick, renderActions, renderDetail, renderOrigin, photoFor = null }) {
  const ids = pick?.ids || [], opened = pick?.open || [];
  return (
    <div className="pjc-list" data-check-list>
      {m?.status === "completed" && list.some((p) => p.status === "open") && (
        <span data-job-after-ready className="pjc-after-ready" title="This machine has reached Ready but still has outstanding items">
          still outstanding after Ready
        </span>
      )}
      {list.map((p) => {
        const done = pendingItemIsDone(p);
        const isPart = pendingItemIsPart(p);
        const can = !!canTick && canTick(p);
        const on = can && ids.some((x) => sameId(x, p.id));
        const open = opened.some((x) => sameId(x, p.id));
        const title = jobCheckTitle(p);
        const origin = renderOrigin ? renderOrigin(p) : null;
        const desc = String(p.description || "").trim();
        return (
          <div key={p.id} data-job-row={p.id} data-job-kind={isPart ? "part" : "work"} data-check-row={done ? "done" : can ? "pick" : "locked"}
               data-open={open ? "" : undefined} className={`pjc-row${done ? " is-done" : ""}${on ? " is-picked" : ""}`}>
            <div className="pjc-main">
              {can ? (
                <label className="pjc-tick">
                  <input type="checkbox" data-check-pick={p.id} checked={on} aria-label={`Select: ${title}`}
                         onChange={() => setPick((cur) => ({ ...cur, ids: togglePick(cur.ids, p.id) }))} />
                </label>
              ) : (
                <span className="pjc-tick pjc-tick-static" aria-hidden="true">
                  <span className={`pjc-box ${done ? "is-done" : isPart ? "is-part" : "is-locked"}`}>{done ? "✓" : isPart ? "📦" : ""}</span>
                </span>
              )}
              {isPart && photoFor && <PartThumb src={photoFor(p)} size={36} className="pjc-photo" />}
              <div className="pjc-text">
                <div className="pjc-title">
                  {done && <span className="sr-only">Done: </span>}{title}
                  {p.critical && <span data-job-critical-chip className="pjc-crit" title="Classified critical when it was raised">CRITICAL</span>}
                </div>
                <div className="pjc-meta" data-check-meta>{jobCheckMeta(p)}</div>
              </div>
            </div>
            <div className="pjc-actions">
              {renderActions ? renderActions(p) : null}
              <button type="button" className="pjc-more-btn" data-check-more={p.id} aria-expanded={open}
                      onClick={() => setPick((cur) => ({ ...cur, open: togglePick(cur.open, p.id) }))}>
                {open ? "Hide details" : "Show details"}
              </button>
            </div>
            <div className="pjc-more" data-check-detail>
              {origin && <div className="pjc-chips">{origin}</div>}
              {desc && desc !== title && <div className="text-[12px] text-slate-700 font-semibold">{p.description}</div>}
              {renderDetail ? renderDetail(p) : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// The sticky bar wired to the existing done handler. Only rows with today's
// per-row Work completed / Close job button (canComplete) can be ticked.
export function JobsDrawerDoneBar({ jobs = [], machine: m, pick, setPick, canComplete, resolve, toast }) {
  const doneable = resolve ? jobs.filter((p) => jobCanBulkDone(p, canComplete)) : [];
  const ids = livePicks(pick?.ids, jobs, canComplete);
  const chosen = doneable.filter((p) => ids.some((x) => sameId(x, p.id)));
  return (
    <MarkSelectedDoneBar count={ids.length} total={doneable.length} defaultNote={bulkDoneDefaultNote(chosen)}
      onSelectAll={() => setPick((cur) => ({ ...cur, ids: doneable.map((p) => p.id) }))}
      onClear={() => setPick((cur) => ({ ...cur, ids: [] }))}
      onRun={async (notes, onProgress) => {
        const r = await runMarkSelectedDone({ ids, resolve, notes, onProgress });
        setPick((cur) => ({ ...cur, ids: cur.ids.filter((x) => !r.done.some((d) => sameId(d, x))) }));
        const where = `${m?.bomKey || ""}${m?.serialNo ? ` · S/N ${m.serialNo}` : ""}`;
        if (toast && r.done.length) toast(`Work completed · ${r.done.length} job${r.done.length === 1 ? "" : "s"}`, where);
        if (toast && r.failed.length) toast("❌ NOT SAVED", `${r.failed.length} job${r.failed.length === 1 ? "" : "s"} · ${r.failed[0].error}`, "urgent");
        return r;
      }} />
  );
}

// src/modules/machine-tracker/StoreDeskMore.jsx — the store desk's "Work to complete" and department dashboard
// (owner 2027-01-01 09:54: "वर्क कंप्लीट लिस्ट दे दो ना उसको, और उसको हर डिपार्टमेंट का उसके डैशबोर्ड को होना चाहिए ...
// वो डिपार्टमेंट पर क्लिक करेगा स्टोर वाला देख सकेगा कि वो मशीन कहाँ पे है ... सीरियल्स का ऑप्शन देंगे, ऐड पेंडिंग और जो
// काम बाकी वो दिखेंगे, और पार्ट पेंडिंग").
//
//   Work to complete — open jobs for Stores (owed parts and "Part missing — no item code") and jobs this login raised,
//     each with "For … · From <dept> · <name> · <time> · S/N …" (jobByLine) and the EXISTING action of To give:
//     Issue now (To give's confirm step) / Give / Close (Part received). Nothing new is written here.
//   Machines by department — one tile per department (Rack, Assembly, Mechanical, Electrical, Trial, Ready) with
//     working / to accept / on hold / late and open parts; tap a tile to see its machines: where it is, what is
//     happening (stage, how long, hold reason, late), its open jobs (who raised, for whom), Serials (the existing
//     serial sheet; the store may correct / add PART serials when migration 121 allows it — owner 10:34 — never the
//     machine's main serial: no change handler is passed), Add pending (the existing Report an
//     issue popup, only where the database accepts it — storeAddPendingState) and Issue now for a part in stock.
// No accept, finish, hold, send or stage button. Loaded on demand together with StoreDeskView.jsx (storeDeskLazy.jsx),
// so the store desk and Machine Tracker chunks stay inside their size budgets and nothing shifts when it appears.
// Components of the Machine Tracker page chunk (the serial sheet) come in as props, so this chunk never imports it.
import React, { useEffect, useMemo, useState } from "react";
import { jobByLine, jobForText, workToComplete } from "../pending-jobs/index.js";
import { storeToGiveList } from "../pending-stock/index.js";
import { storeDeskWaitLabel } from "./storeDeskRows.js";
import { STORE_BOARD_DEPTS, storeBoardGroups, storeTileCounts, storeMachineState, storeAddPendingState, storeWorkAction, openJobsOf, isPartJob } from "./storeDeptBoard.js";
import { isStorePartSerialEditor } from "./storePartSerials.js";
import { storePartSerialEditReady } from "../../stores/outwardStore.js";
import "./storeDeskMore.css";

const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const whatOf = (p) => (p.itemName || p.itemCode ? `${p.itemName || p.itemCode}${p.qty != null && p.qty !== "" ? ` × ${p.qty}` : ""}` : p.description || "Job");
const clickIn = (rowSel, btnSel) => {
  const el = document.querySelector(rowSel);
  if (!el) return;
  el.scrollIntoView({ block: "center" });
  const b = btnSel ? el.querySelector(btnSel) : el;
  b?.click();
};
const jumpIssue = (id) => clickIn(`[data-store-to-give-row="${id}"]`, "[data-store-give]");
const jumpGive = (id) => clickIn(`[data-store-free-give="${id}"]`, null);

function ActionBtn({ kind, id, prefix }) {
  if (kind === "issue") return <button type="button" className="parts-arrived__btn parts-arrived__btn--issue" {...{ [`data-${prefix}-issue`]: id }} onClick={() => jumpIssue(id)}>Issue now</button>;
  if (kind === "give") return <button type="button" className="parts-arrived__btn parts-arrived__btn--issue" {...{ [`data-${prefix}-give`]: id }} onClick={() => jumpGive(id)}>Give / Close</button>;
  if (kind === "wait") return <span className="sdm-pill sdm-pill--wait">Waiting for stock</span>;
  return null;
}

function StoreWorkList({ jobs, machines, users, currentUser, readyIds, waitIds, canIssue, canGive }) {
  const lists = useMemo(() => workToComplete({ items: jobs, user: currentUser, machines, departments: [], isStore: true }), [jobs, currentUser, machines]);
  const [tab, setTab] = useState("forMe");
  const tabs = [["forMe", "For Stores"], ["iRaised", "I raised"]];
  const rows = lists[tab] || [];
  return (
    <section className="parts-arrived sdm-card" data-store-work aria-labelledby="store-work-title">
      <header className="parts-arrived__head">
        <div className="min-w-0">
          <h2 id="store-work-title" className="parts-arrived__title">Work to complete</h2>
          <p className="parts-arrived__sub">Jobs for Stores and jobs you raised. Tap Issue now or Give / Close to finish one.</p>
        </div>
      </header>
      <div className="sdm-tabs" role="group" aria-label="Work to complete">
        {tabs.map(([k, label]) => (
          <button key={k} type="button" className="sdm-tab" data-store-work-tab={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {label} <span className="sdm-num">{lists[k].length}</span>
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="parts-arrived__sub" data-store-work-empty style={{ marginTop: 10 }}>Nothing open here.</p>
      ) : (
        <ul className="parts-arrived__list">
          {rows.slice(0, 40).map((p) => {
            const act = storeWorkAction(p, { readyIds, waitIds, canIssue, canGive });
            return (
              <li key={p.id} className="parts-arrived__row" data-store-work-row={p.id}>
                <div className="parts-arrived__info">
                  <div className="parts-arrived__part"><span className="parts-arrived__name">{whatOf(p)}</span></div>
                  {(p.itemName || p.itemCode) && p.description && p.description !== p.itemName && <div className="parts-arrived__meta">{p.description}</div>}
                  <div className="parts-arrived__meta" data-job-by>{[jobForText(p), jobByLine(p, { users, machines })].filter(Boolean).join(" · ")}</div>
                </div>
                {act && <div className="parts-arrived__actions"><ActionBtn kind={act} id={p.id} prefix="store-work" /></div>}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const partsText = (n) => `${n} part${n === 1 ? "" : "s"} pending`;
function Tile({ d, c, on, onPick }) {
  const first = d === "Rack" ? `${c.total} on rack` : d === "Ready" ? `${c.total} ready` : `${c.working} working · ${c.toAccept} to accept`;
  return (
    <button type="button" data-store-dept={d} aria-pressed={on} onClick={onPick} className="sdm-tile"
            aria-label={`${d}: ${c.total} machine${c.total === 1 ? "" : "s"}, ${c.onHold} on hold, ${c.late} late, ${partsText(c.parts)}`}>
      <span className="sdm-tile__top"><span className="sdm-tile__name">{d}</span><span className="sdm-tile__n">{c.total}</span></span>
      <span className="sdm-tile__line">{first}</span>
      <span className="sdm-tile__line">
        <span className={c.onHold ? "sdm-bad" : ""}>{c.onHold} on hold</span> · <span className={c.late ? "sdm-bad" : ""}>{c.late} late</span>
      </span>
      <span className={`sdm-tile__line${c.parts ? " sdm-warn" : ""}`} data-store-dept-parts={c.parts}>{partsText(c.parts)}</span>
    </button>
  );
}

export function StoreDeskMore({ machineLog = [], handovers = [], jobs = [], items = {}, canDo = () => false, users = [], currentUser = null, onIssue = null, onReceive = null,
  isLate = () => false, timerOf = null, SerialsButton = null, serialData = null, canAddPending = false, onAddPending = null, onCorrectSerial = null, onAddSerial = null }) {
  const [pick, setPick] = useState(null);
  // 2027-01-01 (owner 10:34): the store corrects / adds PART serials in the same serial sheet (never the main serial:
  // no onChangeMain). The database must allow it (migration 121, store_part_serial_editor); until it answers yes the
  // sheet stays read-only, with a note when the database has not been updated.
  // The same migration (121) also lets a Stores-side login Add pending (store_raise_pending_item), so one answer
  // from the database covers both.
  const storeSide = isStorePartSerialEditor(currentUser, canDo);
  const serialEditor = storeSide && !!onCorrectSerial;
  const [dbSerial, setDbSerial] = useState(undefined);
  useEffect(() => {
    if (!storeSide) return undefined;
    let on = true;
    storePartSerialEditReady().then((v) => { if (on) setDbSerial(v); });
    return () => { on = false; };
  }, [storeSide]);
  const serialEdit = serialEditor && dbSerial === true ? { onCorrect: onCorrectSerial, onAdd: onAddSerial } : {};
  const serialNote = !serialEditor || dbSerial === undefined || dbSerial === true ? ""
    : dbSerial === null ? "Serials are view only until the database is updated — ask the admin." : "Serials are view only for this login.";
  const groups = useMemo(() => storeBoardGroups({ machines: machineLog, handovers }), [machineLog, handovers]);
  const counts = useMemo(() => Object.fromEntries(STORE_BOARD_DEPTS.map((d) => [d, storeTileCounts({ list: groups[d], handovers, jobs, isLate })])), [groups, handovers, jobs, isLate]);
  const give = useMemo(() => storeToGiveList({ jobs, machines: machineLog, items }), [jobs, machineLog, items]);
  const readyIds = useMemo(() => new Set(give.filter((r) => r.ready).map((r) => String(r.jobId))), [give]);
  const waitIds = useMemo(() => new Set(give.filter((r) => !r.ready).map((r) => String(r.jobId))), [give]);
  const canIssue = !!onIssue && canDo("outward", "bom");
  const canGive = !!onReceive && (canDo("inward", "submit") || canDo("outward", "bom"));
  const viaStore = storeSide && dbSerial === true;   // 2027-01-01: Add pending through DB 121 (no Change stage, no RLS change)
  const addAllowed = canAddPending || viaStore;
  const addOff = storeSide && dbSerial === null ? "Add pending is off until the database is updated — ask the admin." : "";
  const loginAdd = storeAddPendingState({ machine: { status: "active" }, allowed: addAllowed, hasHandler: !!onAddPending, offReason: addOff });
  const shown = pick ? groups[pick] || [] : [];
  const waitLabel = (m) => storeDeskWaitLabel(m, handovers);

  return (
    <>
      <StoreWorkList jobs={jobs} machines={machineLog} users={users} currentUser={currentUser} readyIds={readyIds} waitIds={waitIds} canIssue={canIssue} canGive={canGive} />
      <section className="parts-arrived sdm-card" style={{ borderLeftColor: "#2640B0", borderColor: "rgba(38,64,176,0.22)" }} aria-labelledby="store-desk-depts" data-store-board>
        <header className="parts-arrived__head">
          <div className="min-w-0">
            <h2 id="store-desk-depts" className="parts-arrived__title">Machines by department</h2>
            <p className="parts-arrived__sub">Tap a department to see where each machine is and what is happening.</p>
          </div>
        </header>
        <div className="sdm-tiles" role="group" aria-label="Departments">
          {STORE_BOARD_DEPTS.map((d) => <Tile key={d} d={d} c={counts[d]} on={pick === d} onPick={() => setPick((p) => (p === d ? null : d))} />)}
        </div>
        {pick && (
          <div className="sdm-dept" data-store-dept-open={pick}>
            <h3 className="sdm-dept__title">{pick} <span className="sdm-num">· {shown.length} machine{shown.length === 1 ? "" : "s"}</span></h3>
            {pick !== "Ready" && !loginAdd.ok && loginAdd.reason && shown.length > 0 && <p className="sdm-note" data-store-add-pending-off>{loginAdd.reason}</p>}
            {serialNote && shown.length > 0 && <p className="sdm-note" data-store-serial-note>{serialNote}</p>}
            {shown.length === 0 ? (
              <div className="parts-arrived__sub" data-store-dept-empty style={{ marginTop: 8 }}>No machines in {pick} right now.</div>
            ) : (
              <ul className="parts-arrived__list" data-store-dept-list={pick}>
                {shown.map((m) => {
                  const st = storeMachineState({ m, tile: pick, handovers, isLate, timerOf });
                  const open = openJobsOf(m, jobs);
                  const add = storeAddPendingState({ machine: m, allowed: addAllowed, hasHandler: !!onAddPending, offReason: addOff });
                  const ready = canIssue ? give.filter((r) => r.ready && sameId(r.machine.id, m.id)) : [];
                  return (
                    <li key={m.id} className="sdm-machine" data-store-machine={m.id}>
                      <div className="sdm-machine__head">
                        <div className="min-w-0">
                          <div className="parts-arrived__name">{m.bomKey || "Machine"}{m.serialNo ? ` · ${m.serialNo}` : ""}</div>
                          {m.bomLabel && <div className="parts-arrived__meta">{m.bomLabel}</div>}
                        </div>
                        {pick !== "Ready" && waitLabel(m) && <span className="sdm-pill sdm-pill--wait">{waitLabel(m)}</span>}
                      </div>
                      <dl className="sdm-facts">
                        <div><dt>Where</dt><dd data-store-where>{st.where}</dd></div>
                        {st.doing && <div><dt>Now</dt><dd data-store-doing>{st.doing}</dd></div>}
                        {st.held && <div><dt>Hold</dt><dd className="sdm-bad" data-store-hold>ON HOLD · {st.hold}</dd></div>}
                        {st.late && <div><dt>Late</dt><dd className="sdm-bad" data-store-late>{st.late}</dd></div>}
                      </dl>
                      {open.length > 0 && (
                        <div className="sdm-jobs" data-store-machine-jobs>
                          <div className="sdm-jobs__head">Open jobs: {open.length}</div>
                          <ul>
                            {open.slice(0, 4).map((p) => (
                              <li key={p.id} data-store-machine-job={p.id}>
                                <span className="sdm-jobs__what">{isPartJob(p) ? "Part: " : ""}{whatOf(p)}</span>
                                <span className="sdm-jobs__by" data-job-by>{[jobForText(p), jobByLine(p, { users, machines: machineLog, withMachine: false })].filter(Boolean).join(" · ")}</span>
                              </li>
                            ))}
                          </ul>
                          {open.length > 4 && <div className="parts-arrived__meta">+{open.length - 4} more</div>}
                        </div>
                      )}
                      <div className="sdm-actions">
                        {SerialsButton && serialData && <span className="sdm-serials" data-store-serials={m.id}><SerialsButton machine={m} data={serialData} {...serialEdit} /></span>}
                        {add.ok && <button type="button" className="parts-arrived__btn sdm-btn-add" data-store-add-pending={m.id} onClick={() => onAddPending(m, { viaStore })}>Add pending</button>}
                        {!add.ok && loginAdd.ok && add.reason && <span className="sdm-note" data-store-add-pending-off={m.id}>{add.reason}</span>}
                        {ready.slice(0, 1).map((r) => (
                          <button key={r.key} type="button" data-store-machine-issue={r.jobId} className="parts-arrived__btn parts-arrived__btn--issue" onClick={() => jumpIssue(r.jobId)}>Issue {r.name} × {r.qty}</button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </section>
    </>
  );
}

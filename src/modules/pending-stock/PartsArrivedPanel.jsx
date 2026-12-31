// src/modules/pending-stock/PartsArrivedPanel.jsx — "Parts arrived for machines" (2026-12-16).
// A read-only list on Pending Stock: Stores-owed part jobs whose part is now in stock
// (partsArrivedIssue.js). Each row has the EXISTING "Issue now" action: the same handler the
// Rack View uses (handleIssuePendingPart, passed in as onIssue) behind the same gate
// (canDo("outward","bom")), with the same two-step Issue now → Confirm issue × qty.
// No new write, no new permission. Renders nothing when no part is owed at all.
import React, { useMemo, useState } from "react";
import { partsArrivedExcept } from "./partsArrivedIssue.js";

// excludeJobIds (2026-12-31, bug hunt B): jobs another list on the same screen already shows (Pending Stock passes
// the To give list's jobs), left out here so one part never has two "Issue now" buttons.
export function PartsArrivedPanel({ jobs = [], machines = [], items = {}, onIssue = null, canDo = () => false, onToast = () => {}, excludeJobIds = null }) {
  const { rows, waiting } = useMemo(() => partsArrivedExcept({ jobs, machines, items }, excludeJobIds), [jobs, machines, items, excludeJobIds]);
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(null);
  const canIssue = !!onIssue && canDo("outward", "bom");

  if (rows.length === 0 && waiting === 0) return null;

  const issue = async (r) => {
    setBusy(r.jobId);
    let res;
    try { res = await onIssue(r.jobId); } catch (e) { res = { success: false, error: e?.message || String(e) }; }
    setBusy(null); setAsk(null);
    const label = r.machine.serialNo || r.machine.bomKey || "machine";
    if (!res || res.success === false) onToast("Could not issue", (res && res.error) || "", "urgent");
    else onToast(`${r.name} × ${r.qty} issued`, res.partial ? res.error : `${label} — stock deducted once, job completed`);
  };

  return (
    <section className="parts-arrived" data-parts-arrived aria-labelledby="parts-arrived-title">
      <header className="parts-arrived__head">
        <div className="min-w-0">
          <h2 id="parts-arrived-title" className="parts-arrived__title">
            Parts arrived for machines
            {rows.length > 0 && <span className="parts-arrived__count" data-parts-arrived-count>{rows.length}</span>}
          </h2>
          {rows.length > 0 && (
            <p className="parts-arrived__sub">These parts are in stock now. Issue each one to the machine that is waiting for it.</p>
          )}
        </div>
      </header>

      {rows.length === 0 ? (
        <div className="parts-arrived__empty" data-parts-arrived-empty>
          <div className="parts-arrived__empty-title">No owed parts have arrived yet</div>
          <div className="parts-arrived__empty-sub">
            {waiting} part{waiting === 1 ? " is" : "s are"} still owed to machines. They show here, ready to issue, as soon as Inward or a PO receive brings them in.
          </div>
        </div>
      ) : (
        <ul className="parts-arrived__list">
          {rows.map((r) => {
            const m = r.machine;
            const isBusy = busy === r.jobId;
            return (
              <li key={r.key} className="parts-arrived__row" data-parts-arrived-row={r.jobId} data-pending-item={r.code}>
                <div className="parts-arrived__info">
                  <div className="parts-arrived__part">
                    <span className="parts-arrived__name">{r.name}</span>
                    <span className="parts-arrived__qty">× {r.qty}{r.unit ? ` ${r.unit}` : ""}</span>
                  </div>
                  <div className="parts-arrived__meta">
                    <span className="font-mono">{r.code}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{m.bomKey || "Machine"}{m.serialNo ? ` ${m.serialNo}` : ""}</span>
                    {r.department && <><span aria-hidden="true"> · </span><span>{r.department}</span></>}
                    <span aria-hidden="true"> · </span>
                    <span className="parts-arrived__stock">{r.stock} in stock</span>
                  </div>
                </div>
                {canIssue && (
                  <div className="parts-arrived__actions">
                    {ask === r.jobId ? (
                      <>
                        <button data-needs-net type="button" data-pending-action="confirm" disabled={isBusy}
                                className="parts-arrived__btn parts-arrived__btn--go" onClick={() => issue(r)}>
                          {isBusy ? "Issuing…" : `Confirm issue × ${r.qty}`}
                        </button>
                        <button type="button" disabled={isBusy} className="parts-arrived__btn parts-arrived__btn--ghost" onClick={() => setAsk(null)}>Cancel</button>
                      </>
                    ) : (
                      <button data-needs-net type="button" data-pending-action="issue" disabled={busy != null}
                              title="Part is in stock — issue it from stock to this machine"
                              className="parts-arrived__btn parts-arrived__btn--issue" onClick={() => setAsk(r.jobId)}>Issue now</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

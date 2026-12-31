// src/modules/pending-stock/StoreToGive.jsx — the store's "To give" list (owner 2026-12-31 10:16: "इफ कोई मशीन में
// उसको बात देना बाकी है तो उसको शो होना चाहिए"). Shown in Pending Stock and at the top of the store desk in Machine
// Tracker. Every part the store still owes to a machine: part, qty, machine, department, and whether it can be
// given now. A part in stock has the EXISTING Issue now (onIssue = handleIssuePendingPart, gate canDo("outward","bom"),
// same confirm step as Parts arrived); nothing is issued without the person pressing Confirm. Reuses the
// .parts-arrived styles (pending-stock.css), so no new CSS. Show-only otherwise.
import React, { lazy, Suspense, useMemo, useState } from "react";
import { storeToGiveList, toGiveEmptyText } from "./storeToGive.js";
import { isStoresFreeTextJob } from "./partsArrivedIssue.js";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
// 2026-12-31 (owner 17:21 / 17:23): jobs assigned to Stores without an item code — own lazy chunk (size budget).
const StoreFreeParts = lazy(() => importWithReload(() => import("./StoreFreeParts.jsx")).then((m) => ({ default: m.StoreFreeParts })));

export function StoreToGive({ jobs = [], machines = [], items = {}, onIssue = null, canDo = () => false, onToast = () => {}, onOpenPending = null, users = [], onReceive = null }) {
  const rows = useMemo(() => storeToGiveList({ jobs, machines, items }), [jobs, machines, items]);
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(null);
  const canIssue = !!onIssue && canDo("outward", "bom");
  const readyN = rows.filter((r) => r.ready).length;
  const freeN = useMemo(() => (Array.isArray(jobs) ? jobs : []).filter(isStoresFreeTextJob).length, [jobs]);
  const emptyText = useMemo(() => (freeN && !rows.length ? "Parts asked for without an item code are listed below." : toGiveEmptyText(jobs, rows)), [jobs, rows, freeN]);   // 2026-12-31 (bug hunt B)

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
    <section className="parts-arrived" data-store-to-give aria-labelledby="store-to-give-title">
      <header className="parts-arrived__head">
        <div className="min-w-0">
          <h2 id="store-to-give-title" className="parts-arrived__title">
            To give
            {rows.length > 0 && <span className="parts-arrived__count" data-store-to-give-count>{rows.length}</span>}
          </h2>
          <p className="parts-arrived__sub">
            {rows.length === 0 ? emptyText
              : `Parts the store still owes to machines${readyN ? ` · ${readyN} in stock now` : ""}.`}
          </p>
        </div>
        {onOpenPending && (
          <button type="button" data-store-open-pending className="parts-arrived__btn parts-arrived__btn--ghost" onClick={onOpenPending}>Open Pending Stock</button>
        )}
      </header>
      {rows.length > 0 && (
        <ul className="parts-arrived__list">
          {rows.map((r) => {
            const m = r.machine;
            const isBusy = busy === r.jobId;
            return (
              <li key={r.key} className="parts-arrived__row" data-store-to-give-row={r.jobId} data-ready={r.ready ? "1" : "0"}>
                <div className="parts-arrived__info">
                  <div className="parts-arrived__part">
                    <span className="parts-arrived__name">{r.name}</span>
                    <span className="parts-arrived__qty">× {r.qty}{r.unit ? ` ${r.unit}` : ""}</span>
                  </div>
                  <div className="parts-arrived__meta">
                    <span>{m.bomKey || "Machine"}{m.serialNo ? ` ${m.serialNo}` : ""}</span>
                    {r.department && <><span aria-hidden="true"> · </span><span>{r.department}</span></>}
                    <span aria-hidden="true"> · </span>
                    <span className={r.ready ? "parts-arrived__stock" : undefined} style={r.ready ? undefined : { color: "#b45309", fontWeight: 700 }}>
                      {r.ready ? `In stock (${r.stock})` : "Waiting for stock"}
                    </span>
                  </div>
                </div>
                {canIssue && r.ready && (
                  <div className="parts-arrived__actions">
                    {ask === r.jobId ? (
                      <>
                        <button data-needs-net type="button" disabled={isBusy} className="parts-arrived__btn parts-arrived__btn--go" onClick={() => issue(r)}>
                          {isBusy ? "Issuing…" : `Confirm issue × ${r.qty}`}
                        </button>
                        <button type="button" disabled={isBusy} className="parts-arrived__btn parts-arrived__btn--ghost" onClick={() => setAsk(null)}>Cancel</button>
                      </>
                    ) : (
                      <button data-needs-net type="button" data-store-give={r.jobId} disabled={busy != null}
                              className="parts-arrived__btn parts-arrived__btn--issue" onClick={() => setAsk(r.jobId)}>Issue now</button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {freeN > 0 && <SafeBoundary name="store-free-parts" label="Part missing — no item code" render={() => <Suspense fallback={null}><StoreFreeParts jobs={jobs} machines={machines} users={users} onReceive={onReceive} canDo={canDo} onToast={onToast} /></Suspense>} />}
    </section>
  );
}

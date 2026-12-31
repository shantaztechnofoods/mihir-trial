// src/modules/pending-stock/StoreFreeParts.jsx — "Part missing — no item code" under the store's To give list
// (owner 2026-12-31 17:21 / 17:23: "पतरा है नहीं, स्टोर के पास ही जाना चाहिए ... उसमें स्टोर का नाम भी डाल दो ... तो वो
// सबको दिखे"). Every open job assigned to Stores that has NO Item Master code (typed as free text), with who raised
// it, from where, when and on which machine (jobByLine). Loaded on demand (React.lazy from StoreToGive.jsx) so the
// Pending Stock chunk stays inside its size budget.
//
// "Give / Close" uses the EXISTING Part received path (onReceive = handleReceivePendingItem, which the database
// allows a stock-inward login on a Stores job: receive_pending_part / pending_can_act, migration 058). A job with a
// part name is done once received (pendingItemIsDone). Nothing moves in stock: there is no item code. A job
// without a part name, or a critical one (needs its serial check), stays read-only here with a plain note — the
// database lets only the machine's department or an admin close it (resolve needs Finish & Transfer).
import React, { useMemo, useState } from "react";
import { isStoresFreeTextJob } from "./partsArrivedIssue.js";
import { jobByLine } from "../pending-jobs/index.js";

const sameId = (a, b) => a != null && b != null && String(a) === String(b);

export function StoreFreeParts({ jobs = [], machines = [], users = [], onReceive = null, canDo = () => false, onToast = () => {} }) {
  const rows = useMemo(() => (Array.isArray(jobs) ? jobs : []).filter(isStoresFreeTextJob)
    .sort((a, b) => String(a.raisedAt || "").localeCompare(String(b.raisedAt || ""))), [jobs]);
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(null);
  if (rows.length === 0) return null;
  const canGive = !!onReceive && (canDo("inward", "submit") || canDo("outward", "bom"));

  const give = async (p) => {
    setBusy(p.id);
    let res;
    try { res = await onReceive(p.id, { qty: Number(p.qty) > 0 ? Number(p.qty) : 1, notes: "Given by Stores" }); } catch (e) { res = { success: false, error: e?.message || String(e) }; }
    setBusy(null); setAsk(null);
    if (!res || res.success === false) onToast("Could not close", (res && res.error) || "", "urgent");
    else onToast("Given by Stores", `${p.itemName || p.description} — job closed`);
  };

  return (
    <div data-store-free-parts style={{ marginTop: 14 }}>
      <h3 className="parts-arrived__title" style={{ fontSize: 14 }}>
        Part missing — no item code <span className="parts-arrived__count" data-store-free-count>{rows.length}</span>
      </h3>
      <ul className="parts-arrived__list">
        {rows.map((p) => {
          const m = (Array.isArray(machines) ? machines : []).find((x) => x && sameId(x.id, p.machineId)) || null;
          const closable = !!String(p.itemName || "").trim() && !p.critical;
          return (
            <li key={p.id} className="parts-arrived__row" data-store-free-row={p.id}>
              <div className="parts-arrived__info">
                <div className="parts-arrived__part">
                  <span className="parts-arrived__name">{p.itemName || p.description}</span>
                  {p.qty != null && <span className="parts-arrived__qty">× {p.qty}</span>}
                </div>
                <div className="parts-arrived__meta" data-job-by>
                  {jobByLine(p, { users, machines })}{m ? "" : " · machine not on this screen"}
                </div>
                {p.itemName && p.description && p.description !== p.itemName && <div className="parts-arrived__meta">{p.description}</div>}
                {!closable && <div className="parts-arrived__meta" data-store-free-note style={{ color: "#b45309", fontWeight: 700 }}>The machine's department or an admin closes this one.</div>}
              </div>
              {canGive && closable && (
                <div className="parts-arrived__actions">
                  {ask === p.id ? (
                    <>
                      <button data-needs-net type="button" data-store-free-confirm={p.id} disabled={busy != null} className="parts-arrived__btn parts-arrived__btn--go" onClick={() => give(p)}>
                        {busy === p.id ? "Saving…" : "Confirm given"}
                      </button>
                      <button type="button" disabled={busy != null} className="parts-arrived__btn parts-arrived__btn--ghost" onClick={() => setAsk(null)}>Cancel</button>
                    </>
                  ) : (
                    <button data-needs-net type="button" data-store-free-give={p.id} disabled={busy != null} className="parts-arrived__btn parts-arrived__btn--issue" onClick={() => setAsk(p.id)}>Give / Close</button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

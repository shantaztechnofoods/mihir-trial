// src/modules/machine-tracker/StoreDeskView.jsx — Machine Tracker for a store login (owner 2026-12-31 10:16:
// "मशीन ट्रैकर के एक्सेस में ... डिपार्टमेंट पे क्लिक करके देख सकते हैं कितने कितने मशीन है ... कर कुछ नहीं सकता ...
// इफ कोई मशीन में उसको बात देना बाकी है तो उसको शो होना चाहिए"; 10:25 the Rack View with Fill Rack is the store's).
// Shown instead of "No department assigned" to a login that may issue a BOM and has no department and no
// production actions (isStoreDesk in MachinePage). VIEW ONLY: the "To give" list (with the existing Issue now)
// on top, then every department with its machine count; tap a department to see its machines. No accept,
// finish, send, hold or stage button here. The Production Rack View (Fill Rack / Direct Production) shows below
// it, behind its own permissions. Counts use the same owner rule as the Factory line (ownerDeptResolver, rule 53).
import React, { useMemo, useState } from "react";
import { StoreToGive, storeToGiveList } from "../pending-stock/index.js";
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";   // 2026-12-31 (owner 17:04): open jobs per machine
import { ownerDeptResolver, OWNER_DEPTS } from "../../utils/ownerDept.js";
import { storeDeskDept, storeDeskWaitLabel } from "./storeDeskRows.js";   // 2026-12-31 (bug hunt E)
import { sameId } from "../../utils/sameId.js";

export function StoreDeskView({ machineLog = [], handovers = [], jobs = [], items = {}, onIssue = null, canDo = () => false, onToast = () => {}, onOpenPending = null, users = [], onReceive = null }) {
  const [pick, setPick] = useState(null);
  const groups = useMemo(() => {
    const ownerOf = ownerDeptResolver(handovers);
    const list = Array.isArray(machineLog) ? machineLog : [];
    const byDept = Object.fromEntries([...OWNER_DEPTS, "Ready"].map((d) => [d, []]));
    for (const m of list) {
      if (!m) continue;
      if (m.stage === "Ready" || m.status === "completed") { if (m.status !== "dispatched") byDept.Ready.push(m); continue; }
      if (m.status && m.status !== "active") continue;
      const d = storeDeskDept(ownerOf(m));   // 2026-12-31 (bug hunt E): a rack machine (BOM Issued) is Assembly's, as in To give
      if (byDept[d]) byDept[d].push(m);
    }
    return byDept;
  }, [machineLog, handovers]);
  const shown = pick ? groups[pick] || [] : [];
  const waitingAccept = (m) => (handovers || []).some((h) => h && h.status === "pending" && sameId(h.machineId, m.id));
  const waitLabel = (m) => storeDeskWaitLabel(m, handovers);   // 2026-12-31 (bug hunt E)
  // 2026-12-31 (owner 17:04 "एक पार्ट पेंडिंग है तो पार्ट वहाँ पे डाल सकना चाहिए"): open jobs per machine (view only) and,
  // when a part owed to it is in stock, a jump to its existing Issue now in To give (same confirm step).
  const openN = (m) => jobs.filter((p) => sameId(p?.machineId, m.id) && pendingItemIsOpen(p)).length;
  const ready = useMemo(() => storeToGiveList({ jobs, machines: machineLog, items }).filter((r) => r.ready), [jobs, machineLog, items]);
  const jumpIssue = (id) => { const el = document.querySelector(`[data-store-to-give-row="${id}"]`); el?.scrollIntoView({ block: "center" }); el?.querySelector("[data-store-give]")?.click(); };

  return (
    <div className="space-y-4" data-store-desk>
      <StoreToGive jobs={jobs} machines={machineLog} items={items} onIssue={onIssue} canDo={canDo} onToast={onToast} onOpenPending={onOpenPending} users={users} onReceive={onReceive} />
      <section className="parts-arrived" style={{ borderLeftColor: "#2640B0", borderColor: "rgba(38,64,176,0.22)" }} aria-labelledby="store-desk-depts">
        <header className="parts-arrived__head">
          <div className="min-w-0">
            <h2 id="store-desk-depts" className="parts-arrived__title">Machines by department</h2>
            <p className="parts-arrived__sub">View only. Tap a department to see its machines.</p>
          </div>
        </header>
        <div className="flex flex-wrap gap-2 mt-3" role="group" aria-label="Departments">
          {Object.keys(groups).map((d) => (
            <button key={d} type="button" data-store-dept={d} aria-pressed={pick === d} onClick={() => setPick((p) => (p === d ? null : d))}
                    className="parts-arrived__btn" style={{ minHeight: 44, border: `1px solid ${pick === d ? "#2640B0" : "rgba(17,24,39,0.14)"}`, background: pick === d ? "rgba(38,64,176,0.08)" : "var(--surface-card, #fff)", color: pick === d ? "#2640B0" : "var(--text-strong, #111827)" }}>
              {d} <span style={{ fontVariantNumeric: "tabular-nums", marginLeft: 6 }}>{groups[d].length}</span>
            </button>
          ))}
        </div>
        {pick && (
          shown.length === 0 ? (
            <div className="parts-arrived__sub" data-store-dept-empty style={{ marginTop: 12 }}>No machines in {pick} right now.</div>
          ) : (
            <ul className="parts-arrived__list" data-store-dept-list={pick}>
              {shown.map((m) => (
                <li key={m.id} className="parts-arrived__row" data-store-machine={m.id}>
                  <div className="parts-arrived__info">
                    <div className="parts-arrived__part">
                      <span className="parts-arrived__name">{m.bomKey || "Machine"}{m.serialNo ? ` · ${m.serialNo}` : ""}</span>
                    </div>
                    <div className="parts-arrived__meta">
                      <span>{m.bomLabel || ""}</span>
                      {pick !== "Ready" && waitingAccept(m) && waitLabel(m) && <><span aria-hidden="true"> · </span><span style={{ color: "#b45309", fontWeight: 700 }}>{waitLabel(m)}</span></>}
                      {openN(m) > 0 && <span data-store-machine-jobs> · Open jobs: {openN(m)}</span>}
                    </div>
                  </div>
                  {onIssue && canDo("outward", "bom") && ready.filter((r) => sameId(r.machine.id, m.id)).slice(0, 1).map((r) => (
                    <button key={r.key} type="button" data-store-machine-issue={r.jobId} className="parts-arrived__btn parts-arrived__btn--issue" onClick={() => jumpIssue(r.jobId)}>Issue {r.name} × {r.qty}</button>
                  ))}
                </li>
              ))}
            </ul>
          )
        )}
      </section>
    </div>
  );
}

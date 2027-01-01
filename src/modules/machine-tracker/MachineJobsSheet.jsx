// src/modules/machine-tracker/MachineJobsSheet.jsx — one machine's "Pending
// jobs" sheet (owner 2026-12-14 11:54 / 11:57: it replaces the 3D button on the
// production card). LEFT: the parts owed to the machine (BOM short parts, Add
// Pending Item, parts owed at a hand-over) with their status and the existing
// Part received action. RIGHT: a department-wise overview — checklist remarks
// sent at Finish & Transfer, Report Issue calls, owed work and the current ON
// HOLD. Display only: the one action calls the page's existing Part received
// dialog. `inline` renders the same body inside the machine detail (History).
import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): one safe id compare — number vs string match, null never matches
import React, { useEffect, useRef, Suspense, lazy } from "react";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";   // 2026-12-15 (owner 23:37): every MT / TC pop-up traps Tab and gives focus back
import { fmtDate, svgDataUri } from "../../shared/format.js";
import { SignaturePad } from "../../shared/ui/SignaturePad.jsx";
import { JobHistory } from "../pending-jobs/index.js";
import { pendingItemRemaining, pendingItemIsOpen } from "../../stores/pendingItemsStore.js";
import { holdText, machineRemarks } from "./machineJobsView.js";
import { istStamp, userNameOf } from "../pending-jobs/index.js";   // 2027-01-01 18:39 (owner): who called each job and who completed it
import "./mtJobsSheet.css";
import { PartThumb } from "../../shared/ui/PartThumb.jsx";   // 2026-12-17 (owner 16:26, premium item 2): the owed part's photo
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
// 2026-12-18 10:59 (owner): the Called items of this machine. Loaded on demand (only when the sheet shows called items) so the Machine Tracker page download stays inside its size budget.
const LazyCalledInSheet = lazy(() => importWithReload(() => import("./CalledInSheet.jsx")).then((m) => ({ default: m.CalledInSheet })));
function CalledInSheet(props) {
  return <SafeBoundary name="mt-called-in-sheet" label="the Called list"><Suspense fallback={null}><LazyCalledInSheet {...props} /></Suspense></SafeBoundary>;
}

const when = (iso) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return `${fmtDate(d)} ${d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
};
const svgSrc = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
const nameOf = (users, id) => { if (!id) return ""; const u = (users || []).find((x) => x && sameId(x.id, id)); return u ? (u.fullName || u.username || "") : ""; };
// 2027-01-01 18:39 (owner): "वो किसने बाय डिफॉल्ट कॉल वे असेंबली और वो कोड बराबर किसने करेक्ट किया वो भी आना चाहिए" — person, department, time.
const Who = ({ p, users }) => {
  const by = (verb, id, d, at) => `${verb} ${[userNameOf(users, id), d, istStamp(at)].filter(Boolean).join(" · ")}`;
  return <div className="mjs-remark" data-sheet-who={p.id} style={{ fontWeight: 700 }}>{by(p.kind === "fault" ? "Called by" : "Raised by", p.raisedBy, p.raisedInDepartment, p.raisedAt)}{p.status === "resolved" ? ` — ${by("Completed by", p.resolvedBy, p.resolvedInDepartment, p.resolvedAt)}` : ""}</div>;
};

// The red ON HOLD banner: department, reason, who and since when.
export function HoldBanner({ hold, compact = false, mid = null }) {
  if (!hold) return null;
  return (
    <div className={`mjs-hold${compact ? " is-compact" : ""}`} role="status" data-hold-banner={mid ?? ""}>
      <span className="mjs-hold-tag" aria-hidden="true">⏸</span>
      <div className="mjs-hold-body">
        <div className="mjs-hold-title">ON HOLD <span className="mjs-hold-dept">in {hold.department}</span></div>
        <div className="mjs-hold-why">{hold.reason || "no reason recorded"}</div>
        {(hold.byName || hold.at) && <div className="mjs-hold-meta">{[hold.byName ? `by ${hold.byName}` : "", hold.at ? `since ${when(hold.at)}` : ""].filter(Boolean).join(" · ")}</div>}
      </div>
    </div>
  );
}

// Second line of the staff card's ON HOLD badge: department, who, since.
export function HoldMetaLine({ hold, mid = null }) {
  if (!hold) return null;
  return <span data-staff-hold-meta={mid ?? ""} style={{ flexBasis: "100%", fontSize: 13, fontWeight: 700 }}>in {hold.department}{hold.byName ? ` · by ${hold.byName}` : ""}{hold.at ? ` · since ${fmtDate(new Date(hold.at))}` : ""}</span>;
}

// "Remarks from Mechanical" on a card: the first two checklist remarks, the
// rest behind the sheet.
export function RemarksNote({ remarks = [], onMore = null, mid = null }) {
  const open = (remarks || []).filter((r) => r.open);
  if (!open.length) return null;
  const shown = open.slice(0, 2);
  return (
    <div className="mjs-rnote" data-card-remarks={mid ?? ""}>
      <div className="mjs-rnote-head"><LeadIcon e="📝" />Checklist remarks · {open.length} still pending</div>
      <ul>
        {shown.map((r) => (
          <li key={r.key}><b>{r.department ? `${r.department}: ` : ""}{r.label}</b>{r.remark ? <> — <span>{r.remark}</span></> : null}</li>
        ))}
      </ul>
      {open.length > shown.length && onMore && (
        <button type="button" className="mjs-rnote-more" onClick={onMore}>+{open.length - shown.length} more</button>
      )}
    </div>
  );
}

function PartRow({ row, users, canReceive, onReceive, photoFor = null }) {
  const p = row.job;
  const st = row.status;
  const receipts = Array.isArray(p.receipts) ? p.receipts : [];
  const left = pendingItemRemaining(p);
  return (
    <li className="mjs-part" data-tone={st.key} data-sheet-part={p.id}>
      <div className="mjs-part-head">
        {photoFor && <PartThumb src={photoFor(p)} size={40} className="mjs-part-photo" />}
        <div className="min-w-0">
          <div className="mjs-part-name">{p.itemName || p.itemCode || p.description}</div>
          <div className="mjs-part-meta">
            {p.itemCode && <span className="mjs-code">{p.itemCode}</span>}
            {p.qty != null && <span>qty <b>{p.qty}</b>{(Number(p.receivedQty) || 0) > 0 && left != null ? <> · {left} left</> : null}</span>}
            {p.assignedDepartment && <span>owed by {p.assignedDepartment}</span>}
            {p.critical && <span className="mjs-crit">CRITICAL</span>}
          </div>
        </div>
        <span className="mjs-pill" data-tone={st.key} data-part-status={st.key}><span className="mjs-dot" />{st.label}</span>
      </div>
      {p.description && p.description !== (p.itemName || p.itemCode) && <div className="mjs-part-desc">{p.description}{p.reason ? ` — ${p.reason}` : ""}</div>}
      <Who p={p} users={users} />
      {receipts.length > 0 && (
        <ul className="mjs-rcpts">
          {receipts.map((r) => {
            const v = r.verification || {};
            const serials = Array.isArray(v.serials) ? v.serials.filter(Boolean) : [];
            const who = v.receivedByPerson || r.receivedByName || nameOf(users, r.receivedBy);
            return (
              <li key={r.id} className="mjs-rcpt" data-sheet-receipt={r.id}>
                <div>
                  <b>{r.qtyReceived} received</b>{who ? ` · by ${who}` : ""}{r.receivedAt ? ` · ${when(r.receivedAt)}` : ""}
                  {serials.length > 0 && <div className="mjs-serials">S/N {serials.join(", ")}</div>}
                </div>
                {v.signatureSvg && <img className="mjs-sig" alt={`Signature of ${who || "receiver"}`} src={svgSrc(v.signatureSvg)} />}
              </li>
            );
          })}
        </ul>
      )}
      {row.open && onReceive && canReceive && canReceive(p) && (
        <button data-needs-net type="button" className="mjs-recv" data-sheet-receive={p.id} onClick={() => onReceive(p)}>
          <LeadIcon e="📦" />Part received
        </button>
      )}
    </li>
  );
}

function DeptCard({ g, users = [] }) {
  const openN = g.remarks.filter((r) => r.open).length + g.issues.filter((r) => r.open).length + g.owed.filter((r) => r.open).length;
  return (
    <section className="mjs-dept" data-sheet-dept={g.department}>
      <header className="mjs-dept-head">
        <span className="mjs-dept-name">{g.department}</span>
        {g.hold && <span className="mjs-dept-hold">ON HOLD</span>}
        <span className="mjs-dept-n">{openN ? `${openN} pending` : "all done"}</span>
      </header>
      {g.hold && <HoldBanner hold={g.hold} compact />}
      {g.remarks.length > 0 && (
        <div className="mjs-sub">
          <div className="mjs-sub-t">Checklist remarks sent at Finish &amp; Transfer</div>
          <ul>{g.remarks.map((r) => (
            <li key={r.key} className={r.open ? "" : "is-done"} data-sheet-remark={r.jobId ?? r.key}>
              <b>{r.label}</b>{r.mustDo ? <span className="mjs-must"> · Must do</span> : null}
              <div className="mjs-remark">{r.remark ? `"${r.remark}"` : "no remark written"}{r.open ? " · still pending" : " · done"}</div>
            </li>
          ))}</ul>
        </div>
      )}
      {g.issues.length > 0 && (
        <div className="mjs-sub">
          <div className="mjs-sub-t">Issues reported (called to {g.department})</div>
          <ul>{g.issues.map(({ job: p, open }) => (
            <li key={p.id} className={open ? "" : "is-done"} data-sheet-issue={p.id}>
              <b>{p.description}</b>
              <div className="mjs-remark">{p.raisedInDepartment ? `called by ${p.raisedInDepartment}` : "reported"}{p.raisedAt ? ` · ${when(p.raisedAt)}` : ""}{open ? " · open" : " · fixed"}</div>
              <Who p={p} users={users} />
            </li>
          ))}</ul>
        </div>
      )}
      {g.owed.length > 0 && (
        <div className="mjs-sub">
          <div className="mjs-sub-t">Work owed</div>
          <ul>{g.owed.map(({ job: p, open }) => (
            <li key={p.id} className={open ? "" : "is-done"} data-sheet-owed={p.id}>
              <b>{p.description}</b>
              <div className="mjs-remark">{p.reason ? `${p.reason} · ` : ""}{open ? "still pending" : "done"}</div>
              <Who p={p} users={users} />
            </li>
          ))}</ul>
        </div>
      )}
      {!g.hold && !g.remarks.length && !g.issues.length && !g.owed.length && <div className="mjs-none">Nothing recorded.</div>}
    </section>
  );
}

export function MachineJobsBody({ view, users = [], canReceive = null, onReceive = null, onOpenAll = null, photoFor = null }) {
  if (!view) return null;
  return (
    <div className="mjs-body" data-machine-jobs-body>
      {view.hold && <HoldBanner hold={view.hold} />}
      <div className="mjs-cols">
        <section className="mjs-col" data-sheet-side="parts" aria-label="Parts">
          <h3 className="mjs-col-t">Parts <span className="mjs-col-n">{view.openParts} owed</span></h3>
          {view.parts.length === 0
            ? <div className="mjs-none">No part is owed to this machine.</div>
            : <ul className="mjs-parts">{view.parts.map((row) => <PartRow key={row.job.id} row={row} users={users} canReceive={canReceive} onReceive={onReceive} photoFor={photoFor} />)}</ul>}
        </section>
        <section className="mjs-col" data-sheet-side="departments" aria-label="By department">
          <h3 className="mjs-col-t">By department <span className="mjs-col-n">{view.openOther} pending</span></h3>
          {view.departments.length === 0
            ? <div className="mjs-none">No remark, issue, owed work or hold on this machine.</div>
            : view.departments.map((g) => <DeptCard key={g.department} g={g} users={users} />)}
        </section>
      </div>
      {onOpenAll && (
        <button type="button" className="mjs-all" data-sheet-open-drawer onClick={onOpenAll}>Open every job with its full history →</button>
      )}
    </div>
  );
}

// The card button: "View pending (N)" (was "Pending jobs (N)"; 2026-12-17 10:56 owner, review item 4:
// distinct verbs — "Mark jobs done · N" opens the checklist drawer, "View pending (N)" opens this sheet).
export function PendingJobsButton({ machine, count = 0, hold = false, onOpen }) {
  if (!machine) return null;
  return (
    <button type="button" className={`mjs-card-btn${count ? " has" : ""}${hold ? " is-hold" : ""}`} data-card-pending-view={machine.id}
            aria-haspopup="dialog" onClick={onOpen}
            title={`${count} pending job${count === 1 ? "" : "s"} on ${machine.serialNo || machine.bomKey || "this machine"} — parts, remarks, issues and hold`}>
      <LeadIcon e="⏳" />View pending ({count})
    </button>
  );
}

export function MachineJobsSheet({ machine, view, users = [], canReceive = null, onReceive = null, onOpenAll = null, onClose, photoFor = null, called = null, onOpenCalled = null }) {   // 2026-12-18 10:59 (owner): + called (calledJobsForMachine) at the top
  const closeRef = useRef(null);
  useEffect(() => {
    const prev = typeof document !== "undefined" ? document.activeElement : null;
    try { closeRef.current?.focus(); } catch { /* focus only */ }
    return () => { try { if (prev && prev.isConnected) prev.focus(); } catch { /* focus only */ } };
  }, []);
  if (!machine) return null;
  const who = `${machine.bomLabel || machine.bomKey || "Machine"}${machine.serialNo ? ` · S/N ${machine.serialNo}` : ""}`;
  const now = machine.status === "completed" ? "Ready" : (machine.currentDepartment || machine.stage || "—");
  // Rendered in the page (like the Pending Jobs drawer), so the Part received
  // dialog (z 96) always sits on top of it.
  return (
    <div className="modal-backdrop mjs-backdrop" data-machine-jobs-sheet={machine.id} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <FocusDialog role="dialog" aria-modal="true" aria-label={`Pending jobs — ${who}`} className="mjs-sheet">
        <div className="mjs-head">
          <div className="min-w-0">
            <div className="mjs-title">Pending jobs</div>
            <div className="mjs-sub-head">{who} · now in {now}{view && view.hold ? ` · ${holdText(view.hold)}` : ""}</div>
          </div>
          <button ref={closeRef} type="button" aria-label="Close" className="mjs-x" onClick={onClose}>✕</button>
        </div>
        <div className="mjs-scroll">
          {called && <CalledInSheet called={called} users={users} onOpenAll={onOpenAll} onOpenCalled={onOpenCalled} />}
          <MachineJobsBody view={view} users={users} canReceive={canReceive} onReceive={onReceive} onOpenAll={onOpenAll} photoFor={photoFor} />
        </div>
      </FocusDialog>
    </div>
  );
}

export default MachineJobsSheet;

// ── Part received: who received the part and their signature (owner 2026-12-14 11:57) ──
export function ReceiveSignBlock({ receiverName = "", sigSvg = "", busy = false, onName, onSig }) {
  return (
    <div data-receive-sign className="mjs-recv-sign">
      <label htmlFor="mt-recv-by">Received by <span className="text-red-500">*</span></label>
      <input id="mt-recv-by" type="text" data-receive-by value={receiverName} disabled={busy} autoComplete="name"
             onChange={(e) => onName(e.target.value)} placeholder="Name of the person who received it" />
      <div className="mt-2" data-receive-signature>
        <label>Signature of the person who received it <span className="text-red-500">*</span></label>
        {sigSvg ? (
          <div>
            <div className="rounded bg-white border border-emerald-200 p-1 flex items-center justify-center" style={{ height: 64 }}>
              <img alt="Saved signature" src={svgDataUri(sigSvg)} style={{ maxHeight: 56, maxWidth: "100%" }} />
            </div>
            <div className="flex items-center justify-between mt-1">
              <div className="text-[12px] font-bold text-emerald-700" data-receive-signed>✓ Signature saved</div>
              <button type="button" disabled={busy} onClick={() => onSig("")}
                      className="min-h-[44px] px-3 -mr-3 text-[12px] font-bold text-slate-600 underline">Re-sign</button>
            </div>
          </div>
        ) : (
          <SignaturePad onSave={(svg) => onSig(svg)} />
        )}
      </div>
    </div>
  );
}

// ── Accept screen: the sender's Before Transfer remarks for this hand-over ──
export function AcceptRemarks({ remarks = [], fromDepartment = "" }) {
  if (!remarks.length) return null;
  return (
    <div data-accept-remarks className="rounded-lg px-3 py-2" style={{ background: "rgba(217, 119, 6,0.07)", border: "1px solid rgba(217, 119, 6,0.3)" }}>
      <div className="text-[12px] font-bold text-amber-700 mb-1"><LeadIcon e="📝" />Remarks from {fromDepartment} · still pending</div>
      <ul className="list-disc list-inside text-[12px] text-amber-800 space-y-0.5">
        {remarks.map((r) => <li key={r.key}><span className="font-semibold">{r.label}</span>{r.remark ? <> — "{r.remark}"</> : " — no remark written"}</li>)}
      </ul>
    </div>
  );
}

// ── Accept screen "Still pending" (moved from MachinePage, 2026-12-14): every
// open job of the machine, now with the remark written at Finish & Transfer,
// plus the sender's Before Transfer remarks for THIS hand-over read from its
// saved checklist (points already listed as an open job are skipped).
export function AcceptStillPending({ machine, handover, items = [], checklistResponses = [] }) {
  if (!handover) return null;
  const open = (items || []).filter((p) => sameId(p.machineId, handover.machineId) && pendingItemIsOpen(p));
  const openIds = new Set(open.map((p) => String(p.id)));
  const remarks = machine ? machineRemarks({ machine, items, checklistResponses, handoverId: handover.id }).filter((r) => r.open && !(r.jobId != null && openIds.has(String(r.jobId)))) : [];
  return (
    <>
      {open.length > 0 && (
        <div className="rounded-lg px-3 py-2" style={{ background: "rgba(217, 119, 6,0.07)", border: "1px solid rgba(217, 119, 6,0.3)" }}>
          <div className="text-[12px] font-bold text-amber-700 mb-1"><LeadIcon e="⏳" />Still pending</div>
          <ul className="list-disc list-inside text-[11px] text-amber-800 space-y-0.5">
            {open.map((p) => (
              <li key={p.id} data-accept-still={p.id}><span className="font-semibold">{p.raisedInDepartment}:</span> {p.description}
                {p.reason ? <span data-accept-still-remark={p.id} className="block pl-4 text-slate-700">Remark: "{p.reason}"</span> : null}
                {p.qty != null && (p.itemCode || p.itemName) ? <span className="block pl-4 text-slate-600">{p.kind === "fault" ? "Issue" : "Owed"} part · qty {p.qty}{(Number(p.receivedQty) || 0) > 0 ? ` · ${p.receivedQty} received` : ""}</span> : null}
              </li>
            ))}
          </ul>
        </div>
      )}
      <AcceptRemarks remarks={remarks} fromDepartment={handover.fromDepartment} />
    </>
  );
}

// ── Machine detail: every pending job on the machine with its full history ──
// (was inline in MachinePage; now shown whether or not a hand-over exists yet)
export function JobsHistoryList({ machineId, items = [], users = [] }) {
  const jobs = (items || []).filter((p) => sameId(p.machineId, machineId))
    .slice().sort((a, b) => String(a.raisedAt || "").localeCompare(String(b.raisedAt || "")));
  if (!jobs.length) return null;
  return (
    <div className="mt-3" data-detail-jobs-history={machineId}>
      <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">Pending jobs · history ({jobs.length})</div>
      <div className="space-y-2">
        {jobs.map((p) => (
          <div key={p.id} className="rounded-lg px-2.5 py-2" style={{ background: "rgba(17,24,39,0.03)", border: "1px solid rgba(17,24,39,0.08)" }}>
            <div className="text-[11px] font-semibold text-slate-800">
              {p.description}
              {p.itemCode && <span className="font-normal text-slate-500"> · <span className="font-mono">{p.itemCode}</span>{p.qty != null ? ` × ${p.qty}` : ""}</span>}
              <span className="font-normal text-slate-500"> · {p.assignedDepartment || "Unassigned"}</span>
            </div>
            <JobHistory item={p} users={users} compact />
          </div>
        ))}
      </div>
    </div>
  );
}

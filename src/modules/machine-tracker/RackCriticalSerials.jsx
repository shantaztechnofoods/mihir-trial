// src/modules/machine-tracker/RackCriticalSerials.jsx — 2026-12-10 (owner,
// 11:04 IST; preview approved 14:23 IST): a machine on the rack shows its
// critical parts and their serial numbers, read-only.
//   RackSerialsChip     "🔖 Serials (N)" on a rack card; one tap opens the
//                       Rack Details panel on the Critical Serials tab
//   RackSerialsTabLabel the tab's label ("Critical Serials (N)", phone "Serials (N)")
//   RackSerialsPanel    the tab body: name + code, qty, each serial number (or
//                       Confirmed / Not verified for a part without a serial),
//                       who issued it and when; Find serial for long lists
// Rows come from rptCriticalItems (modules/reports — the same rows the
// machine report prints) joined per part by rackCriticalView (rackSerials.js).
// MachinePage passes `data` = { outwardLog, auditLog, items, pendingItems,
// allUsers }; the rows are worked out once per machine until one of those
// lists changes. Nothing here writes. Look: rackSerials.css (--p-* tokens).
// MachinePage.jsx is at its size cap (tests/moduleGuards chaukidar 16), so
// every piece of this view lives here and MachinePage only places it.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { filterRackCritical, rackCriticalView, sourceRangeLabel, locateSerial, findSerialElsewhere, serialCorrectionError, SERIAL_FIX_REASONS, composeSerialReason, serialAddTarget, serialAddError, machineSerialError, machineSerialClash } from "./rackSerials.js";
import { flagField } from "../pending-jobs/index.js";
import { rptCriticalItems, rptWhen } from "../reports/index.js";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { FocusDialog } from "../../shared/ui/useDialogFocus.js";   // 2026-12-15 (owner 23:37): every MT / TC pop-up traps Tab and gives focus back
import "./rackSerials.css";
import { installKeyboardLift } from "./mtKeyboard.js";

// 2026-12-11 (owner approved item 10, 11:47): these sheets are portaled to <body>,
// outside the tracker root where mtKeyboard.js lifts a focused box above the phone
// keyboard (#569), so each sheet installs the same lift on its own backdrop.
// Layout / scroll only, phone only (mtKeyboard.js).
function useKeyboardLift(on) {
  const ref = useRef(null);
  useEffect(() => (on && ref.current ? installKeyboardLift(ref.current) : undefined), [on]);
  return ref;
}

// One cache for the whole page: reset whenever one of the source lists is a
// new array (every save replaces the list), so a shown serial is never stale.
let memo = { deps: [], byMachine: new Map() };
export function rackCritFor(data, machine) {
  if (!machine) return null;
  const d = data || {};
  const deps = [d.outwardLog, d.auditLog, d.items, d.pendingItems, d.allUsers];
  if (deps.some((x, i) => x !== memo.deps[i])) memo = { deps, byMachine: new Map() };
  const key = `${machine.id}|${machine.serialNo || ""}|${machine.issueId || ""}|${machine.bomKey || ""}`;
  if (!memo.byMachine.has(key)) {
    memo.byMachine.set(key, rackCriticalView(rptCriticalItems({ machine, outwardLog: d.outwardLog || [], auditLog: d.auditLog || [], items: d.items || {}, pendingItems: d.pendingItems || [], allUsers: d.allUsers || [] })));
  }
  return memo.byMachine.get(key);
}

// The chip sits inside the rack card (itself a button that opens the panel on
// its last tab): this tap opens the panel straight on Critical Serials. A real
// <button> so it is reachable with Tab and Enter; it stops the event so the
// card's own click / key does not also fire (same as the card's Send button).
export function RackSerialsChip({ slotId, machine, data, onOpen }) {
  const cv = rackCritFor(data, machine);
  if (!cv || !cv.items) return null;
  const open = (e) => {
    e.stopPropagation();
    onOpen();
    setTimeout(() => { try { document.querySelector("[role=dialog] [data-rack-tab-label=serials]")?.closest("[role=tab]")?.scrollIntoView({ block: "start", inline: "nearest" }); } catch { /* scroll only */ } }, 60);
  };
  return (
    <button type="button" data-rack-serials-chip={slotId} className="rcs-chip" onClick={open} onKeyDown={(e) => e.stopPropagation()}
          title={`${cv.items} critical part${cv.items === 1 ? "" : "s"} · ${cv.serialCount} serial number${cv.serialCount === 1 ? "" : "s"} — ${machine.serialNo || machine.bomKey}`}>
      <LeadIcon e="🔖" />{cv.serialCount ? `Serials (${cv.serialCount})` : `Critical parts (${cv.items})`}
    </button>
  );
}

export function RackSerialsTabLabel({ machine, data }) {
  const cv = rackCritFor(data, machine);
  return <span data-rack-tab-label="serials"><span className="hidden sm:inline">Critical </span>Serials{cv && cv.serialCount ? ` (${cv.serialCount})` : ""}</span>;
}

// 2026-12-10 15:09 IST (owner): "सुपर एडमिन ... मशीन प्रोडक्शन लाइन में से भी किधर भी ...
// सीरियल नंबर को चेंज कर सकना चाहिए आसानी से". A "🔖 Serials (N)" button on every
// Machine Tracker card (any stage, on hold too) opens the same Critical Serials
// view in its own sheet — read-only, plus the Super Admin's pencil. Portal to
// <body> so a moving / transformed card never clips the fixed sheet.
// 2026-12-14 11:49 IST (owner): Admin / Super Admin also get "+ Add serial" on a part with a
// missing serial and "Change" on the machine's MAIN serial (onAdd / onChangeMain, passed by
// MachinePage for admins only); for them the button shows even when no part is critical.
export function MachineSerialsButton({ machine, data, onCorrect = null, onAdd = null, onChangeMain = null }) {
  const [open, setOpen] = useState(false);
  const cv = rackCritFor(data, machine);
  const btnRef = useRef(null);
  const closeRef = useRef(null);
  const kbRef = useKeyboardLift(open);
  useEffect(() => {
    if (!open) return undefined;
    try { closeRef.current?.focus(); } catch { /* focus only */ }
    const btn = btnRef.current;
    const onKey = (e) => { if (e.key !== "Escape" || document.querySelector("[data-serial-fix-sheet]")) return; e.stopImmediatePropagation(); e.preventDefault(); setOpen(false); };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); try { if (btn && btn.isConnected) btn.focus(); } catch { /* focus only */ } };
  }, [open]);
  if (!machine || !cv || (!cv.items && !onChangeMain)) return null;
  const who = `${machine.bomLabel || machine.bomKey || "Machine"}${machine.serialNo ? ` · ${machine.serialNo}` : ""}`;
  return (
    <>
      <button ref={btnRef} type="button" data-machine-serials-btn={machine.id} className="rcs-card-btn" onClick={() => setOpen(true)} aria-haspopup="dialog"
              title={`${onChangeMain ? "Edit serial numbers · " : ""}${cv.items} critical part${cv.items === 1 ? "" : "s"} · ${cv.serialCount} serial number${cv.serialCount === 1 ? "" : "s"}`}>
        <LeadIcon e="🔖" />{cv.serialCount ? `Serials (${cv.serialCount})` : cv.items ? `Critical parts (${cv.items})` : "Edit serials"}
      </button>
      {open && typeof document !== "undefined" && createPortal(
        <div ref={kbRef} className="modal-backdrop rcs-view-backdrop" data-machine-serials-sheet={machine.id} onClick={(e) => e.target === e.currentTarget && setOpen(false)}>
          <FocusDialog role="dialog" aria-modal="true" aria-label={`${onChangeMain ? "Edit serial numbers" : "Critical serials"} — ${who}`} className="rcs-view">
            <div className="rcs-sheet-head">
              <div className="min-w-0">
                <div className="rcs-sheet-title">{onChangeMain ? "Edit serial numbers" : "Critical serials"}</div>
                <div className="rcs-sheet-sub">{who}{machine.stage ? ` · ${machine.stage}` : ""}{machine.holdActive ? " · ON HOLD" : ""}</div>
              </div>
              <button ref={closeRef} type="button" aria-label="Close" className="rcs-sheet-x" onClick={() => setOpen(false)}>✕</button>
            </div>
            <div className="rcs-view-body"><RackCriticalSerials machine={machine} view={cv} data={data} onCorrect={onCorrect} onAdd={onAdd} onChangeMain={onChangeMain} /></div>
          </FocusDialog>
        </div>, document.body)}
    </>
  );
}

// onCorrect: the Super Admin's handleCorrectCriticalSerial, or null for every
// other login (MachinePage passes it only for role super_admin) — then no
// pencil is drawn and the view stays read-only.
export function RackSerialsPanel({ machine, data, onCorrect = null, onAdd = null, onChangeMain = null }) {
  return <RackCriticalSerials machine={machine} view={machine ? rackCritFor(data, machine) : null} data={data} onCorrect={onCorrect} onAdd={onAdd} onChangeMain={onChangeMain} />;
}

const pad = (n, width) => String(n).padStart(width, "0");

export function RackCriticalSerials({ machine, view, data = null, onCorrect = null, onAdd = null, onChangeMain = null }) {
  const [q, setQ] = useState("");
  const [fix, setFix] = useState(null);   // { code, name, serial, n } — the serial being corrected; { mode: "add" | "main" } (Admin / Super Admin, 2026-12-14)
  if (!machine) {
    return (
      <div data-rack-serials="empty" className="rcs-empty">
        <div className="rcs-empty-title">This rack is empty</div>
        <div className="rcs-empty-sub">Critical parts and their serial numbers show here once a machine is on this rack.</div>
      </div>
    );
  }
  const who = machine.serialNo || machine.bomKey || "this machine";
  // 2026-12-14 11:49 IST (owner): the machine's MAIN serial with a Change button (Admin / Super Admin).
  const mainRow = onChangeMain ? (
    <div className="rcs-main" data-machine-serial-main={machine.id}>
      <div className="min-w-0"><div className="rcs-main-k">Machine serial number</div><div className="rcs-main-sn" data-machine-serial-now>{machine.serialNo || "—"}</div></div>
      <button type="button" className="rcs-add" data-machine-serial-change onClick={() => setFix({ mode: "main", serial: machine.serialNo || "" })}>Change</button>
    </div>
  ) : null;
  const sheet = fix && (onCorrect || onAdd || onChangeMain) && typeof document !== "undefined"
    ? createPortal(<CorrectSerialSheet machine={machine} data={data} fix={fix} onCorrect={fix.mode === "main" ? onChangeMain : fix.mode === "add" ? onAdd : onCorrect} onClose={() => setFix(null)} />, document.body) : null;
  if (!view || !view.items) {
    return (
      <>
        {mainRow}
        <div data-rack-serials="none" className="rcs-empty">
          <div className="rcs-empty-title">No critical parts on this machine</div>
          <div className="rcs-empty-sub">{who} has no part marked critical in its BOM issue or pending jobs.</div>
        </div>
        {sheet}
      </>
    );
  }
  const rows = filterRackCritical(view.rows, q);
  const allOk = view.open === 0;
  return (
    <div data-rack-serials={machine.serialNo || machine.id} className="rcs">
      {mainRow}
      <div className="rcs-head">
        <dl className="rcs-stats" aria-label={`Critical parts of ${who}`}>
          <div className="rcs-stat"><dt>Critical parts</dt><dd data-rcs-parts>{view.items}</dd></div>
          <div className="rcs-stat"><dt>Serials</dt><dd data-rcs-serials>{view.serialCount}</dd></div>
          <div className="rcs-stat" data-tone={allOk ? "ok" : "warn"}><dt>Recorded</dt><dd data-rcs-done>{view.done}<span className="rcs-of">/{view.items}</span></dd></div>
        </dl>
        {view.serialCount > 8 && (
          <label className="rcs-find">
            <span className="rcs-find-label">Find serial</span>
            <input data-rack-serial-find type="search" inputMode="search" autoComplete="off" spellCheck="false" value={q}
                   onChange={(e) => setQ(e.target.value)} placeholder="Type part of a serial" />
          </label>
        )}
      </div>
      {rows.length === 0 && <div className="rcs-nomatch">No part or serial matches “{q}”.</div>}
      <ul className="rcs-list">
        {rows.map((r) => {
          const width = String(r.serials.length).length;
          return (
            <li key={r.key} data-rack-serial-item={r.code} data-status={r.status} data-tone={r.tone} className="rcs-part">
              <div className="rcs-part-head">
                <div className="rcs-part-id">
                  <div className="rcs-name">{r.name}</div>
                  <div className="rcs-meta">
                    {r.code && <span className="rcs-code">{r.code}</span>}
                    <span>Qty <b>{r.qty}</b>{r.unit ? ` ${r.unit}` : ""}</span>
                  </div>
                </div>
                <span className="rcs-pill" data-tone={r.tone}><span className="rcs-dot" />{r.label}</span>
              </div>
              {r.serials.length > 0 && (
                <ol data-rack-serial-list className="rcs-grid">
                  {r.serials.map((s, i) => (r.match && !r.match.includes(i) ? null : (
                    <li key={`${s}-${i}`} data-serial-no={s} className="rcs-sn">
                      <span className="rcs-n">{pad(i + 1, width)}</span>
                      <span className="rcs-sn-text">{s}</span>
                      {onCorrect && (locateSerial({ machine, ...(data || {}) }, r.code, s) || {}).editable && (
                        <button type="button" className="rcs-fix" data-serial-fix={s} aria-label={`Correct serial ${s}`} title="Correct this serial number (Admin)"
                                onClick={() => setFix({ code: r.code, name: r.name, serial: s, n: i + 1, of: r.serials.length })}>
                          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" /></svg>
                        </button>
                      )}
                    </li>
                  )))}
                </ol>
              )}
              {r.missing > 0 && <div className="rcs-note" data-tone="warn">{r.missing} serial{r.missing === 1 ? "" : "s"} not recorded yet.</div>}
              {onAdd && r.status !== "not_issued" && serialAddTarget({ machine, ...(data || {}) }, r.code) && (
                <button type="button" className="rcs-add" data-serial-add={r.code} aria-label={`Add a serial number for ${r.name}`}
                        onClick={() => setFix({ mode: "add", code: r.code, name: r.name, serial: "", n: r.serials.length + 1, of: Math.max(r.qty, r.serials.length + 1) })}>+ Add serial</button>
              )}
              {r.verifyOnly && <div className="rcs-note">{r.status === "verified" ? "No serial number on this part — checked and confirmed at issue." : "No serial number or check recorded for this part yet."}</div>}
              {r.status === "not_issued" && <div className="rcs-note" data-tone="warn">Not fitted yet{r.remark ? ` — ${r.remark}` : ""}.</div>}
              <div className="rcs-src">
                {r.sources.map((x, i) => (
                  <div key={i} data-rack-serial-source>
                    {[sourceRangeLabel(x, r.sources.length > 1), x.via, x.by ? `by ${x.by}` : "", rptWhen(x.when)].filter(Boolean).join(" · ")}
                  </div>
                ))}
              </div>
            </li>
          );
        })}
      </ul>
      {/* Portal to <body>: a parent with backdrop-filter / transform (the card sheet, the rack panel) would otherwise trap this fixed sheet under it. */}
      {sheet}
    </div>
  );
}

// ── Super Admin: correct one serial (owner 2026-12-10 14:35 IST) ────────────
// Step 1: the right serial + the reason. Step 2: "Are you sure?" old → new.
// A mistake only turns its box red (owner's rule); a duplicate names the
// machine that already has it. Saving writes to the record the serial came
// from (handleCorrectCriticalSerial → DB correct_critical_serial, migration 084).
// 2026-12-14 11:49 IST (owner): the same two-step sheet also adds a missing serial
// (fix.mode "add" → handleAddCriticalSerial, DB add_critical_serial) and changes the
// machine's MAIN serial (fix.mode "main" → handleChangeMachineSerial, DB change_machine_serial).
function CorrectSerialSheet({ machine, data, fix, onCorrect, onClose }) {
  const mode = fix.mode || "fix";
  const T = { fix: ["Correct serial number", "Correct serial number", "Save correction"], add: ["Add serial number", "Serial number", "Save serial"], main: ["Change machine serial number", "New machine serial number", "Save new serial"] }[mode];
  const [serial, setSerial] = useState(fix.serial);
  const [reason, setReason] = useState("");
  const [kind, setKind] = useState("");   // quick reason (owner 15:09): typo | replaced
  const fullReason = composeSerialReason(kind, reason);
  const [step, setStep] = useState("edit");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState({ field: "", text: "" });
  const inputRef = useRef(null);
  const who = machine.serialNo || machine.bomKey || "this machine";
  const kbRef = useKeyboardLift(true);
  // Focus goes into the sheet and back to the pencil that opened it on close.
  useEffect(() => { const back = document.activeElement; try { inputRef.current?.focus(); inputRef.current?.select(); } catch { /* focus only */ }
    return () => { try { if (back && back.isConnected) back.focus(); } catch { /* focus only */ } }; }, []);
  // Escape closes this sheet only (not the Rack Details panel under it).
  useEffect(() => {
    const onKey = (e) => { if (e.key !== "Escape") return; e.stopImmediatePropagation(); e.preventDefault(); if (!busy) onClose(); };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [busy, onClose]);
  const check = () => {
    const bad = mode === "add" ? serialAddError({ newSerial: serial, reason: fullReason }) : mode === "main" ? machineSerialError({ oldSerial: fix.serial, newSerial: serial, reason: fullReason }) : serialCorrectionError({ oldSerial: fix.serial, newSerial: serial, reason: fullReason });
    if (bad) { const field = /reason/i.test(bad) ? "reason" : "serial"; setErr({ field, text: bad }); flagField(`[data-fix-field="${field}"]`); return false; }
    const dup = mode === "main" ? machineSerialClash((data || {}).machineLog, machine, serial) : findSerialElsewhere(data || {}, fix.code, serial, fix.serial);
    if (dup) { setErr({ field: "serial", text: mode === "main" ? `Already used by ${dup.label}` : `Already recorded for this part on ${dup.label}` }); flagField('[data-fix-field="serial"]'); return false; }
    setErr({ field: "", text: "" }); return true;
  };
  const save = async () => {
    if (busy) return;
    setBusy(true);
    let r;
    try { r = await onCorrect(mode === "main" ? { machineId: machine.id, newSerial: serial.trim(), reason: fullReason, reasonKind: kind } : { machineId: machine.id, itemCode: fix.code, itemName: fix.name, oldSerial: fix.serial, newSerial: serial.trim(), reason: fullReason, reasonKind: kind }); }
    catch (e) { r = { success: false, error: (e && e.message) || "Correction failed" }; }
    setBusy(false);
    if (r && r.success) { onClose(); return; }
    setStep("edit");
    const field = (r && r.field) || "serial";
    setErr({ field, text: `NOT SAVED — ${(r && r.error) || "Correction failed"}` });
    flagField(`[data-fix-field="${field}"]`);
  };
  return (
    <div ref={kbRef} className="modal-backdrop rcs-sheet-backdrop" data-serial-fix-sheet onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <FocusDialog role="dialog" aria-modal="true" aria-label={T[0]} className="rcs-sheet" data-fix-mode={mode}>
        <div className="rcs-sheet-head">
          <div>
            <div className="rcs-sheet-title">{step === "edit" ? T[0] : "Are you sure?"}</div>
            <div className="rcs-sheet-sub">{mode === "main" ? `${machine.bomLabel || machine.bomKey || "Machine"}${machine.stage ? ` · ${machine.stage}` : ""}` : `${fix.name}${fix.code ? ` · ${fix.code}` : ""} · ${who}${fix.of > 1 ? ` · serial ${fix.n} of ${fix.of}` : ""}`}</div>
          </div>
          <button type="button" aria-label="Close" className="rcs-sheet-x" onClick={onClose} disabled={busy}>✕</button>
        </div>
        {step === "edit" ? (
          <div className="rcs-sheet-body">
            {mode !== "add" && <div className="rcs-fix-row"><span className="rcs-fix-k">Now recorded</span><span className="rcs-fix-old" data-fix-old>{fix.serial || "—"}</span></div>}
            <label className="rcs-fix-label" htmlFor="rcs-fix-serial">{T[1]}</label>
            <input id="rcs-fix-serial" ref={inputRef} data-fix-field="serial" className="rcs-fix-input" value={serial} maxLength={80} autoComplete="off" spellCheck="false"
                   aria-invalid={err.field === "serial"} aria-describedby={err.field === "serial" ? "rcs-fix-error" : undefined} onChange={(e) => { setSerial(e.target.value); if (err.field === "serial") setErr({ field: "", text: "" }); }} />
            <div className="rcs-fix-label" id="rcs-fix-reason-label">Reason</div>
            <div data-fix-field="reason" className="rcs-fix-reasons">
              <div role="group" aria-labelledby="rcs-fix-reason-label" className="rcs-fix-kinds">
                {SERIAL_FIX_REASONS.map((r) => (
                  <button key={r.key} type="button" aria-pressed={kind === r.key} data-fix-reason-kind={r.key} className="rcs-fix-kind"
                          onClick={() => { setKind(kind === r.key ? "" : r.key); if (err.field === "reason") setErr({ field: "", text: "" }); }}>{r.label}</button>
                ))}
              </div>
              <textarea id="rcs-fix-reason" aria-labelledby="rcs-fix-reason-label" className="rcs-fix-input rcs-fix-reason" rows={2} value={reason}
                        placeholder={kind === "replaced" ? "Optional — e.g. old motor burnt, new one fitted" : kind ? "Optional — more detail" : "Pick a reason above or write it here"}
                        aria-invalid={err.field === "reason"} aria-describedby={err.field === "reason" ? "rcs-fix-error" : undefined} onChange={(e) => { setReason(e.target.value); if (err.field === "reason") setErr({ field: "", text: "" }); }} />
            </div>
            {err.text && <div className="rcs-fix-err" role="alert" id="rcs-fix-error" data-fix-error>{err.text}</div>}
            <div className="rcs-fix-note">{mode === "main" ? "Only the machine serial number changes; its BOM issue and Pending Stock rows follow it. Stage, stock and history stay as they are; the old and new serial and the reason are saved in the audit trail." : mode === "add" ? "The serial is added to this part's BOM issue record. Stock and everything else stay as they are; the serial and the reason are saved in the audit trail." : "Only this serial number changes. Stock and everything else stay as they are; the old and new serial and the reason are saved in the audit trail."}</div>
          </div>
        ) : (
          <div className="rcs-sheet-body">
            <div className="rcs-fix-compare" data-fix-compare>
              {mode !== "add" && <span className="rcs-fix-old">{fix.serial || "—"}</span>}
              {mode !== "add" && <span className="rcs-fix-arrow" aria-hidden="true">→</span>}
              <span className="rcs-fix-new">{serial.trim()}</span>
            </div>
            <div className="rcs-fix-row"><span className="rcs-fix-k">Reason</span><span data-fix-reason-shown>{fullReason}</span></div>
            {err.text && <div className="rcs-fix-err" role="alert" id="rcs-fix-error" data-fix-error>{err.text}</div>}
          </div>
        )}
        <div className="rcs-sheet-foot">
          {step === "edit" ? (
            <>
              <button type="button" className="rcs-btn-2" onClick={onClose}>Cancel</button>
              <button type="button" className="rcs-btn-1" data-fix-review onClick={() => { if (check()) setStep("confirm"); }}>Review change</button>
            </>
          ) : (
            <>
              <button type="button" className="rcs-btn-2" onClick={() => setStep("edit")} disabled={busy}>Back</button>
              <button data-needs-net type="button" className="rcs-btn-1" data-fix-save onClick={save} disabled={busy}>{busy ? "Please wait…" : T[2]}</button>
            </>
          )}
        </div>
      </FocusDialog>
    </div>
  );
}

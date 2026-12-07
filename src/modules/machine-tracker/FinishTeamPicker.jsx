// src/modules/machine-tracker/FinishTeamPicker.jsx — Finish & Transfer: workers,
// Main / Responsible Employee, admin "Assign Acting Main Employee" and the Main
// Employee's signature. Restored on the owner's yes (2026-12-07 17:29) from the
// original code that be7af20 (PR #52) and 3ff54f7 (PR #58) removed (App.jsx at
// be7af20^, "Migration 029 + Feature 3/4 — Workers + Main Employee picker").
// Presentational: the popup state lives in MachinePage (finishModal) and every
// change goes through setFinishModal, exactly as before.
import React from "react";
import { SignaturePad } from "../../shared/ui/SignaturePad.jsx";
import { finishTeamPeople } from "./restoredRules.js";

export function FinishTeamPicker({ finishModal, setFinishModal, fromDepartment, allUsers = [], settings = null, currentUser = null, isAdminUser = false, disabled = false }) {
  const people = finishTeamPeople(allUsers, settings?.employeeMembers, fromDepartment);
  const hasAnyWorkers = people.length > 0;
  const workedBy = Array.isArray(finishModal.workedBy) ? finishModal.workedBy : [];
  const mainId = finishModal.mainEmployeeId || null;
  const removeWorker = (id) => setFinishModal((prev) => {
    if (!prev) return prev;
    const nextList = (prev.workedBy || []).filter((x) => x !== id);
    const nextMain = prev.mainEmployeeId === id ? (nextList.find((x) => !String(x).startsWith("emp:")) || null) : prev.mainEmployeeId;
    return { ...prev, workedBy: nextList, mainEmployeeId: nextMain, mainSigSvg: null, actingMainId: prev.actingMainId === id ? null : prev.actingMainId };
  });
  const chipName = (id) => {
    if (String(id).startsWith("emp:")) {
      const empId = String(id).slice(4);
      return (settings?.employeeMembers || []).find((m) => m.id === empId)?.name || id;
    }
    const u = (allUsers || []).find((x) => x.id === id);
    return u ? (u.fullName || u.username || id) : id;
  };
  // 2026-10-30 — Acting Main Employee. When the department's regular Main
  // Employee is unavailable, an admin may assign another ERP user to act for
  // them. They are added to the workers, become Main, and must still sign.
  // Recorded on the handover snapshot and in the audit trail as "acting".
  const actingId = finishModal.actingMainId || null;
  const actingChoices = isAdminUser
    ? (allUsers || []).filter((u) => u && u.status !== "disabled" && !workedBy.includes(u.id)
        && !(Array.isArray(u.departments) && u.departments.includes(fromDepartment)))
    : [];
  const assignActing = (id) => setFinishModal((prev) => {
    if (!prev || !id) return prev;
    const base = (prev.workedBy || []).filter((x) => x !== prev.actingMainId);
    return { ...prev, workedBy: [...base, id], mainEmployeeId: id, actingMainId: id, mainSigSvg: null };
  });
  const actingBlock = isAdminUser && (actingChoices.length > 0 || actingId) ? (
    <div className="mt-3 pt-3 border-t border-slate-200" data-acting-main>
      <div className="text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">Regular Main Employee unavailable?</div>
      {actingId ? (
        <div className="rounded-lg px-3 py-2 flex items-center gap-2 flex-wrap bg-amber-50 border border-amber-200">
          <span className="text-[11px] font-bold text-amber-800">Acting Main Employee: {chipName(actingId)}</span>
          <span className="text-[10px] text-amber-700">assigned by {currentUser?.fullName || currentUser?.username || "admin"}</span>
          <button type="button" onClick={() => removeWorker(actingId)} disabled={disabled}
                  className="ml-auto text-[10px] text-slate-500 hover:text-red-500 underline">Remove</button>
        </div>
      ) : (
        <select value="" onChange={(e) => { if (e.target.value) assignActing(e.target.value); }} disabled={disabled}
                aria-label="Assign Acting Main Employee" data-acting-select
                className="w-full bg-white border border-amber-300 rounded-md px-2 py-1.5 text-[11px] text-slate-900 outline-none focus:border-amber-400 focus:ring-2 focus:ring-amber-50 transition-colors">
          <option value="">Admin: assign an Acting Main Employee…</option>
          {actingChoices.map((u) => (
            <option key={u.id} value={u.id}>{u.fullName || u.username}{u.username && u.fullName ? ` (${u.username})` : ""}</option>
          ))}
        </select>
      )}
      <div className="text-[10px] text-slate-500 mt-1">The acting employee is added to the workers, becomes Main and must sign below.</div>
    </div>
  ) : null;
  // 2026-10-31 — compact one-row picker. Every employee of the department is
  // selectable (ERP logins and Settings → Employees alike): exactly one Main /
  // Responsible Employee (who signs) and any number of working employees.
  const others = workedBy.filter((id) => id !== mainId);
  const chooseMain = (id) => setFinishModal((prev) => {
    if (!prev) return prev;
    const rest = (prev.workedBy || []).filter((x) => x !== id && x !== prev.mainEmployeeId);
    return { ...prev, workedBy: id ? [id, ...rest] : rest, mainEmployeeId: id || null, mainSigSvg: null, actingMainId: prev.actingMainId === prev.mainEmployeeId ? null : prev.actingMainId };
  });
  const toggleWorker = (id) => setFinishModal((prev) => {
    if (!prev || id === prev.mainEmployeeId) return prev;
    const has = (prev.workedBy || []).includes(id);
    return { ...prev, workedBy: has ? prev.workedBy.filter((x) => x !== id) : [...(prev.workedBy || []), id] };
  });
  return (
    <div className="rounded-xl border border-slate-200 bg-white px-3 py-3" data-finish-team>
      {!hasAnyWorkers && !actingId ? (
        <div data-team-picker className="rounded-lg px-2 py-2 text-[11px] font-semibold text-red-600 bg-red-50 border border-red-200">
          ⚠ No employees are assigned to {fromDepartment} yet. Ask an admin to assign workers in Settings → Department Workflow or add them in Settings → Employees.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2" data-team-picker>
          <div>
            <label htmlFor="mt-finish-main" className="block text-[10px] font-black text-slate-700 uppercase tracking-wider mb-1">Main / Responsible Employee <span className="text-red-500">*</span> <span className="font-semibold normal-case text-slate-500">(signs)</span></label>
            <select id="mt-finish-main" value={mainId || ""} onChange={(e) => chooseMain(e.target.value)} data-main-select disabled={disabled}
                    className="w-full bg-white border border-amber-300 rounded-md px-2 py-2 text-[12px] text-slate-900 outline-none focus:border-amber-400">
              <option value="">— Pick one —</option>
              {people.map((x) => <option key={x.id} value={x.id}>{x.name}{x.login ? "" : " (no login)"}</option>)}
              {actingId && !people.some((x) => x.id === actingId) && <option value={actingId}>{chipName(actingId)} (acting)</option>}
            </select>
          </div>
          <div>
            <div className="text-[10px] font-black text-slate-700 uppercase tracking-wider mb-1">Working employees <span className="font-semibold normal-case text-slate-500">(with the main employee)</span></div>
            <div className="flex flex-wrap gap-1" data-worker-chips>
              {people.filter((x) => x.id !== mainId).map((x) => {
                const on = others.includes(x.id);
                return (
                  <button key={x.id} type="button" onClick={() => toggleWorker(x.id)} aria-pressed={on} data-worker={x.id} disabled={disabled}
                          className="text-[11px] font-bold px-2 py-1 rounded-md border transition-all"
                          style={on ? { background: "#15803d", color: "#fff", borderColor: "#15803d" } : { background: "#fff", color: "#334155", borderColor: "rgba(17,24,39,0.18)" }}>
                    {on ? "✓ " : ""}{x.name}
                  </button>
                );
              })}
              {people.filter((x) => x.id !== mainId).length === 0 && <span className="text-[10.5px] text-slate-500">No other employee in {fromDepartment}.</span>}
            </div>
          </div>
        </div>
      )}

      {actingBlock}

      {/* Main Employee signature capture. Only the main employee signs this
          department's work (the device is handed to them to sign now). */}
      {mainId && (
        <div className="mt-3 pt-3 border-t border-slate-200" data-finish-sign>
          <div className="text-[10px] font-bold text-slate-600 uppercase tracking-wider mb-1">
            Main Employee signature <span className="text-red-500 ml-0.5">*</span>
          </div>
          <div className="text-[10px] text-slate-500 mb-2">
            <span className="font-bold text-slate-900">{chipName(mainId)}</span> must sign to confirm this department's work.
            {!(currentUser && mainId === currentUser.id) && " (Hand the device to them to sign now.)"}
          </div>
          {finishModal.mainSigSvg ? (
            <div className="rounded-lg px-3 py-2 flex items-center gap-2 bg-emerald-50 border border-emerald-200">
              <span className="text-[11px] font-bold text-emerald-700">✓ Signature captured</span>
              <button type="button" disabled={disabled} onClick={() => setFinishModal((prev) => prev ? { ...prev, mainSigSvg: null } : prev)}
                      className="ml-auto text-[10px] text-slate-400 hover:text-red-500 underline">
                Re-sign
              </button>
            </div>
          ) : (
            <SignaturePad light
              onSave={(svg) => setFinishModal((prev) => prev ? { ...prev, mainSigSvg: svg } : prev)}
            />
          )}
        </div>
      )}
    </div>
  );
}

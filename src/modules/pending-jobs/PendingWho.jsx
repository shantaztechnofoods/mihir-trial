// src/modules/pending-jobs/PendingWho.jsx — "Who must do it" on a Finish & Transfer pending row (owner 2026-12-31
// 17:23: "एड पेंडिंग में हम कुछ डालते हैं तब स्टोर का भी ऑप्शन अंदर रख दो"). Choices: this department (default, as
// before), the other production departments, Stores (part needed). Stores on a part row asks for the Item Master code
// (search by code or name) so the store's Issue now can close it; a typed item name alone still works.
// AssigneeOptions is the same option list Report Issue uses (one list for both popups). PendingJobRows draws it through
// its renderWho prop; MachinePage loads this file on demand (pendingWhoLazy.jsx) so no page chunk grows.
import React from "react";
import { STORES } from "./jobByLine.js";
import { assigneeChoices } from "./jobWork.js";

export function AssigneeOptions({ here }) {
  return assigneeChoices(here).map((d) => <option key={d.value} value={d.value}>{d.label}</option>);
}

export function PendingWho({ r, i, set, here, codes = [], inp, bd, disabled, part }) {   // set(patch) patches row i
  const listId = `pending-who-codes-${i}`;
  return (
    <>
      <label className="flex items-center gap-2 text-[12px] font-bold text-slate-600" data-pending-who>Who must do it
        <select value={r.assignedDepartment || ""} disabled={disabled} data-pending-who-select onChange={(e) => set({ assignedDepartment: e.target.value })}
                className={`${inp} flex-1`} style={{ ...bd, minHeight: 44, fontSize: 13 }}>
          <option value="">{here} (us)</option>
          <AssigneeOptions here={here} />
        </select>
      </label>
      {part && r.assignedDepartment === STORES && (
        <label className="block min-w-0"><span className="block text-[12px] font-bold text-slate-600 mb-0.5">Item code (Item Master)</span>
          {codes.length > 0 && <datalist id={listId}>{codes.map((it) => <option key={it.code} value={it.code}>{it.name}</option>)}</datalist>}
          <input value={r.itemCode} disabled={disabled} list={codes.length ? listId : undefined} data-pending-stores-code
                 onChange={(e) => { const code = e.target.value; const hit = codes.find((it) => String(it.code).toLowerCase() === code.trim().toLowerCase()); set({ itemCode: code, itemName: hit ? hit.name : r.itemName }); }}
                 placeholder="Search code or name" className={`${inp} font-mono`} style={{ ...bd, minHeight: 44 }} />
        </label>
      )}
    </>
  );
}

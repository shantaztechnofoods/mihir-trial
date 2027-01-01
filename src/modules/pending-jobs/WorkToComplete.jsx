// src/modules/pending-jobs/WorkToComplete.jsx — "Work to complete" for the logged-in person (owner 2026-12-31 17:23:
// "जिसका काम दिख रहा है वो, अगर वो अपनी आईडी खोलेगा ... उसका क्या काम और असाइन हुआ है, किसने ये पेंडिंग डाला है उसके
// डिपार्टमेंट को, वो अच्छे से देखना चाहिए"). Three views of the open pending jobs, owed items included:
//   For me — assigned to my department(s) · I raised — I put it · On my machines — on a machine my department holds now.
// Every row says what, for whom, and who raised it from where and when (jobByLine). View only: tapping a row opens
// that machine's existing Pending jobs sheet, where the existing buttons (behind their own permissions) live.
// Loaded on demand (workToCompleteLazy.jsx) so the Machine Tracker chunk stays inside its size budget.
import React, { useMemo, useState } from "react";
import { jobByLine, jobForText } from "./jobByLine.js";
import { workToComplete, onceLists } from "./jobWork.js";

const TABS = [["forMe", "For me"], ["iRaised", "I raised"], ["onMine", "On my machines"]];
const sameId = (a, b) => a != null && b != null && String(a) === String(b);

export function WorkToComplete({ items = [], user = null, machines = [], departments = [], users = [], isStore = false, onOpen = null, once = false }) {
  const all = useMemo(() => workToComplete({ items, user, machines, departments, isStore }), [items, user, machines, departments, isStore]);
  // 2027-01-01 (owner 11:05 IST): "वर्क टू कंप्लीट में भी वो ही हो रहा है विथ टाइम एंड सीरियल। सो 2 टाइम शो करने का मतलब नहीं".
  // once: the department board already shows every job on a machine in my department (its card's jobs button), so here
  // only what is NOT on those cards: jobs for me on machines elsewhere, and jobs I raised on other machines.
  const lists = useMemo(() => onceLists(all, once), [all, once]);
  const [tab, setTab] = useState("forMe");
  const total = lists.forMe.length + lists.iRaised.length + lists.onMine.length;
  if (!user || total === 0) return null;
  const rows = lists[tab] || [];
  return (
    <div className="wu-section" data-work-to-complete>
      <div className="wu-section-head">
        <h2 className="wu-section-title">Work to complete</h2>
      </div>
      <div className="seg2" role="group" aria-label="Work to complete">
        {TABS.filter(([k]) => !once || k !== "onMine").map(([k, label]) => (
          <button key={k} type="button" className="seg2-btn" data-work-tab={k} aria-pressed={tab === k} onClick={() => setTab(k)}>
            {label} · {lists[k].length}
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <div className="wu-meta" data-work-empty style={{ padding: "12px 4px", fontSize: 13 }}>Nothing open here.</div>
      ) : (
        <div className="flex flex-col gap-2" style={{ marginTop: 8 }}>
          {rows.slice(0, 30).map((p) => {
            const m = (machines || []).find((x) => x && sameId(x.id, p.machineId)) || null;
            const what = p.itemName || p.itemCode ? `${p.itemName || p.itemCode}${p.qty != null ? ` × ${p.qty}` : ""}` : p.description;
            const body = (
              <>
                <div className="wu-title wu-title-sm">{what}</div>
                {(p.itemName || p.itemCode) && p.description && p.description !== p.itemName && <div className="wu-meta">{p.description}</div>}
                <div className="wu-meta" data-job-by>{[jobForText(p), jobByLine(p, { users, machines })].filter(Boolean).join(" · ")}</div>
              </>
            );
            return onOpen && m ? (
              <button key={p.id} type="button" className="mt-card no-lift wu-card wu-job" data-work-row={p.id} onClick={() => onOpen(m.id)}
                      style={{ textAlign: "left", minHeight: 44, width: "100%" }}>{body}</button>
            ) : (
              <div key={p.id} className="mt-card no-lift wu-card wu-job" data-work-row={p.id}>{body}</div>
            );
          })}
        </div>
      )}
    </div>
  );
}

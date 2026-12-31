// src/modules/trial-certificate/TcJoinedDetails.jsx — 2026-12-31 (owner 16:56 IST: "एक जॉइंट हो गई मशीन का एक ही कार्ड
// होना चाहिए, उसको कौन सी इसमें डिटेल चेक करनी है"). A certificate filled for a joined set (2–3 machines) shows, on the
// Details step, ONE block per machine — model (BOM key + name), serial and its trial settings (where it is now and its
// Trial time target) — so the Trial person checks every machine, not only the first. Also the joined banner (same
// words as TcJoinedBanner). Own lazy chunk (the certificate chunk stays inside its size budget); imports nothing from
// the certificate chunk. Display only: no field, rule or save changes.
import React from "react";
import { formatDuration } from "../../utils/handoverLogic.js";

const where = (m) => {
  const d = (m && (m.currentDepartment || m.stage)) || "";
  if (d === "Trial") return m.pendingHandoverId ? "Trial · waiting to accept" : "In Trial";
  return d ? `In ${d}` : "";
};

/** Same banner as TcJoinedBanner (TcJoinedMachines.jsx), drawn from this chunk. */
export function JoinedBanner({ members }) {
  const list = (members || []).filter(Boolean);
  if (list.length < 2) return null;
  return (
    <div data-tc-joined-banner="" className="mx-5 md:mx-6 mt-3 rounded-xl px-3 py-2 text-[12px] font-bold"
         style={{ background: "rgba(79,70,229,0.08)", border: "1px solid rgba(79,70,229,0.35)", color: "#3730a3" }}>
      Joined trial — one certificate for {list.length} machines: {list.map((m) => `${m.bomKey} ${m.serialNo || `#${m.id}`}`).join(" + ")}.
      Saving sends all of them to Ready together.
    </div>
  );
}

/** One block per joined machine, on the Details step. Nothing for a single machine. */
export function JoinedDetails({ members, bomLabels = null, style }) {
  const list = (members || []).filter(Boolean);
  if (list.length < 2) return null;
  return (
    <section data-tc-joined-details={list.length} style={style}
             className="rounded-2xl bg-white p-4 md:p-5" aria-label="Machines in this certificate">
      <h3 className="text-[13px] font-black tracking-wide text-slate-800">Machines in this certificate · {list.length}</h3>
      <p className="mt-0.5 text-[12px] text-slate-600">Check each machine. The readings you fill are for all of them.</p>
      <ol className="mt-3 grid grid-cols-1 md:grid-cols-3 gap-3">
        {list.map((m, i) => {
          const name = (m.bomLabel || (bomLabels && bomLabels[m.bomKey]) || "").trim();
          const mins = Number(m.deptDurations && m.deptDurations.Trial && m.deptDurations.Trial.minutes) || 0;
          const target = mins > 0 ? formatDuration(mins) : "";
          return (
            <li key={m.id} data-tc-joined-machine={m.id} className="rounded-xl p-3"
                style={{ border: "1.5px solid rgba(79,70,229,0.3)", background: "rgba(79,70,229,0.04)" }}>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full text-[12px] font-black text-white shrink-0" style={{ background: "#4f46e5" }}>{i + 1}</span>
                <span className="text-[15px] font-black text-slate-900" style={{ overflowWrap: "anywhere" }}>{m.bomKey || "Machine"}</span>
              </div>
              <dl className="mt-2 grid grid-cols-[auto,1fr] gap-x-3 gap-y-1 text-[12px] leading-snug">
                <dt className="text-slate-500">BOM</dt><dd className="font-bold text-slate-800" style={{ overflowWrap: "anywhere" }}>{m.bomKey}{name ? ` · ${name}` : ""}</dd>
                <dt className="text-slate-500">Serial No</dt><dd className="font-bold text-slate-800 tabular-nums" style={{ overflowWrap: "anywhere" }}>{m.serialNo || `#${m.id}`}</dd>
                <dt className="text-slate-500">Now</dt><dd className="font-semibold text-slate-700">{where(m) || "—"}</dd>
                <dt className="text-slate-500">Trial time</dt><dd className="font-semibold text-slate-700">{target ? `Target ${target}` : "Standard"}</dd>
              </dl>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

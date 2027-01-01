// src/modules/trial-certificate/TcJoinedMachines.jsx — 2026-12-14 (owner 13:54 / 13:57 IST): joined
// trial (machine_log.trial_group_id, migration 104) — every serial of the group on the certificate
// sheet, the print, the reports (TcJoinedMachines) and the form (TcJoinedBanner).
import React from "react";
import { tcJoinedMachines, tcJoinedSerialsText } from "./trialGroupCert.js";

/** One line under the certificate head (screen, print and reports). Nothing for a single machine. */
export function TcJoinedMachines({ cert }) {
  const text = tcJoinedSerialsText(cert);
  if (!text) return null;
  return (
    <div data-tc-joined="" className="tc-note" style={{ minHeight: 0, fontWeight: 700 }}>
      Joined trial — this one certificate covers {tcJoinedMachines(cert).length} machines: {text}
    </div>
  );
}

/** The banner on the certificate form while it is filled for a joined group (members from the tracker). */
export function TcJoinedBanner({ members }) {
  const list = (members || []).filter(Boolean);
  if (list.length < 2) return null;
  return (
    <div data-tc-joined-banner="" className="tcj-banner mx-5 md:mx-6 mt-3 rounded-xl px-3 py-2 text-[12px] font-bold"
         title="Saving sends all of them to Ready together."
         style={{ background: "rgba(79,70,229,0.08)", border: "1px solid rgba(79,70,229,0.35)", color: "#3730a3" }}>
      <span className="tcj-long">🔗 Joined trial — </span>one certificate for {list.length} machines: <span className="whitespace-nowrap">{list.map((m) => `${m.bomKey} ${m.serialNo || `#${m.id}`}`).join(" + ")}</span><span className="tcj-long">.
      Saving sends all of them to Ready together.</span>{/* 2027-01-01 (owner 11:35): a phone shows one solid line (TC_EASY_CSS) */}
    </div>
  );
}

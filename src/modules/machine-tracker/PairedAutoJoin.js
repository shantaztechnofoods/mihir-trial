// src/modules/machine-tracker/PairedAutoJoin.jsx — 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST).
// Renders nothing. Whenever the machine list or the BOMs change, machines of a PAIRED BOM ("Always joins
// with BOM") that have a partner machine with the same serial are joined automatically — at BOM issue
// (the second machine appears) or later (the pairing was set after both were issued, or the second one
// enters Trial). Each pair is tried once until the pairings or joins change; the database (auto_join_paired_machine, migration
// 115) re-checks the rule and is idempotent, so two screens doing it at once is harmless.
// Mounted once by the app shell (App.jsx), so it works on every page, not only Machine Tracker.
import { useEffect, useRef } from "react";
import { pairedAutoJoinPlan } from "./machineJoinRules.js";

export function PairedAutoJoin({ machineLog, bomDefs, onAutoJoin, enabled = true }) {
  const tried = useRef(new Set());
  const plan = enabled && typeof onAutoJoin === "function" ? pairedAutoJoinPlan(machineLog, bomDefs) : [];
  const sig = plan.map((p) => `${p.a.id}:${p.b.id}`).join("|");
  // Pairings or joins changed (a BOM paired / unpaired, a machine joined / unjoined / deleted): try every pair again.
  const state = Object.entries(bomDefs || {}).filter(([, d]) => d && d.joinPairGroup).map(([k, d]) => `${k}=${d.joinPairGroup}`).sort().join(",")
    + "#" + (machineLog || []).filter((m) => m && m.trialGroupId).map((m) => `${m.id}:${m.trialGroupId}`).sort().join(",");
  const lastState = useRef(state);
  if (lastState.current !== state) { lastState.current = state; tried.current = new Set(); }
  useEffect(() => {
    if (!sig) return;
    for (const { a, b } of plan) {
      const k = `${a.id}:${b.id}`;
      if (tried.current.has(k)) continue;
      tried.current.add(k);
      Promise.resolve(onAutoJoin({ machineId: a.id, partnerId: b.id }))
        .then((r) => { if (r && r.success === false) console.warn("[paired-auto-join] not joined", k, r.error); })
        .catch((e) => console.warn("[paired-auto-join] failed", k, e));
    }
  }, [sig]);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

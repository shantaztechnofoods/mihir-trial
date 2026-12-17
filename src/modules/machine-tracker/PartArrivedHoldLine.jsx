// src/modules/machine-tracker/PartArrivedHoldLine.jsx — the green "Part has arrived" line under a
// machine's ON HOLD banner (owner 2026-12-17 16:26, MT premium item 2).
// Shown only when holdPartArrived() says so AND the caller passes onRelease (the caller passes it
// only for a user who can release this hold today — the same gate as the card's Release hold).
// The button opens the EXISTING Release ON HOLD sheet; nothing is released from here.
import React, { useMemo } from "react";
import { holdPartArrived } from "./holdPartArrived.js";
import "./mtPremiumLive.css";

// Flat Item Master list, one per items map (the page passes the same map object until stock changes).
const flatCache = new WeakMap();
const flatStock = (items) => {
  if (!items || typeof items !== "object") return [];
  let f = flatCache.get(items);
  if (!f) { f = Object.values(items).flatMap((l) => (Array.isArray(l) ? l : [])); flatCache.set(items, f); }
  return f;
};

// machine + the page's data → the line (or nothing). items = Item Master map, jobs = pending handover
// items, pendingLog = Pending Materials, machines = every machine. Read only.
export function PartArrivedHoldLine({ machine, items = null, jobs = null, pendingLog = null, machines = null, onRelease = null, big = false }) {
  const info = useMemo(() => (machine && machine.holdActive
    ? holdPartArrived({ machine, items: jobs || [], pendingLog: pendingLog || [], machines: machines || [], stockItems: flatStock(items) })
    : null), [machine, items, jobs, pendingLog, machines]);
  const mid = machine ? machine.id : null;
  if (!info || !info.show || typeof onRelease !== "function") return null;
  const parts = (info.parts || []).slice(0, 3).join(", ") + ((info.parts || []).length > 3 ? ` +${info.parts.length - 3} more` : "");
  return (
    <div className={`mtl-arrived${big ? " is-big" : ""}`} role="status" data-hold-part-arrived={mid ?? ""} data-arrived-why={info.reason}>
      <span className="mtl-arrived-dot" aria-hidden="true" />
      <div className="mtl-arrived-body">
        <div className="mtl-arrived-title">Part has arrived — you can release the hold</div>
        {parts && <div className="mtl-arrived-parts">{info.reason === "received" ? "Received" : "In store"}: {parts}</div>}
      </div>
      <button type="button" data-needs-net className="mtl-arrived-btn" data-hold-part-arrived-release={mid ?? ""}
              onClick={onRelease} title="Open Release ON HOLD (a written reason is still needed)">
        Release hold
      </button>
    </div>
  );
}

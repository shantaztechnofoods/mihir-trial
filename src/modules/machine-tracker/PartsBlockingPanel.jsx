// src/modules/machine-tracker/PartsBlockingPanel.jsx — "Parts machines are waiting for"
// (owner 2026-12-18 11:14, finder item 7). One row per part, most machines first:
//   "Bearing 6205 — 4 machines waiting · 1 in stock".
// Tapping a part calls onPick(group): the page lists exactly those machines.
// Collapsed by default on a phone, open on a laptop. Read only — nothing is issued or changed here.
import React, { useMemo, useState } from "react";
import { Package, ChevronDown } from "lucide-react";
import { partsBlocking, partsBlockingText } from "./partsBlocking.js";
import { owedPartLines } from "../pending-jobs/index.js";
import "./partsBlocking.css";

const SHOW = 5;
const isPhone = () => { try { return window.matchMedia("(max-width: 767px)").matches; } catch { return false; } };

export function PartsBlockingPanel({ jobs, pendingLog, machines, items, picked = null, onPick }) {
  const groups = useMemo(() => partsBlocking({ lines: owedPartLines({ items: jobs, pendingLog, machines }), items }), [jobs, pendingLog, machines, items]);
  const [open, setOpen] = useState(() => !isPhone());
  const [all, setAll] = useState(false);
  if (!groups.length) return null;
  const list = all ? groups : groups.slice(0, SHOW);
  const total = groups.reduce((n, g) => n + g.machineCount, 0);
  return (
    <section className="mtpb" data-parts-blocking aria-label="Parts machines are waiting for">
      <button type="button" className="mtpb-head" aria-expanded={open} data-parts-blocking-toggle onClick={() => setOpen((v) => !v)}>
        <Package size={18} aria-hidden="true" />
        <span className="mtpb-title">Parts machines are waiting for</span>
        <span className="mtpb-count" data-parts-blocking-count={groups.length}>{groups.length} part{groups.length === 1 ? "" : "s"} · {total} waiting</span>
        <ChevronDown size={18} aria-hidden="true" className={`mtpb-chev${open ? " is-open" : ""}`} />
      </button>
      {open && (
        <ul className="mtpb-list">
          {list.map((g) => {
            const on = !!picked && String(picked) === String(g.code);
            return (
              <li key={g.code}>
                <button type="button" className={`mtpb-row${on ? " is-on" : ""}`} aria-pressed={on}
                        data-parts-blocking-row={g.code} data-machines={g.machineCount} data-in-stock={g.inStock}
                        onClick={() => onPick && onPick(on ? null : g)}>
                  <span className="mtpb-name">{g.name}{g.name !== g.code && <span className="mtpb-code"> {g.code}</span>}</span>
                  <span className={`mtpb-meta${g.inStock > 0 ? " has-stock" : ""}`}>{partsBlockingText(g)}</span>
                </button>
              </li>
            );
          })}
          {groups.length > SHOW && (
            <li><button type="button" className="mtpb-more" data-parts-blocking-more onClick={() => setAll((v) => !v)}>
              {all ? "Show fewer" : `Show all ${groups.length} parts`}
            </button></li>
          )}
        </ul>
      )}
    </section>
  );
}

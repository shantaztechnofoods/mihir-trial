// src/modules/machine-tracker/PartsBlockingPanel.jsx — "Parts machines are waiting for"
// (owner 2026-12-18 11:14, finder item 7). One row per part, most machines first:
//   "Bearing 6205 — 4 machines waiting · 1 in stock".
// owedPartLines comes in from the page (pending-jobs/index.js, the module's one door) so this file loads in its own
// small chunk (PartsBlockingLazy.jsx). Tapping a part calls onPick(group): the page lists exactly those machines.
// Collapsed by default on a phone, open on a laptop. Read only — nothing is issued or changed here.
import React, { useEffect, useMemo, useState } from "react";
import { Package, ChevronDown } from "lucide-react";
import { partsBlocking, partsBlockingText } from "./partsBlocking.js";

// Inline styles (no CSS file): the Machine Tracker page CSS chunk is at its size budget.
const S = {
  box: { border: "1px solid var(--p-line, #e5e7eb)", borderRadius: 14, background: "var(--p-s1, #fff)", color: "var(--p-tx1, #0f172a)", overflow: "hidden" },
  head: { width: "100%", minHeight: 48, display: "flex", alignItems: "center", gap: 8, padding: "0 14px", fontSize: 14, fontWeight: 800, color: "var(--p-tx1, #0f172a)", background: "transparent", textAlign: "left" },
  count: { flexShrink: 0, fontSize: 12, fontWeight: 700, color: "var(--p-tx2, #475569)", fontVariantNumeric: "tabular-nums" },
  list: { listStyle: "none", margin: 0, padding: "0 8px 8px", display: "grid", gap: 4 },
  row: { width: "100%", minHeight: 44, display: "flex", alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", gap: "2px 12px", padding: "6px 10px", borderRadius: 10, textAlign: "left", background: "transparent", border: "1px solid transparent" },
  on: { background: "var(--p-priWash, rgba(37, 99, 235, 0.08))", borderColor: "var(--p-ring, rgba(37, 99, 235, 0.35))" },
  name: { fontSize: 14, fontWeight: 700, color: "var(--p-tx1, #0f172a)", minWidth: 0, overflowWrap: "anywhere" },
  code: { fontSize: 12, fontWeight: 600, color: "var(--p-tx2, #475569)", fontFamily: "ui-monospace, monospace" },
  meta: (stock) => ({ fontSize: 13, fontWeight: 600, color: stock ? "var(--p-okTx, #15803d)" : "var(--p-badTx, #b91c1c)", fontVariantNumeric: "tabular-nums" }),
};

const SHOW = 5;
const isPhone = () => { try { return window.matchMedia("(max-width: 767px)").matches; } catch { return false; } };

export function PartsBlockingPanel({ jobs, pendingLog, machines, items, owedPartLines, picked = null, onPick }) {
  const groups = useMemo(() => partsBlocking({ lines: owedPartLines ? owedPartLines({ items: jobs, pendingLog, machines }) : [], items }), [jobs, pendingLog, machines, items, owedPartLines]);
  // Collapsed on a phone, open on a laptop — follows the screen width until the user taps the header.
  const [phone, setPhone] = useState(isPhone);
  const [userOpen, setUserOpen] = useState(null);
  useEffect(() => {
    let mq; try { mq = window.matchMedia("(max-width: 767px)"); } catch { return undefined; }
    const on = () => setPhone(mq.matches);
    try { mq.addEventListener("change", on); } catch { return undefined; }
    return () => { try { mq.removeEventListener("change", on); } catch { /* ignore */ } };
  }, []);
  const open = userOpen == null ? !phone : userOpen;
  const setOpen = (fn) => setUserOpen(fn(open));
  const [all, setAll] = useState(false);
  if (!groups.length) return null;
  const list = all ? groups : groups.slice(0, SHOW);
  const total = groups.reduce((n, g) => n + g.machineCount, 0);
  return (
    <section className="mtpb" style={S.box} data-parts-blocking aria-label="Parts machines are waiting for">
      <button type="button" className="mtpb-head" style={S.head} aria-expanded={open} data-parts-blocking-toggle onClick={() => setOpen((v) => !v)}>
        <Package size={18} aria-hidden="true" />
        <span className="mtpb-title" style={{ flex: "1 1 auto", minWidth: 0 }}>Parts machines are waiting for</span>
        <span className="mtpb-count" style={S.count} data-parts-blocking-count={groups.length}>{groups.length} part{groups.length === 1 ? "" : "s"} · {total} waiting</span>
        <ChevronDown size={18} aria-hidden="true" className="mtpb-chev" style={{ flexShrink: 0, transform: open ? "rotate(180deg)" : "none" }} />
      </button>
      {open && (
        <ul className="mtpb-list" style={S.list}>
          {list.map((g) => {
            const on = !!picked && String(picked) === String(g.code);
            return (
              <li key={g.code}>
                <button type="button" className={`mtpb-row${on ? " is-on" : ""}`} style={on ? { ...S.row, ...S.on } : S.row} aria-pressed={on}
                        data-parts-blocking-row={g.code} data-machines={g.machineCount} data-in-stock={g.inStock}
                        onClick={() => onPick && onPick(on ? null : g)}>
                  <span className="mtpb-name" style={S.name}>{g.name}{g.name !== g.code && <span className="mtpb-code" style={S.code}> {g.code}</span>}</span>
                  <span className="mtpb-meta" style={S.meta(g.inStock > 0)}>{partsBlockingText(g)}</span>
                </button>
              </li>
            );
          })}
          {groups.length > SHOW && (
            <li><button type="button" className="mtpb-more" style={{ ...S.row, justifyContent: "center", fontSize: 13, fontWeight: 700, color: "var(--p-tx2, #475569)" }} data-parts-blocking-more onClick={() => setAll((v) => !v)}>
              {all ? "Show fewer" : `Show all ${groups.length} parts`}
            </button></li>
          )}
        </ul>
      )}
    </section>
  );
}

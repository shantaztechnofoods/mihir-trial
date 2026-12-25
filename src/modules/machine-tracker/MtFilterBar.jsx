// src/modules/machine-tracker/MtFilterBar.jsx — 2026-12-25 11:52 (owner: "मैकेनिकल पे क्लिक कर रहा हूँ तो नीचे का कार्ड बदल रहा है...
// थोड़ा कुछ जो भी हो रहा है वो अच्छे से हो"): the filter bar above the machine cards + the page polish styles (mtPolish1225.css).
// Its own on-demand chunk (mtFlowLazy.jsx), so the page chunk, MtFlow chunk and entry CSS stay inside their size budgets.
import React, { useEffect, useRef } from "react";
import { tapHaptic } from "../../utils/haptics.js";
import "./mtPolish1225.css";

const reduceMotion = () => { try { return !!window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
/* 2026-12-25 11:52 (owner: "when I tap Mechanical the cards below change — whatever happens must happen well"): the filter
   bar right above the machine cards. It says in words what the list shows and how many ("Showing Mechanical · 3 machines"),
   with ONE "Show all" button that does exactly what tapping the selected station again does. DISPLAY ONLY: the count is the
   length of the list the page already draws (tabList), nothing is counted here. The bar is drawn in every state (also
   "Showing all machines in production") at the same height, so the cards never jump when a station is tapped (CLS 0).
   When the filter changes, the card list cross-fades in (opacity only, 180 ms); prefers-reduced-motion = no fade. */
export const FILTER_STATION_LABELS = Object.freeze({ onRack: "On rack", completed: "Ready" });
export function filterBarView({ filter, dept, allDepts, labels = {} }) {
  const deptOn = filter === "active" && !!dept && dept !== allDepts;
  const filtered = deptOn || (filter !== "active" && filter !== "all");
  const label = deptOn ? dept : filtered ? (FILTER_STATION_LABELS[filter] || labels[filter] || filter) : filter === "all" ? "all machines" : "all machines in production";
  return { filtered, label };
}
function crossFadeList(root) {
  if (reduceMotion()) return;
  try {
    const flow = root && root.closest("[data-mtf-flow]");
    const card = flow && flow.querySelector(".mt-list-card");
    const list = card && (card.closest(".space-y-4") || card.parentElement);
    if (list && list.animate) list.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 180, easing: "cubic-bezier(.2, .8, .2, 1)" });
  } catch { /* ignore */ }
}
export function FilterBar({ filter, dept, allDepts, labels, n = 0, onClear }) {
  const { filtered, label } = filterBarView({ filter, dept, allDepts, labels });
  const ref = useRef(null);
  const key = `${filter}|${dept}`;
  const first = useRef(key);
  const refocus = useRef(false);
  useEffect(() => {
    if (first.current === key) return;
    first.current = key;
    crossFadeList(ref.current);
    if (refocus.current) { refocus.current = false; try { ref.current?.focus({ preventScroll: true }); } catch { /* ignore */ } }   // "Show all" goes away: keep the keyboard on the bar
  }, [key]);
  return (
    <div ref={ref} tabIndex={-1} className={`mtf-fbar${filtered ? " is-on" : ""}`} data-mtf-filter-bar={filtered ? "on" : "off"} data-mtf-filter-label={label} data-mtf-filter-n={n}>
      <p className="mtf-fbar-t" role="status" aria-live="polite">
        <span className="mtf-fbar-k">Showing</span> <b className="mtf-fbar-l">{label}</b>
        <span className="mtf-fbar-sep" aria-hidden="true">·</span>
        <span className="mtf-fbar-n"><b className="tabular-nums">{n}</b> machine{n === 1 ? "" : "s"}</span>
      </p>
      {filtered && (
        <button type="button" className="mtf-fbar-x" data-mtf-filter-clear onClick={() => { tapHaptic(); refocus.current = true; if (onClear) onClear(); }}
                aria-label={`Show all machines in production (now showing ${label})`}>
          Show all <span className="mtf-fbar-xi" aria-hidden="true">×</span>
        </button>
      )}
    </div>
  );
}

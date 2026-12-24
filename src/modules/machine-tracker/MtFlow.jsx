// src/modules/machine-tracker/MtFlow.jsx — Machine Tracker world-class P1 (owner 2026-12-24 16:30: build the whole
// Machine Tracker A to Z, smooth operation and everything). DISPLAY ONLY — no store, no write, no rule:
//   <FactoryLine>  one box per stage (On rack · Assembly · Mechanical · Electrical · Trial · Ready). A tap sets the
//                  SAME filter / department button the page already has and scrolls to the list; the box number is
//                  the length of that list (mtFlow.js factoryStages).
//   <NeedsAction>  one row per machine that needs a person now, with ONE button. The button runs the page's own
//                  opener (Release hold sheet, Accept sheet, Finish sheet, Pending jobs sheet, Dispatch) behind the
//                  SAME gate the card uses; when the gate says no, the button stays visible, greyed, with its reason.
//   <CardBand>     the one status band on a card: green moving · amber waiting · red late / ON HOLD.
// Motion: transform / opacity only, ≤ 200 ms, prefers-reduced-motion respected (src/mt-flow.css).
import React, { useEffect, useId, useRef, useState } from "react";
import Count from "../../shared/ui/Count.jsx";
import { tapHaptic } from "../../utils/haptics.js";
import { StageIcon } from "./mtPremium.jsx";
import { factoryStages, stageTone, needsActionRows, bandOf, ago } from "./mtFlow.js";

const reduceMotion = () => { try { return !!window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
/** Smooth scroll to the list header (instant under reduced motion), after the filter has been drawn. */
export function jumpToListHeader() {
  setTimeout(() => {
    try { document.querySelector("[data-view-header]")?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" }); } catch { /* ignore */ }
  }, 90);
}

/* ui-states: while the first data load may still be on its way (no machine at all yet), show a skeleton for up to
   8 s instead of a false "0 / Nothing needs action" (mt-25 speed.md #1). A factory that really is empty shows its
   true zeros after that. */
export function useFirstLoad(noData, waitMs = 8000) {
  const [waited, setWaited] = useState(!noData);
  useEffect(() => {
    if (!noData) { setWaited(true); return undefined; }
    const t = setTimeout(() => setWaited(true), waitMs);
    return () => clearTimeout(t);
  }, [noData, waitMs]);
  return noData && !waited;
}

/* A box glows once when its number goes UP after the first draw (a machine arrived). */
function useArrivalGlow(n) {
  const prev = useRef(n);
  const [glow, setGlow] = useState(0);
  useEffect(() => {
    if (n > prev.current) { setGlow((g) => g + 1); }
    prev.current = n;
  }, [n]);
  useEffect(() => {
    if (!glow) return undefined;
    const t = setTimeout(() => setGlow(0), 1400);
    return () => clearTimeout(t);
  }, [glow]);
  return glow > 0;
}

/* The slim "conveyor" line pauses while the tab is hidden (no work in a background tab). */
function useTabVisible() {
  const [vis, setVis] = useState(() => (typeof document === "undefined" ? true : document.visibilityState !== "hidden"));
  useEffect(() => {
    const on = () => setVis(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return vis;
}

function StageBox({ b, on, onTap, i = 0 }) {
  const glow = useArrivalGlow(b.n);
  const tone = stageTone(b);
  const empty = b.n === 0;
  return (
    <button type="button" className={`mtf-stage${on ? " is-on" : ""}${tone ? ` t-${tone}` : ""}${glow ? " is-arrive" : ""}`}
            data-mtf-stage={b.key} data-mtf-n={b.n} aria-pressed={on} aria-disabled={empty || undefined}
            aria-label={`${b.label}: ${b.n} machine${b.n === 1 ? "" : "s"}${b.late ? `, ${b.late} late` : ""}${b.hold ? `, ${b.hold} on hold` : ""}${b.coming ? `, ${b.coming} coming` : ""}${empty ? "" : on ? ". Tap to show all machines" : ". Tap to show them in the list"}`}
            style={{ "--mtf-i": i }} onClick={() => { if (!empty) { tapHaptic(); onTap(b); } }}>
      <span className="mtf-stage-l"><StageIcon stage={b.stage} size={16} />{b.label}</span>
      <span className="mtf-stage-n"><Count value={b.n} /></span>
      <span className="mtf-stage-sub">
        {b.late > 0 && <span className="mtf-dot is-late">{b.late} late</span>}
        {b.hold > 0 && <span className="mtf-dot is-hold">{b.hold} on hold</span>}
        {b.coming > 0 && <span className="mtf-dot is-coming">+{b.coming} coming</span>}
        {!b.late && !b.hold && !b.coming && b.note && <span className="mtf-stage-note">{b.note}</span>}
      </span>
    </button>
  );
}

export function FactoryLine({ active, completed, onRackMachines, lateNow, handovers, machineHandover, isAwaitingRelease, filter, mtTab, deptPick, allDepts, setFilter, setMtTab, setDeptPick, setSearchQ, searching, jump = null, noData = false }) {
  const loading = useFirstLoad(noData);
  const boxes = factoryStages({ active, completed, onRackMachines, lateNow, handovers, machineHandover, isAwaitingRelease });
  const visible = useTabVisible();
  const isOn = (b) => !searching && mtTab === "production" && (b.dept ? (filter === "active" && deptPick === b.dept) : filter === b.filter);
  const tap = (b) => {
    setSearchQ("");
    if (isOn(b)) { setDeptPick(allDepts); setFilter("active"); jumpToListHeader(); return; }   // tap again = every machine
    setMtTab("production");
    if (b.dept) { setFilter("active"); setDeptPick(b.dept); } else { setDeptPick(allDepts); setFilter(b.filter); }
    jumpToListHeader();
  };
  const moving = active.length > 0;
  return (
    <section className="mtf-line" data-mtf-line aria-label="Factory line">
      <div className="mtf-sec-head">
        <h2 className="mtf-h2">Factory line</h2>
        <span className="mtf-hint">Tap a stage — the list below shows exactly these machines</span>
        {jump && <span className="mtf-jump">{jump}</span>}
      </div>
      <div className={`mtf-line-row${moving && visible ? " is-moving" : ""}${loading ? " is-loading" : ""}`} aria-busy={loading || undefined}>
        <span className="mtf-conveyor" aria-hidden="true" />
        {boxes.map((b, i) => <StageBox key={b.key} b={b} i={i} on={isOn(b)} onTap={tap} />)}
      </div>
    </section>
  );
}

const BTN_TONE = { hold: "go", late: "go", block: "tool", accept: "go", ready: "go" };

/**
 * acts: { release(m), canRelease(m), accept(h), canAccept(h, m), finish(m), canFinish(m), jobs(m), dispatch(m) → opened?,
 *         canDispatch(m), openCard(m) } — every one is the page's own opener / gate (the same the machine card uses).
 */
export function NeedsAction({ rowsInput, acts, limit = 6, noData = false }) {
  const loading = useFirstLoad(noData);
  const rows = needsActionRows(rowsInput);
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, limit);
  const button = (r) => {
    const tone = BTN_TONE[r.kind] || "go";
    if (r.act === "dispatch") return <ActBtn tone={tone} label="Dispatch" disabled={!acts.canDispatch(r.m)} why="Only a login with Dispatch can send it out" onClick={() => { if (!acts.dispatch(r.m)) acts.openCard(r.m); }} data-mtf-act="dispatch" />;
    if (r.act === "release") return <ActBtn tone={tone} label="Release hold" disabled={!acts.canRelease(r.m)} why="Only the department head or an admin can release" onClick={() => acts.release(r.m)} data-mtf-act="release" />;
    if (r.act === "accept") {
      const okAcc = !!r.handover && acts.canAccept(r.handover, r.m);
      return <ActBtn tone={tone} label={`Accept into ${r.handover ? r.handover.toDepartment : ""}`} disabled={!okAcc}
                     why={r.m.holdActive ? "On hold — release it first" : `Only ${r.dept} or an admin can accept`} onClick={() => acts.accept(r.handover)} data-mtf-act="accept" />;
    }
    if (r.act === "finish") return <ActBtn tone={tone} label={r.next ? `Send to ${r.next}` : "Finish"} disabled={!acts.canFinish(r.m)} why={`Only ${r.dept} or an admin can send it on`} onClick={() => acts.finish(r.m)} data-mtf-act="finish" />;
    return <ActBtn tone="tool" label="Show jobs" onClick={() => acts.jobs(r.m)} data-mtf-act="jobs" />;
  };
  return (
    <section className="mtf-needs" data-mtf-needs aria-label="Needs action">
      <div className="mtf-sec-head">
        <h2 className="mtf-h2">Needs action <span className={`mtf-count${rows.length ? "" : " is-zero"}`}><Count value={rows.length} /></span></h2>
        <span className="mtf-hint">Oldest first · one button each</span>
      </div>
      {loading ? (
        <ul className="mtf-rows" aria-busy="true" aria-label="Loading machines">{[0, 1, 2].map((k) => <li key={k} className="mtf-row mtf-sk" aria-hidden="true"><span className="mtf-sk-bar" /></li>)}</ul>
      ) : rows.length === 0 ? (
        <p className="mtf-clear" data-mtf-clear>Nothing needs action — every machine is moving on time.</p>
      ) : (
        <ul className="mtf-rows">
          {shown.map((r) => (
            <li key={r.m.id} className={`mtf-row is-${r.kind}`} data-mtf-row={r.kind} data-mtf-mid={r.m.id}>
              <span className="mtf-row-dot" aria-hidden="true" />
              <span className="mtf-row-text">{r.text}</span>
              <button type="button" className="mtf-row-m" onClick={() => acts.openCard(r.m)} title="Show this machine's card">
                <b>{r.m.bomKey || r.m.label || `Machine ${r.m.id}`}</b>{r.m.serialNo ? ` · ${r.m.serialNo}` : ""}{r.since && ago(r.since) ? <span className="mtf-row-age"> · {ago(r.since)}</span> : null}
              </button>
              <span className="mtf-row-act">{button(r)}</span>
            </li>
          ))}
          {rows.length > limit && (
            <li className="mtf-row-more">
              <button type="button" className="mtf-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
                {all ? "Show fewer" : `Show all ${rows.length}`}
              </button>
            </li>
          )}
        </ul>
      )}
    </section>
  );
}

/** One button kind system: go (solid green, the main move) · tool (outline). A disabled one shows its reason. */
export function ActBtn({ tone = "go", label, disabled = false, why = "", onClick, ...rest }) {
  const whyId = useId();
  return (
    <span className="mtf-act">
      <button type="button" className={`mtf-btn is-${tone}`} disabled={disabled} onClick={disabled ? undefined : (e) => { tapHaptic(); if (onClick) onClick(e); }}
              aria-describedby={disabled && why ? whyId : undefined} {...rest}>{label}</button>
      {disabled && why && <span className="mtf-why" id={whyId}>{why}</span>}
    </span>
  );
}

/** The card's one status band (green moving · amber waiting · red late / ON HOLD). Display only. */
export function CardBand({ machine, handover, late, onRack }) {
  const b = bandOf({ machine, handover, late, onRack });
  return (
    <div className={`mtf-band t-${b.tone}`} data-mtf-band={b.tone}>
      <span className="mtf-band-ic" aria-hidden="true" />
      <b className="mtf-band-w">{b.word}</b>
      {b.text && <span className="mtf-band-t">{b.text}</span>}
    </div>
  );
}

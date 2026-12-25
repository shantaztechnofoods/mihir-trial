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

/* ui-states: until App's first data load has finished (dataReady, MT bugs B), show a skeleton instead of a false
   "0 / Nothing needs action" (mt-25 speed.md #1); a safety cap of 20 s shows the real numbers if the flag never flips. */
export function useFirstLoad(noData, waitMs = 20000) {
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

/* The moving dashed "conveyor" between stations pauses while the tab is hidden (no work in a background tab). */
function useTabVisible() {
  const [vis, setVis] = useState(() => (typeof document === "undefined" ? true : document.visibilityState !== "hidden"));
  useEffect(() => {
    const on = () => setVis(document.visibilityState !== "hidden");
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return vis;
}

/* 2026-12-25 10:37 (owner: "same as the video"): one caption + one dot colour per station, like the live-vision prototype. */
export function stationCaption(b) {
  if (b.hold > 0) return { text: `${b.hold} on hold`, dot: "stop" };
  if (b.late > 0) return { text: `${b.late} late`, dot: "stop" };
  if (b.coming > 0) return { text: `+${b.coming} coming`, dot: "wait" };
  if (!b.n) return { text: "empty", dot: "" };
  if (b.key === "onRack") return { text: "waiting", dot: "wait" };
  if (b.key === "completed") return { text: "to dispatch", dot: "" };
  return { text: "moving", dot: "" };
}

function StageBox({ b, on, onTap, i = 0 }) {
  const glow = useArrivalGlow(b.n);
  const tone = stageTone(b);
  const empty = b.n === 0;
  const cap = stationCaption(b);
  return (
    <button type="button" className={`mtf-stage${on ? " is-on" : ""}${tone ? ` t-${tone}` : ""}${glow ? " is-arrive" : ""}${b.key === "completed" ? " is-ready" : ""}`}
            data-mtf-stage={b.key} data-mtf-n={b.n} aria-pressed={on} aria-disabled={empty || undefined}
            aria-label={`${b.label}: ${b.n} machine${b.n === 1 ? "" : "s"}${b.late ? `, ${b.late} late` : ""}${b.hold ? `, ${b.hold} on hold` : ""}${b.coming ? `, ${b.coming} coming` : ""}${empty ? "" : on ? ". Tap to show all machines" : ". Tap to show them in the list"}`}
            style={{ "--mtf-i": i }} onClick={() => { if (!empty) { tapHaptic(); onTap(b); } }}>
      <span className="mtf-stage-c">
        <span className="mtf-stage-n"><Count value={b.n} /></span>
        {cap.dot && <span className={`mtf-stage-dot is-${cap.dot}`} aria-hidden="true" />}
      </span>
      <span className="mtf-stage-l">{b.label}</span>
      <span className="mtf-stage-sub">{cap.text}</span>
    </button>
  );
}

/** "7 in production · 1 late · 1 on hold · 2 ready" — the numbers in their colour (each machine counted once). */
export function LineSummary({ s }) {
  if (!s) return null;
  const part = (n, word, tone) => <span className={`mtf-sum-p t-${tone}`}><b className="tabular-nums"><Count value={n} /></b> {word}</span>;
  return (
    <p className="mtf-sum" data-mtf-summary>
      <span className="mtf-sum-live" aria-hidden="true" />
      {part(s.inProd, "in production", "ink")}<span className="mtf-sum-sep" aria-hidden="true">·</span>
      {part(s.late, "late", s.late ? "stop" : "ink")}<span className="mtf-sum-sep" aria-hidden="true">·</span>
      {part(s.hold, "on hold", s.hold ? "stop" : "ink")}<span className="mtf-sum-sep" aria-hidden="true">·</span>
      {part(s.ready, "ready", "go")}
    </p>
  );
}

export function FactoryLine({ active, completed, onRackMachines, lateNow, handovers, machineHandover, isAwaitingRelease, filter, mtTab, deptPick, allDepts, setFilter, setMtTab, setDeptPick, setSearchQ, searching, jump = null, noData = false, staff = false, summary = null }) {
  const loading = useFirstLoad(noData);
  const boxes = factoryStages({ active, completed, onRackMachines, lateNow, handovers, machineHandover, isAwaitingRelease });
  const visible = useTabVisible();
  const isOn = (b) => !staff && !searching && mtTab === "production" && (b.dept ? (filter === "active" && deptPick === b.dept) : filter === b.filter);
  const tap = (b) => {
    if (staff) {   // a department head's page has no admin list: the tap shows their own board
      setTimeout(() => { try { document.querySelector("[data-staff-dashboard]")?.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "start" }); } catch { /* ignore */ } }, 30);
      return;
    }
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
        {summary && !loading && <LineSummary s={summary} />}
        <span className="mtf-hint">{staff ? "Your departments" : "Tap a station to see only its machines"}</span>
        {jump && <span className="mtf-jump">{jump}</span>}
      </div>
      <div className={`mtf-line-row${moving && visible ? " is-moving" : ""}${loading ? " is-loading" : ""}`} aria-busy={loading || undefined}>
        <span className="mtf-belt" aria-hidden="true"><span className="mtf-belt-dash" /></span>
        {boxes.map((b, i) => <StageBox key={b.key} b={b} i={i} on={isOn(b)} onTap={tap} />)}
      </div>
    </section>
  );
}

/* One colour per action (prototype): Release hold red · Finish / Pass green · Accept amber · Dispatch teal · Show jobs quiet. */
const ACT_TONE = { release: "stop", finish: "go", accept: "wait", dispatch: "teal", jobs: "tool" };

/**
 * acts: { release(m), canRelease(m), accept(h), canAccept(h, m), finish(m), canFinish(m), jobs(m), dispatch(m) → opened?,
 *         canDispatch(m), openCard(m) } — every one is the page's own opener / gate (the same the machine card uses).
 */
export function NeedsAction({ rowsInput, acts, limit = 5, noData = false }) {
  const loading = useFirstLoad(noData);
  const rows = needsActionRows(rowsInput);
  const [all, setAll] = useState(false);
  const shown = all ? rows : rows.slice(0, limit);
  const button = (r) => {
    const tone = ACT_TONE[r.act] || "go";
    if (r.act === "dispatch") return <ActBtn tone={tone} label="Dispatch" disabled={!acts.canDispatch(r.m)} why="Only a login with Dispatch can send it out" onClick={() => { if (!acts.dispatch(r.m)) acts.openCard(r.m); }} data-mtf-act="dispatch" />;
    // holdRule.js mayReleaseHold: ANY logged-in user who sees the machine may release; greyed only when release is not possible here
    if (r.act === "release") return <ActBtn tone={tone} label="Release hold" disabled={!acts.canRelease(r.m)} why="Release is not available on this screen — open the machine card" onClick={() => acts.release(r.m)} data-mtf-act="release" />;
    if (r.act === "accept") {
      const okAcc = !!r.handover && acts.canAccept(r.handover, r.m);
      return <ActBtn tone={tone} label="Accept" disabled={!okAcc}
                     why={r.m.holdActive ? "On hold — release it first" : `Only ${r.dept} or an admin can accept`} onClick={() => acts.accept(r.handover)} data-mtf-act="accept" />;
    }
    if (r.act === "finish") return <ActBtn tone={tone} label={r.next ? `Finish → ${r.next}` : "Finish"} disabled={!acts.canFinish(r.m)} why={`Only ${r.dept} or an admin can send it on`} onClick={() => acts.finish(r.m)} data-mtf-act="finish" />;
    return <ActBtn tone={tone} label="Show jobs" onClick={() => acts.jobs(r.m)} data-mtf-act="jobs" />;
  };
  return (
    <section className="mtf-needs" data-mtf-needs aria-label="Needs action">
      <div className="mtf-sec-head">
        <h2 className="mtf-h2">Needs action <span className={`mtf-count${rows.length ? "" : " is-zero"}`}><Count value={rows.length} /></span></h2>
        <span className="mtf-hint">One tap each. Oldest first.</span>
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
              <button type="button" className="mtf-row-m" onClick={() => acts.openCard(r.m)} title="Show this machine's card">
                <b className="mtf-row-id">{r.m.bomKey || r.m.label || `Machine ${r.m.id}`}{r.m.serialNo ? ` · ${r.m.serialNo}` : ""}</b>
                <span className="mtf-row-text">{r.text}{r.since && ago(r.since) ? <span className="mtf-row-age"> · {ago(r.since)}</span> : null}</span>
              </button>
              <span className="mtf-row-act">{button(r)}</span>
            </li>
          ))}
          {rows.length > limit && (
            <li className="mtf-row-more">
              <button type="button" className="mtf-more" onClick={() => setAll((v) => !v)} aria-expanded={all}>
                {all ? "Show fewer" : `+${rows.length - limit} more`}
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

/** Progress ring: time in the department vs its target (display only; red past the target). */
export function TimeRing({ timer, tone }) {
  if (!timer || !timer.t || !timer.target) return null;
  const act = Math.max(0, timer.t.actualMinutes || 0);
  const pct = Math.min(1, act / timer.target);
  const over = act > timer.target;
  const fmt = (min) => { const h = Math.floor(min / 60), mm = Math.round(min % 60); return h ? `${h}h${mm ? String(mm).padStart(2, "0") : ""}` : `${mm}m`; };
  const C = 2 * Math.PI * 17;
  return (
    <span className={`mtf-ring t-${over ? "stop" : tone}`} role="img" aria-label={`${fmt(act)} of ${fmt(timer.target)} target`} data-mtf-ring>
      <svg viewBox="0 0 40 40" width="48" height="48" aria-hidden="true"><circle cx="20" cy="20" r="17" className="mtf-ring-bg" /><circle cx="20" cy="20" r="17" className="mtf-ring-fg" style={{ strokeDasharray: C, strokeDashoffset: C * (1 - pct) }} /></svg>
      <span className="mtf-ring-t"><b>{fmt(act)}</b><small>of {fmt(timer.target)}</small></span>
    </span>
  );
}

/** The card's one status band: left colour band + status pill (Late / Waiting / Working / ON HOLD) + time ring. Display only. */
export function CardBand({ machine, handover, late, onRack, dispatched = false, timer = null }) {
  const b = bandOf({ machine, handover, late, onRack, dispatched });
  const word = b.word === "Moving" ? "Working" : b.word;
  return (
    <div className={`mtf-band t-${b.tone}`} data-mtf-band={b.tone}>
      <b className="mtf-band-w"><span className="mtf-band-ic" aria-hidden="true" />{word}</b>
      {b.text && <span className="mtf-band-t">{b.text}</span>}
      <TimeRing timer={timer} tone={b.tone} />
    </div>
  );
}

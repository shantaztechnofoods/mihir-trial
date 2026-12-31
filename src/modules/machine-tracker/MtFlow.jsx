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
import "./mtLine2.css";   // 2026-12-25 14:48 (owner): the Factory line track (this on-demand chunk only)
import "./mtPolish1225.css";   // 2026-12-25 11:52 (owner): polish round 2 styles (also loaded by MtFilterBar.jsx) — heads see the Factory line / Needs action too
// 2026-12-25: this file is an on-demand chunk (mtFlowLazy.jsx). Like dispatchLazy.jsx, the helpers that live in the page
// chunk (Count, tapHaptic and the mtFlow.js rules factoryStages / stageTone / needsActionRows / ago) are handed in by
// setUi() instead of imported, so the page chunk keeps its own name and size budget. Same functions, nothing copied.
let Count = () => null; let tapHaptic = () => {}; let factoryStages = () => []; let stageTone = () => ""; let needsActionRows = () => []; let ago = () => ""; let NavSummary = () => null;
export function setUi(u) { ({ Count, tapHaptic, factoryStages, stageTone, needsActionRows, ago, NavSummary } = u); }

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

/* The flow along the Factory line track pauses while the tab is hidden (no work in a background tab). */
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
  if (b.coming > 0) return { text: b.comingIncl ? `${b.coming} to accept` : `+${b.coming} coming`, dot: "wait" };   // 2026-12-31 (rule 53): a receiver's incoming machines are INSIDE its count
  if (!b.n) return { text: "empty", dot: "" };
  if (b.key === "onRack") return { text: "waiting", dot: "wait" };
  if (b.key === "completed") return { text: "to dispatch", dot: "" };
  return { text: "moving", dot: "" };
}

/* 2026-12-25 14:48 (owner: "the factory line looks bad" + "it can be next level" + "don't change the logic"; 14:49 "make it
   easier to use"): one solid track of six equal stations. Each station = name · big count · ONE status row (red late,
   red-outline on hold — only the ones that are not zero; otherwise one quiet word) and an amber "+N coming" beside the count.
   Tap = show its machines, exactly as before (variant without per-station load bars picked: simpler to read). Styles: mtLine2.css. */
function StageBox({ b, on, onTap, i = 0, last = false, chip = false }) {
  const glow = useArrivalGlow(b.n);
  const tone = stageTone(b);
  const empty = b.n === 0;
  const cap = stationCaption({ ...b, coming: 0 });   // the quiet word; "+N coming" sits beside the count
  const chips = [];
  if (b.hold) chips.push(["hold", `${b.hold} on hold`]);
  if (b.late) chips.push(["late", `${b.late} late`]);
  return (
    <button type="button" className={`mtl-st${on ? " is-on" : ""}${tone ? ` t-${tone}` : ""}${glow ? " is-arrive" : ""}${b.key === "completed" ? " is-ready" : ""}`}
            data-mtf-stage={b.key} data-mtf-n={b.n} data-dept-chip={chip && b.dept ? b.dept : undefined} aria-pressed={on} aria-disabled={empty || undefined}
            aria-label={`${b.label}: ${b.n} machine${b.n === 1 ? "" : "s"}${b.late ? `, ${b.late} late` : ""}${b.hold ? `, ${b.hold} on hold` : ""}${b.coming ? (b.comingIncl ? `, ${b.coming} of them to accept` : `, ${b.coming} coming`) : ""}${empty ? "" : on ? ". Tap to show all machines" : ". Tap to show them in the list"}`}
            style={{ "--mtf-i": i }} onClick={() => { if (!empty) { tapHaptic(); onTap(b); } }}>
      <span className="mtl-st-l">{b.label}</span>
      <span className="mtl-st-nr">
        <span className="mtl-st-n"><Count value={b.n} /></span>
        {b.coming > 0 && <span className="mtl-chip is-coming" data-mtf-coming-incl={b.comingIncl ? "" : undefined}>{b.comingIncl ? `${b.coming} to accept` : `+${b.coming} coming`}</span>}{/* 2026-12-31 (owner 10:13, rule 53): "N to accept" is part of the count, never added to it */}
      </span>
      <span className="mtl-st-s">
        {chips.length ? chips.map(([k, t]) => <span key={k} className={`mtl-chip is-${k}`}>{t}</span>) : <span className="mtl-st-cap">{cap.text}</span>}
      </span>
      {!last && <span className="mtl-arrow" aria-hidden="true" />}
    </button>
  );
}

/* The flow along the track runs only while the line is on screen and the tab is visible (no work off screen). */
function useInView(ref) {
  const [inView, setInView] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return undefined;
    const io = new IntersectionObserver((es) => { for (const e of es) setInView(e.isIntersecting); });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return inView;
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

/* 2026-12-25 15:04 (owner "decision aap lo"): the six summary boxes as ONE tappable line in the band (MtNavSummary.jsx, its own
   small on-demand chunk, handed in by setUi as NavSummary — this chunk keeps its size budget). */
export function FactoryLine({ nav = null, active, completed, onRackMachines, lateNow, handovers, machineHandover, isAwaitingRelease, deptOf = undefined, filter, mtTab, deptPick, allDepts, setFilter, setMtTab, setDeptPick, setSearchQ, searching, jump = null, noData = false, staff = false, summary = null }) {
  const loading = useFirstLoad(noData);
  const boxes = factoryStages({ active, completed, onRackMachines, lateNow, handovers, machineHandover, isAwaitingRelease, deptOf });   // 2026-12-31 (rule 53): owner department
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
  const rowRef = useRef(null);
  const inView = useInView(rowRef);
  return (
    <section className="mtf-line" data-mtf-line aria-label="Factory line">
      <div className="mtf-sec-head">
        <h2 className="mtf-h2">Factory line</h2>
        <span className="mtf-hint">{staff ? "Your departments" : "Tap a station to see its machines"}</span>
        {jump && <span className="mtf-jump">{jump}</span>}
        {nav ? <NavSummary nav={nav} /> : summary && !loading && <LineSummary s={summary} />}
      </div>
      <div ref={rowRef} className={`mtl-track${moving && visible && inView ? " is-moving" : ""}${boxes.some((b) => b.coming > 0) ? " has-coming" : ""}${loading ? " is-loading" : ""}`} aria-busy={loading || undefined}>
        <span className="mtl-rail" aria-hidden="true"><span className="mtl-rail-flow" /></span>
        {boxes.map((b, i) => <StageBox key={b.key} b={b} i={i} last={i === boxes.length - 1} chip={!staff} on={isOn(b)} onTap={tap} />)}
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

// CardBand / TimeRing live in MtCardBand.jsx (2026-12-25): the page chunk keeps them; this file loads on demand (mtFlowLazy.jsx).

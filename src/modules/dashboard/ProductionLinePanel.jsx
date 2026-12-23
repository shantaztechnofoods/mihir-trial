// src/modules/dashboard/ProductionLinePanel.jsx — "Production line today" (2026-11-05).
// Read-only view of the machines + hand-overs already in app state; all rules
// live in productionLine.js (pure, unit-tested). Every coloured state also
// carries an icon + words, so colour never has to be remembered.
import React, { Suspense, lazy, memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { claimFirstShow } from "../../shared/motion/firstShow.js";
import { Check, Timer, AlertTriangle, PauseCircle, Inbox, ChevronRight } from "lucide-react";
import { buildProductionLine, stageStatusLines, lineSummary, visibleOnLine, tagStatus } from "./productionLine.js";
import { useSwap } from "../../shared/ui/useSwap.js";
import { slotLabel } from "../../utils/rackSlots.js";
import { LinePoster } from "./LinePoster.jsx";
import { stageMapOf, diffMoves, countDeltas, deltaText, flipDelta, slideAllowed, measureCards, SLIDE_MS, SLIDE_EASE, DELTA_MS } from "./lineSlide.js";

// 3D view (2026-11-06): three.js + the scene load ONLY when "3D view" is tapped
// (own chunk via dynamic import). The panel always opens on "Line"; the choice
// is never remembered.
const load3dView = () => import("./Line3DView.jsx");
const Line3DView = lazy(load3dView);
// Faster first 3D frame (2026-11-27): once the Dashboard has settled, the 3D
// chunks are fetched on browser idle (never in the first download, never on
// Data Saver / 2G), so a tap only has to build the scene.
function preload3dWhenIdle() {
  if (typeof window === "undefined") return () => {};
  const c = navigator.connection; if (c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || ""))) return () => {};
  let idle = 0;
  const go = () => { load3dView().then(() => import("./line3d.js")).catch(() => { /* a tap will retry */ }); };
  const t = setTimeout(() => { idle = window.requestIdleCallback ? window.requestIdleCallback(go, { timeout: 4000 }) : setTimeout(go, 200); }, 2000);
  return () => { clearTimeout(t); if (idle) (window.cancelIdleCallback || clearTimeout)(idle); };
}
// Phones get 3D too (2026-11-27): a swipeable line, light renderer budget (Line3DView / line3d.js).

class Line3DBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(err) { console.warn("[dashboard-3d] failed to load", err); this.props.onFail?.("3D view could not load. Showing Line."); }
  render() { return this.state.failed ? null : this.props.children; }
}

const ICONS = { ok: Check, near: Timer, late: AlertTriangle, hold: PauseCircle, incoming: Inbox };

// dashboard-v4 (owner 2026-12-09 18:12 "organise"): a TIME never breaks in the middle — "Near limit ·" |
// "5h 47m left", "Late by" | "2 days 4 h". Only a tail made purely of time words is kept on one
// line; free text (an On hold reason, a rack slot) wraps normally and is never clipped (watcher
// 2026-12-10). Display only: the pieces join back to exactly the same characters.
const TIME_WORD = /^(?:\d+(?:h|m)?|h|m|min|day|days|left|ago|of)$/;
export const isTimeText = (t) => { const w = String(t || "").trim().split(/\s+/); return w.length > 0 && w.length <= 6 && /^\d/.test(w[0]) && w.every((x) => TIME_WORD.test(x)); };
export function wrapParts(text) {
  const t = String(text == null ? "" : text);
  const m = /^(.+? [·–])( )(.+)$/.exec(t) || /^((?:Late|Over|Due) by)( )(.+)$/.exec(t);
  if (m && isTimeText(m[3])) return [m[1], m[2], m[3]];
  return [t];
}
function NiceWrap({ text }) {
  const parts = wrapParts(text);
  if (parts.length === 1) return parts[0];
  return <>{parts[0]}{parts[1]}<span className="dash-nw">{parts[2]}</span></>;
}

function StatusLine({ line }) {
  const Icon = line.icon ? ICONS[line.icon] : null;
  // motion3: On time → Late (tone change) cross-fades; the live minutes in the
  // text tick without animating.
  const swap = useSwap(line.tone);
  return (
    <div key={line.tone} className={`dash-line-flag ${swap}`} data-tone={line.tone} data-icon={line.icon || undefined}>
      {Icon && <Icon size={13} strokeWidth={2.25} aria-hidden="true" />}
      <span><NiceWrap text={line.text} /></span>
    </div>
  );
}

// Folded summary words (owner 2026-12-09 12:09): same text as lineSummary(); each part only
// gets its colour — "late" / "near limit" amber, "on hold" red. Display only.
function SummaryWords({ text }) {
  const parts = String(text).split(" · ");
  return parts.map((p, i) => {
    const kind = / late$/.test(p) ? "late" : / on hold$/.test(p) ? "hold" : / near limit$/.test(p) ? "near" : undefined;
    return <React.Fragment key={i}>{i > 0 && " · "}<span data-sum={kind}>{p}</span></React.Fragment>;
  });
}

// Machine photo tile (spatial glass, 2026-11-27): the BOM photo already saved on
// the machine's BOM (bomDefs[bomKey].photoUrl), or a quiet placeholder. Picture
// only — decorative, the stage's words carry the meaning (aria-hidden).
const photoOf = (bomDefs, bomKey) => { const u = bomDefs && bomKey && bomDefs[bomKey] && bomDefs[bomKey].photoUrl; return typeof u === "string" && u.trim() ? u.trim() : ""; };
// No photo yet: a drawn rack (shelf with crates) for the Rack stage, a drawn
// machine for every other stage — never an empty tile.
const RackArt = () => (
  <svg className="dash-line-art" viewBox="0 0 120 80" fill="none" aria-hidden="true">
    <rect x="14" y="8" width="4" height="66" rx="2" fill="currentColor" opacity=".55" />
    <rect x="102" y="8" width="4" height="66" rx="2" fill="currentColor" opacity=".55" />
    <rect x="14" y="30" width="92" height="3" rx="1.5" fill="currentColor" opacity=".45" />
    <rect x="14" y="56" width="92" height="3" rx="1.5" fill="currentColor" opacity=".45" />
    <rect x="24" y="14" width="22" height="16" rx="3" fill="currentColor" opacity=".28" />
    <rect x="50" y="18" width="18" height="12" rx="3" fill="currentColor" opacity=".2" />
    <rect x="24" y="40" width="18" height="16" rx="3" fill="currentColor" opacity=".2" />
    <rect x="46" y="38" width="26" height="18" rx="3" fill="currentColor" opacity=".3" />
    <rect x="76" y="42" width="20" height="14" rx="3" fill="currentColor" opacity=".22" />
    <ellipse cx="60" cy="76" rx="44" ry="3" fill="currentColor" opacity=".12" />
  </svg>
);
const MachineArt = () => (
  <svg className="dash-line-art" viewBox="0 0 120 80" fill="none" aria-hidden="true">
    <rect x="26" y="20" width="68" height="44" rx="5" fill="currentColor" opacity=".26" />
    <rect x="34" y="12" width="40" height="10" rx="3" fill="currentColor" opacity=".2" />
    <rect x="34" y="30" width="30" height="16" rx="2" fill="currentColor" opacity=".22" />
    <circle cx="80" cy="34" r="5" fill="currentColor" opacity=".35" />
    <rect x="70" y="46" width="16" height="4" rx="2" fill="currentColor" opacity=".3" />
    <rect x="30" y="64" width="6" height="8" rx="1" fill="currentColor" opacity=".35" />
    <rect x="84" y="64" width="6" height="8" rx="1" fill="currentColor" opacity=".35" />
    <ellipse cx="60" cy="75" rx="40" ry="3" fill="currentColor" opacity=".12" />
  </svg>
);
function MachinePhoto({ url, className, rack = false }) {
  return (
    <span className={className} aria-hidden="true" data-photo={url ? "bom" : "none"}>
      {url ? <img src={url} alt="" loading="lazy" decoding="async" draggable="false" /> : rack ? <RackArt /> : <MachineArt />}
    </span>
  );
}

// Line columns (2026-12-09, owner "OK KARO DEKHTE HE"): small machine cards under
// each department. Display only — every state, word and time comes from the
// line already built above (onLine / readyList, the same entries the 3D view
// uses, via its visibleOnLine + tagStatus helpers). A tap opens Machine Tracker
// on the same filter the 3D view's "Open in Machine Tracker" uses.
const CARD_CAP = 4;
const CARD_ICONS = { late: AlertTriangle, hold: PauseCircle, accept: Inbox, ready: Check, near: Timer };
// Rack cards (owner 12:12 IST): line.rackList, the rack slot in the shared words ("Rack A-3"),
// a tap opens Machine Tracker on the Rack stage's own filter (onRack).
const MachineCard = memo(function MachineCard({ it, ready = false, rack = false, stageLabel, onOpen }) {
  const state = rack ? (it.hold ? "hold" : "rack") : ready ? "ready" : it.kind === "incoming" ? "accept" : it.kind;
  const st = ready || rack ? null : tagStatus(it);
  const chip = rack ? (it.hold ? `On hold${it.holdReason ? ` – ${it.holdReason}` : ""}` : "")
    : state === "late" || state === "hold" ? it.text : state === "accept" ? "To accept" : state === "ready" ? "Ready" : "";
  const words = rack ? (it.rackSlot ? `Rack ${slotLabel(it.rackSlot)}` : "On the rack") : state === "ok" || state === "near" ? st.words : "";
  const Icon = CARD_ICONS[state];
  const id = it.serial || it.name;
  const say = `${id}${it.serial ? `, ${it.name}` : ""}, ${stageLabel}: ${chip || words}. Open Machine Tracker`;
  return (
    <li data-m-id={it.id}>
      <button type="button" className="dash-line-m" data-m-state={state} aria-label={say}
              onClick={() => onOpen(rack ? "onRack" : state === "hold" ? "hold" : ready ? "completed" : "active")}>
        <span className="dash-line-m-id">{id}</span>
        {it.serial && <span className="dash-line-m-k">{it.name}</span>}
        {st && st.share != null && <span className="dash-line-m-bar" aria-hidden="true"><i style={{ transform: `scaleX(${st.share})` }} /></span>}
        {words && <span className="dash-line-m-k dash-line-m-w"><NiceWrap text={words} /></span>}
        {chip && <span className="dash-line-m-chip">{Icon && <Icon size={12} strokeWidth={2.5} aria-hidden="true" />}<span><NiceWrap text={chip} /></span></span>}
      </button>
    </li>
  );
});


// The number rolls in (200 ms, --dur-ui) whenever it changes; key= remounts the span.
function RollNumber({ value }) {
  return <span className="dash-line-num" key={value} data-count={value}>{value}</span>;
}

// dashboard-v4 (perf): the department timers only show minutes, so the panel's clock ticks on
// the minute boundary (not 60 s after mount, drifting), and not at all while the tab is hidden;
// coming back re-reads it at once. Same value as before: Date.now() at the tick.
export function useMinuteNow() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let t = 0;
    const tick = () => { setNow(Date.now()); arm(); };
    const arm = () => { clearTimeout(t); if (typeof document !== "undefined" && document.hidden) return; t = setTimeout(tick, 60000 - (Date.now() % 60000) + 50); };
    const vis = () => { if (!document.hidden) tick(); else clearTimeout(t); };
    arm();
    document.addEventListener("visibilitychange", vis);
    return () => { clearTimeout(t); document.removeEventListener("visibilitychange", vis); };
  }, []);
  return now;
}

// dashboard-v4 (perf, INP): a value that follows `value` only AFTER the browser has painted the
// frame of the change (next frame → task), as a non-blocking transition. The tap's own frame then
// carries only the small change (the switch), never the heavy content swap under it.
function useAfterPaint(value) {
  const [shown, setShown] = useState(value);
  useEffect(() => {
    if (shown === value) return undefined;
    let t = 0;
    const raf = requestAnimationFrame(() => { t = setTimeout(() => startTransition(() => setShown(value)), 0); });
    return () => { cancelAnimationFrame(raf); clearTimeout(t); };
  }, [value, shown]);
  return shown;
}

// Stage accent (display only): the worst state already in its words — On hold red, Late / Near amber.
// Shared by the column heads and the Dashboard v2 rail nodes, so both always show the same colour.
export function stageAccent(st, lines = stageStatusLines(st)) {
  return lines.some((l) => l.icon === "hold") ? "hold" : lines.some((l) => l.icon === "late") ? "late" : lines.some((l) => l.icon === "near") ? "near" : st.count > 0 && st.key !== "Rack" ? "ok" : "idle";
}

// Dashboard v2 (owner 2026-12-17): the line itself — one track Rack → Ready with a node per department
// in the department's colour (words stay in the columns under it). Display only, aria-hidden. On the
// first show the track fills left → right once (transform only); after that a soft light runs along it,
// paused while the browser tab is hidden (data-paused) and never under reduced motion / html.wu-lite.
function useTabHidden() {
  const [hidden, setHidden] = useState(() => typeof document !== "undefined" && !!document.hidden);
  useEffect(() => {
    const on = () => setHidden(!!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return hidden;
}
const LineRail = memo(function LineRail({ stages, rise }) {
  const paused = useTabHidden();
  return (
    <div className={`dash-line-rail${rise ? " is-rise" : ""}`} aria-hidden="true" data-line-rail data-paused={paused ? "" : undefined}>
      <span className="dash-line-rail-track"><i className="dash-line-rail-fill" /><i className="dash-line-rail-glow" /></span>
      {stages.map((st) => <span key={st.key} className="dash-line-rail-node" data-node={st.key} data-accent={stageAccent(st)} />)}
    </div>
  );
});

// dashboard-v4 (perf): the six department columns are their own memoised component, so a
// tap on Line / 3D, Hide / Show or a parent re-render with the same data never re-renders
// the ~100 column / card components; only a real change of the line (or the minute) does.
const LineColumns = memo(function LineColumns({ line, cards, bomDefs, open, rise }) {
  // Card slide (2026-12-16, lineSlide.js): when the line changes, the old card boxes are read
  // from the DOM still on screen (before React commits), then each moved card slides from its
  // old box to its new one (transform only) and the two counts show "+1" / "−1" for 1.2 s.
  const stripRef = useRef(null);
  const slide = useRef({ line: null, stages: null, boxes: null });
  if (slide.current.line !== line) {
    slide.current.boxes = slide.current.stages && stripRef.current && slideAllowed() ? measureCards(stripRef.current) : null;
  }
  const [deltas, setDeltas] = useState(null);
  React.useLayoutEffect(() => {
    const s = slide.current;
    const next = stageMapOf(line);
    const moves = diffMoves(s.stages, next);
    const old = s.boxes;
    s.line = line; s.stages = next; s.boxes = null;
    if (!moves.length || !old || !stripRef.current || !slideAllowed()) return;
    const now = measureCards(stripRef.current);
    for (const m of moves) {
      const d = flipDelta(old.get(m.id), now.get(m.id));
      const el = d && stripRef.current.querySelector(`[data-m-id="${CSS.escape(m.id)}"]`);
      if (el && el.animate) el.animate([{ transform: `translate(${d.dx}px, ${d.dy}px)` }, { transform: "none" }], { duration: SLIDE_MS, easing: SLIDE_EASE });
    }
    setDeltas(countDeltas(moves));
  }, [line]);
  useEffect(() => {
    if (!deltas) return undefined;
    const t = setTimeout(() => setDeltas(null), DELTA_MS);
    return () => clearTimeout(t);
  }, [deltas]);
  // One photo per stage: the first machine in it whose BOM has a photo.
  const stagePhoto = (key) => {
    const list = key === "Ready" ? (line.readyList || []) : (line.onLine || []).filter((o) => o.stage === key);
    for (const o of list) { const u = photoOf(bomDefs, o.bomKey); if (u) return u; }
    return "";
  };
  return (
    <div ref={stripRef} className={`dash-line-strip dash-line-cols${rise ? " wu-line-in" : ""}`} data-line-cols>
      {line.stages.map((st) => {
        const lines = stageStatusLines(st);
        const label = `${st.label}${st.head ? `, head ${st.head}` : ""}: ${st.count}${st.key === "Ready" ? " ready, not dispatched" : ""}. ${lines.map((l) => l.text).join(". ")}. Open Machine Tracker`;
        const list = cards.by[st.key] || [];
        // Stage accent (display only): the worst state already in its words — On hold red, Late / Near amber.
        const accent = stageAccent(st, lines);
        return (
          <div key={st.key} className="dash-line-col" data-col={st.key} data-accent={accent} data-empty={list.length === 0 ? "" : undefined}>
          {deltas && deltas[st.key] ? <span key={`d${deltas[st.key]}`} className="dash-line-delta" data-sign={deltas[st.key] > 0 ? "up" : "down"} aria-hidden="true">{deltaText(deltas[st.key])}</span> : null}
          <button type="button" className="dash-line-stage" data-stage={st.key} data-tone={st.tone} data-zero={st.count === 0 ? "" : undefined}
                  onClick={() => open(st.filter)} aria-label={label}>
            <MachinePhoto url={stagePhoto(st.key)} rack={st.key === "Rack"} className="dash-line-photo" />
            <span className="dash-line-top">
              <span className="dash-line-label">{st.label}{st.head && <span className="dash-line-head-name" data-dept-head={st.head}><span className="dash-line-head-sep"> · </span>{st.head}</span>}</span>
              <RollNumber value={st.count} />
            </span>
            {/* v4: the Ready total sits with the status words (one block under the head, so all six heads line up). */}
            <span className="dash-line-flags">{lines.map((l, i) => <StatusLine key={i} line={l} />)}{st.key === "Ready" && st.dispatched > 0 && <span className="dash-line-sub" data-ready-dispatched={st.dispatched}>{st.dispatched} dispatched (not counted)</span>}</span>
          </button>
          {list.length > 0 && (
            <ul className="dash-line-cards" aria-label={`${st.label} machines`}>
              {list.map((it) => <MachineCard key={it.id} it={it} ready={st.key === "Ready"} rack={st.key === "Rack"} stageLabel={st.label} onOpen={open} />)}
            </ul>
          )}
          {cards.more[st.key] > 0 && <span className="dash-line-m-more">+{cards.more[st.key]} more</span>}
          </div>
        );
      })}
    </div>
  );
});

export function ProductionLinePanel({ machines = [], handovers = [], settings = null, bomDefs = null, onOpenMachines, line: shared = null }) {
  // Department timers move on their own: re-read the clock once a minute.
  const now = useMinuteNow();
  // Dashboard v2 (2026-12-17): the Dashboard builds the line once (dashCounts.js, its one count selector,
  // same buildProductionLine and minute clock) and hands it in, so the panel and every other count on
  // the page read the same object. Without it (any other caller) the panel builds its own, as before.
  const own = useMemo(() => (shared ? null : buildProductionLine({ machines, handovers, settings, now })), [shared, machines, handovers, settings, now]);
  const line = shared || own;
  // Same navigation as before; one stable function so the memoised columns / cards never
  // re-render just because the parent made a new callback.
  const openRef = useRef(onOpenMachines); openRef.current = onOpenMachines;
  const open = useCallback((filter) => openRef.current?.(filter), []);
  const lg = line.legend;
  const cards = useMemo(() => {
    const { shown, more } = visibleOnLine(line.onLine || [], CARD_CAP);
    const by = {};
    for (const it of shown) (by[it.stage] = by[it.stage] || []).push(it);
    const rack = line.rackList || [];
    by.Rack = rack.slice().sort((a, b) => (b.hold ? 1 : 0) - (a.hold ? 1 : 0)).slice(0, CARD_CAP);   // on hold first, like the other columns
    if (rack.length > CARD_CAP) more.Rack = rack.length - CARD_CAP;
    const ready = line.readyList || [];
    by.Ready = ready.slice(0, CARD_CAP);
    if (ready.length > CARD_CAP) more.Ready = ready.length - CARD_CAP;
    return { by, more };
  }, [line]);
  // Fold / unfold, same as Machine Tracker's "Issue a BOM" section: open by
  // default on a wide screen, folded on a phone; an explicit choice is
  // remembered per browser.
  const [isOpen, setIsOpen] = useState(() => {
    try { const v = localStorage.getItem("erp_dash_line_open"); if (v !== null) return v === "1"; } catch {}
    return typeof window === "undefined" || window.innerWidth >= 768;
  });
  // Line is the default for everyone on every page open; 3D only after a tap.
  const [view, setView] = useState("line");
  const [note3d, setNote3d] = useState("");
  useEffect(() => (isOpen ? preload3dWhenIdle() : undefined), [isOpen]);
  // dashboard-v4 (perf, INP): the tap answers at once — the Line / 3D switch and its words
  // change in the tap's own frame; the heavier swap of the content below follows in a
  // background render right after that frame is painted (useAfterPaint).
  const want3d = view === "3d" && isOpen;
  const after = useAfterPaint(want3d);
  const show3d = isOpen && after;   // folding still closes everything at once
  const fail3d = (msg) => { setView("line"); setNote3d(msg); };   // calls only stable setters, so any copy of it is the same
  // Keep the 3D view mounted once opened (owner 2026-12-09 12:09, perf/dashboard-3d-keep-mounted):
  // Line only HIDES it (hidden attribute, render loop stopped by line3d.js's visibility observer),
  // so 3D ↔ Line is instant. It is still disposed when the panel folds, the page changes, or 3D failed.
  const [kept3d, setKept3d] = useState(false);
  useEffect(() => { if (show3d) setKept3d(true); }, [show3d]);
  useEffect(() => { if (note3d || !isOpen) setKept3d(false); }, [note3d, isOpen]);
  // motion3: the stage cards rise in once, the first time the Line strip shows
  // in this page load (not on re-render, refresh, 3D ↔ Line or coming back).
  const lineIn = useRef(null);
  if (isOpen && !show3d && lineIn.current === null) lineIn.current = claimFirstShow("dash-line");
  useEffect(() => { if (!lineIn.current) return undefined; const t = setTimeout(() => { lineIn.current = false; }, 600); return () => clearTimeout(t); }, [isOpen, show3d]);
  const toggle = () => setIsOpen((v) => { try { localStorage.setItem("erp_dash_line_open", v ? "0" : "1"); } catch {} return !v; });
  const summary = useMemo(() => lineSummary(line), [line]);
  // dashboard-v4 (perf): the same 3D element object while the line is unchanged, so a tap on
  // the switch never re-renders the scene (each scene render asked three.js for a new frame).
  const defs3d = useMemo(() => bomDefs || {}, [bomDefs]);
  const scene3d = useMemo(() => (
    <Line3DBoundary onFail={fail3d}>
      <Suspense fallback={<LinePoster line={line} />}>
        <Line3DView line={line} bomDefs={defs3d} onFail={fail3d} onOpenMachine={open} />
      </Suspense>
    </Line3DBoundary>
  ), [line, defs3d, open]); // eslint-disable-line react-hooks/exhaustive-deps -- fail3d only calls stable setters

  return (
    <section className="section-card dash-line" data-production-line data-v4 aria-labelledby="dash-line-title">
      <h2 className="dash-line-h">
        <button type="button" className="dash-line-head dash-line-toggle" onClick={toggle} aria-expanded={isOpen}
                aria-controls="dash-line-body" data-line-toggle>
          <span className="dash-line-head-l">
            <span id="dash-line-title" className="dash-line-title">Production line today</span>
            {!isOpen && <span className="dash-line-summary" data-line-summary><SummaryWords text={summary} /></span>}
          </span>
          <span className="dash-line-ready" data-ready-today={line.readyToday}>
            <Check size={14} strokeWidth={2.25} aria-hidden="true" />
            Ready today: <b>{line.readyToday}</b>
          </span>
          <span className="dash-line-fold" aria-hidden="true">{isOpen ? "Hide" : "Show"} <span className="dash-line-arrow" data-open={isOpen ? "" : undefined}>▼</span></span>
        </button>
      </h2>

      {isOpen && <div id="dash-line-body" className="dash-line-body" data-line-body>
      <div className="dash-line-meta dash-line-meta-row">
        <span className="dash-line-target">{lg.same ? `Target: ${lg.target} in each department` : "Target per department (Settings)"} · {want3d ? "tap a machine" : "tap a stage"}</span>
        {/* 2026-12-09 (owner 11:46 IST): the "Needs attention" list is gone (the colours on the
            line already say it); its "See all in Machine Tracker" link lives here now. */}
        <button type="button" className="dash-line-link" onClick={() => open("active")} aria-label="See all in Machine Tracker" data-line-see-all>See all<span className="dash-line-link-long"> in Machine Tracker</span><ChevronRight size={14} aria-hidden="true" /></button>
        {/* dashboard-v4: the white pill slides in CSS only (transform, no layout read in the tap). */}
        <span className="dash-line-views" role="group" aria-label="Production line view" data-line-views data-at={want3d ? "3d" : "line"}>
          <button type="button" aria-pressed={!want3d} data-view="line" onClick={() => setView("line")}>Line</button>
          <button type="button" aria-pressed={want3d} data-view="3d" onClick={() => { try { performance.mark("dash3d-tap"); } catch { /* old browser */ } setNote3d(""); setView("3d"); }}>3D view</button>
        </span>
      </div>
      {note3d && <div className="dash-line-note" role="status" data-line-3d-note>{note3d}</div>}

      {(show3d || kept3d) && (
        <div className="dash-line-3d-keep" hidden={!show3d} data-3d-kept={show3d ? undefined : ""}>
        {scene3d}
        </div>
      )}
      {show3d ? null : (<>
      <LineRail stages={line.stages} rise={!!lineIn.current} />
      <LineColumns line={line} cards={cards} bomDefs={bomDefs} open={open} rise={!!lineIn.current} />

      <div className="dash-line-legend">
        <span data-tone="ok"><Check size={12} strokeWidth={2.5} aria-hidden="true" />On time ({lg.onTime})</span>
        <span data-tone="near"><Timer size={12} strokeWidth={2.5} aria-hidden="true" />Near limit ({lg.near})</span>
        <span data-tone="late" data-icon="late"><AlertTriangle size={12} strokeWidth={2.5} aria-hidden="true" />Late ({lg.late})</span>
        <span data-tone="late"><PauseCircle size={12} strokeWidth={2.5} aria-hidden="true" />On hold (stopped, see reason)</span>
      </div>
      </>)}

      </div>}
    </section>
  );
}

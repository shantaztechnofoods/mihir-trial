// src/modules/machine-tracker/AdminPreview.jsx — "What to do now" (owner 2026-12-31 15:08: a clear preview for the admin of
// which machine needs action and what to do, so every button can be pressed with confidence). DISPLAY ONLY.
//
//   Six big boxes — On hold · Accept late · On rack · Problems · Parts missing · Late — the same look as the department
//   phone tiles (DeptPhone.jsx). Each number is the length of the list its tap opens (adminPreview.js, built only from
//   the page's own lists). A tap opens that list right under the boxes: every machine with what it is, who / where /
//   since when, and in plain words what to do, plus ONE main button that runs the page's OWN opener behind the SAME
//   gate the machine card uses (Release ON HOLD sheet, Accept sheet, Finish & Transfer sheet, Pending jobs sheet, or a
//   jump to the rack's Send button). The machine's name jumps to its card. A button the login may not use stays
//   visible, greyed, with its reason. No handler, permission, count rule or data lives here.
// Laptop 1366: six boxes in one row. Phone 390: three per row, 76 px tall; buttons 48 px; text ≥ 12 px.
import React, { lazy, Suspense, useEffect, useId, useRef, useState } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import { CirclePause, Inbox, Layers, TriangleAlert, Package, Clock, X, CornerDownRight, ChevronRight } from "lucide-react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { tapHaptic } from "../../utils/haptics.js";
import { ADP_KEYS, ADP_WORD, ADP_TONE, ADP_EMPTY, adminPreviewLists, adminPreviewTotal, sinceLine } from "./adminPreview.js";
import "./adminPreview.css";
// 2027-01-01 18:37–18:41 (owner): "Operate any department" (Production Head) / "Find a machine, job or dispatch" (Admin) — its own
// on-demand chunk (MtDesk.jsx), drawn under the six boxes with the SAME lists and the SAME openers (acts).
const LazyDesk = lazy(() => importWithReload(() => import("./MtDesk.jsx")));

const ICON = { hold: CirclePause, accept: Inbox, rack: Layers, problem: TriangleAlert, parts: Package, late: Clock };
const LIMIT = 6;
const reduceMotion = () => { try { return !!window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };
const haptic = () => tapHaptic();   // owner rule 48: the shared very light (10 ms) tap, honours the user's on / off switch

/** Scroll to the rack face of this machine and flash its "Send to …" button (falls back to its card). */
function goToRack(m, openCard) {
  const esc = (v) => String(v == null ? "" : v).replace(/["\\]/g, "\\$&");
  const slot = m && m.serialNo ? document.querySelector(`[data-slot][data-serial="${esc(m.serialNo)}"]`) : null;
  const el = (slot && (slot.querySelector("[data-rack-send]") || slot)) || null;
  if (!el) { if (openCard) openCard(m); return; }
  el.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
  el.classList.add("mt-arrive"); setTimeout(() => el.classList.remove("mt-arrive"), 1400);
}

/** Jump to the machine's card (the page's own openCard: scroll + flash, switching the list when needed). A page with no
 *  card for it (a production head's board lists only his own work) opens the machine's Pending jobs sheet instead. */
function goToCard(m, acts) {
  acts.openCard(m);
  setTimeout(() => {
    const flashed = document.querySelector(`.mt-arrive[data-mt-mid="${String(m.id).replace(/["\\]/g, "")}"], [data-mt-mid="${String(m.id).replace(/["\\]/g, "")}"] .mt-arrive`);
    if (!flashed && acts.jobs) acts.jobs(m);
  }, 450);
}

function MainBtn({ label, disabled = false, why = "", onClick, tone = "go", ...rest }) {
  const whyId = useId();
  return (
    <span className="adp-act">
      <button type="button" className={`adp-btn is-${tone}`} disabled={disabled} aria-describedby={disabled && why ? whyId : undefined}
              onClick={disabled ? undefined : (e) => { haptic(); if (onClick) onClick(e); }} {...rest}>{label}</button>
      {disabled && why && <span className="adp-why" id={whyId}>{why}</span>}
    </span>
  );
}

function rowButton(r, acts) {
  const m = r.m;
  if (r.act === "release") return <MainBtn tone="stop" label="Release hold" disabled={!acts.canRelease(m)} why="Release is not available here — open the machine card" onClick={() => acts.release(m)} data-adp-act="release" />;
  if (r.act === "accept") {
    const ok = !!r.handover && acts.canAccept(r.handover, m);
    return <MainBtn tone="wait" label={`Accept into ${r.dept}`} disabled={!ok} why={m.holdActive ? "On hold — release it first" : `Only ${r.dept} or an admin can accept`} onClick={() => acts.accept(r.handover)} data-adp-act="accept" />;
  }
  if (r.act === "finish") return <MainBtn tone="go" label="Finish & Transfer" disabled={!acts.canFinish(m)} why={m.pendingHandoverId ? "Already sent — waiting to be accepted" : `Only ${r.dept} or an admin can send it on`} onClick={() => acts.finish(m)} data-adp-act="finish" />;
  if (r.act === "rack") return <MainBtn tone="rack" label="Go to rack" onClick={() => goToRack(m, () => goToCard(m, acts))} data-adp-act="rack" />;
  return <MainBtn tone="tool" label="Show jobs" onClick={() => acts.jobs(m)} data-adp-act="jobs" />;
}

function Row({ r, acts, now }) {
  const since = sinceLine(r.since, now);
  return (
    <li className={`adp-row is-${ADP_TONE[r.kind]}`} data-adp-row={r.kind} data-adp-mid={r.m.id}>
      <div className="adp-row-main">
        <button type="button" className="adp-row-name" data-adp-go={r.m.id} title="Show this machine's card"
                onClick={() => { haptic(); if (r.act === "rack") goToRack(r.m, () => goToCard(r.m, acts)); else goToCard(r.m, acts); }}>
          <b>{r.name}</b>
          {r.dept && <span className="adp-dept">{r.dept}</span>}
          <ChevronRight size={16} aria-hidden="true" className="adp-row-go" />
        </button>
        <span className="adp-what">{r.what}</span>
        {(r.who || since) && <span className="adp-who">{[r.who, since].filter(Boolean).join(" · ")}</span>}
        <span className="adp-todo" data-adp-todo><CornerDownRight size={16} aria-hidden="true" strokeWidth={2.4} /><span>{r.todo}</span></span>
      </div>
      <div className="adp-row-btn">{rowButton(r, acts)}</div>
    </li>
  );
}

function Preview({ rowsInput = {}, acts = {}, noData = false, users = [], now = Date.now(), ph = false, all: machineLog = null }) {
  const lists = adminPreviewLists({ ...rowsInput, pendingItems: rowsInput.pendingItems, users });
  const total = adminPreviewTotal(lists);
  const [pick, setPick] = useState("");
  const [all, setAll] = useState(false);
  const rows = (pick && lists[pick]) || [];
  const shown = all ? rows : rows.slice(0, LIMIT);
  const choose = (k) => { haptic(); setAll(false); setPick((cur) => (cur === k ? "" : k)); };
  // the list opens under the boxes; when its head is low on the screen (a phone), bring it to the middle — after the tap only
  const headRef = useRef(null);
  useEffect(() => {
    const el = headRef.current;
    if (!pick || !el) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > window.innerHeight - 160) el.scrollIntoView({ behavior: reduceMotion() ? "auto" : "smooth", block: "center" });
  }, [pick]);
  return (
    <section className="adp" data-adp aria-label="What to do now" aria-busy={noData || undefined}>
      <div className="adp-head">
        <h2 className="adp-h2">What to do now <span className={`adp-count tabular-nums${total ? "" : " is-zero"}`} data-adp-total={noData ? "" : total}>{noData ? "–" : total}</span></h2>
        <span className="adp-hint">{noData ? "Loading machines…" : total ? "Tap a box to see each machine and what to do." : "Nothing needs you right now — every machine is moving."}</span>
      </div>
      <div className="adp-tiles" role="group" aria-label="Machines that need action">
        {ADP_KEYS.map((k) => {
          const Icon = ICON[k]; const n = noData ? 0 : lists[k].length;
          return (
            <button key={k} type="button" className={`adp-tile is-${ADP_TONE[k]}${n ? " has" : ""}`} data-adp-tile={k} data-n={noData ? "" : n}
                    aria-pressed={pick === k} disabled={noData} onClick={() => choose(k)}
                    aria-label={`${ADP_WORD[k]}: ${n} machine${n === 1 ? "" : "s"}${pick === k ? " — showing, tap to close" : " — tap to see them"}`}>
              <span className="adp-tile-ic" aria-hidden="true"><Icon size={18} strokeWidth={2.3} /></span>
              <b className="adp-tile-n tabular-nums">{noData ? "–" : n}</b>
              <span className="adp-tile-w">{ADP_WORD[k]}</span>
            </button>
          );
        })}
      </div>
      {pick && (
        <div className="adp-panel" data-adp-panel={pick} role="region" aria-label={`${ADP_WORD[pick]} — what to do`}>
          <div className="adp-panel-head" ref={headRef}>
            <span><b>{ADP_WORD[pick]}</b> · {rows.length} machine{rows.length === 1 ? "" : "s"}</span>
            <button type="button" className="adp-close" data-adp-close onClick={() => setPick("")}><X size={16} aria-hidden="true" />Close</button>
          </div>
          {rows.length === 0 ? (
            <p className="adp-empty" data-adp-empty>{ADP_EMPTY[pick]}</p>
          ) : (
            <ul className="adp-rows">
              {shown.map((r) => <Row key={r.key} r={r} acts={acts} now={now} />)}
              {rows.length > LIMIT && (
                <li className="adp-more-li">
                  <button type="button" className="adp-more" data-adp-more onClick={() => setAll((v) => !v)} aria-expanded={all}>
                    {all ? "Show fewer" : `Show all ${rows.length}`}
                  </button>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
      {/* the desk bar is 12 + 48 px at every width; the same 60 px is held while loading (and by the page's placeholder), so nothing shifts */}
      {noData ? <div className="adp-desk-wait" aria-hidden="true" style={{ height: 60 }} />
        : <Suspense fallback={<div className="adp-desk-wait" aria-hidden="true" style={{ height: 60 }} />}><LazyDesk rowsInput={machineLog ? { ...rowsInput, all: machineLog } : rowsInput} acts={acts} users={users} ph={ph} now={now} /></Suspense>}
    </section>
  );
}

/** The chunk's one export: the preview inside its own error box (a fault here never takes the tracker down). */
export default function AdminPreview(props) {
  return <SafeBoundary name="mt-admin-preview" label="What to do now" render={() => <Preview {...props} />} />;
}

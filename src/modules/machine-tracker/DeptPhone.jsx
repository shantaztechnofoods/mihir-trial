// src/modules/machine-tracker/DeptPhone.jsx — department phone screens (owner 2026-12-31 11:30–11:41). DISPLAY ONLY.
// Owner 11:32: "उसको उसके डिपार्टमेंट का ही दिखेगा कि मेरे में कितने ऑन होल्ड है, मैंने कितने ट्रांसफर किए हैं और मेरे कितने पर काम चल
// रहा है। जिस पे क्लिक करेगा उसका वो देख पाएगा ... मेरे गवार है एम्प्लॉय, तो उस हिसाब से अंदर स्ट्रक्चर्ड होना चाहिए".
//
//   DeptTiles    big "my department" tiles (On hold · Working · Sent by me, + To accept / On rack when any). A tap
//                shows only those machines on the board (CSS filter, deptPhone.js filterCss); tap again or
//                "Show all" to see everything. Numbers = the board's own lists (rule 53 already applied there).
//   DeptCardHead big icon + one short word for the card's state (On hold / Working / To accept / On rack).
//   DeptRemarks  "Remarks / Problems": who raised what, when (hold, Report Issue calls, owed work, missing parts,
//                checklist remarks) in plain words; "See all" opens the machine's existing Pending jobs sheet.
// Phone only (max-width 767px, deptPhone.css); a laptop is unchanged. No handler, permission or data lives here:
// every button calls a function MachinePage passes in, which opens the SAME sheet the existing buttons open.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CirclePause, Wrench, Send, Inbox, Layers, X, MessageSquareWarning, ChevronRight, TriangleAlert, Package, ClipboardList, StickyNote, Clock } from "lucide-react";
import { TILE_WORD, filterCss, deptRemarkRows, cardStateOf, deptTileSets } from "./deptPhone.js";
import "./deptPhone.css";

// Phone width (same line as deptPhone.css). A laptop gets none of these pieces in the page at all (no hidden buttons);
// read synchronously on mount, so a phone draws them with the first paint. Own copy: this chunk imports nothing from the
// tracker chunk (usePhoneWidth.js does the same for the card's Details toggle).
const PHONE = "(max-width: 767px)";
const isPhone = () => { try { return !!(typeof window !== "undefined" && window.matchMedia && window.matchMedia(PHONE).matches); } catch { return false; } };
function usePhone() {
  const [on, setOn] = useState(isPhone);
  useEffect(() => {
    let mq = null; try { mq = window.matchMedia(PHONE); } catch { return undefined; }
    const f = () => setOn(mq.matches); f();
    if (mq.addEventListener) mq.addEventListener("change", f); else if (mq.addListener) mq.addListener(f);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", f); else if (mq.removeListener) mq.removeListener(f); };
  }, []);
  return on;
}

const TILE_ICON = { hold: CirclePause, work: Wrench, sent: Send, accept: Inbox, rack: Layers };
const TILE_TONE = { hold: "bad", work: "ok", sent: "info", accept: "wait", rack: "rack" };
const EMPTY = { hold: "No machine is on hold.", work: "No machine is being worked on.", sent: "Nothing sent is waiting.", accept: "Nothing to accept.", rack: "Nothing on the rack for you." };

export function DeptTiles({ working, toAccept, sentOn, rack, machineOf, isLate, rackTile = false }) {
  const sets = deptTileSets({ working, toAccept, sentOn, rack, machineOf, isLate });
  const [f, setF] = useState("");
  const ref = useRef(null);
  const phone = usePhone();
  const ids = (f && sets[f]) || [];
  // the filter lives on the page flow element (data-dpx-f); cleared when the tiles leave the page
  useEffect(() => {
    const flow = ref.current && ref.current.closest(".mtf-flow");
    if (!flow) return undefined;
    if (f) flow.setAttribute("data-dpx-f", f); else flow.removeAttribute("data-dpx-f");
    return () => flow.removeAttribute("data-dpx-f");
  }, [f]);
  useEffect(() => { if (!phone) setF(""); }, [phone]);   // back to a laptop width: never leave a filter on
  if (!phone) return null;
  const pick = (k) => setF((cur) => (cur === k ? "" : k));
  // To accept joins the row when there is something to accept (4 tiles); On rack (Assembly only, rare) gets a wide row
  const main = ["hold", "work", "sent", ...((sets.accept || []).length > 0 || f === "accept" ? ["accept"] : [])];
  const extra = ["rack"].filter((k) => (sets[k] || []).length > 0 || f === k);
  // 2027-01-01 (owner 11:35): the department that takes machines off the rack (Mechanical) gets Rack as the 4th tile next
  // to On hold / Working / Sent by me; its tap shows the rack view (crates). To accept then moves to the wide row.
  if (rackTile) { main.splice(0, main.length, "hold", "work", "sent", "rack"); extra.splice(0, extra.length, ...((sets.accept || []).length > 0 || f === "accept" ? ["accept"] : [])); }
  const tile = (k, wide = false) => {
    const Icon = TILE_ICON[k]; const n = (sets[k] || []).length;
    return (
      <button key={k} type="button" className={`dpx-tile is-${TILE_TONE[k]}${n ? " has" : ""}${wide ? " is-wide" : ""}`} data-dpx-tile={k} data-n={n}
              aria-pressed={f === k} onClick={() => pick(k)} aria-label={`${TILE_WORD[k]}: ${n} machine${n === 1 ? "" : "s"}${f === k ? " — showing, tap to show all" : " — tap to show"}`}>
        <span className="dpx-tile-ic" aria-hidden="true"><Icon size={18} strokeWidth={2.3} /></span>
        <b className="dpx-tile-n tabular-nums">{n}</b>
        <span className="dpx-tile-w">{TILE_WORD[k]}</span>
        {wide && <ChevronRight size={20} aria-hidden="true" className="dpx-tile-go" />}
      </button>
    );
  };
  return (
    <div className="dpx-tiles" ref={ref} data-dpx-tiles data-dpx-filter={f || undefined}>
      <div className="dpx-row" data-n={main.length}>{main.map((k) => tile(k))}</div>
      {extra.length > 0 && <div className="dpx-extra">{extra.map((k) => tile(k, true))}</div>}
      {f && (
        <div className="dpx-showing" role="status" data-dpx-showing={f}>
          <span>Showing <b>{TILE_WORD[f]}</b> · {ids.length}</span>
          <button type="button" className="dpx-all" data-dpx-all onClick={() => setF("")}><X size={16} aria-hidden="true" />Show all</button>
        </div>
      )}
      {f && ids.length === 0 && <div className="dpx-empty" data-dpx-empty>{EMPTY[f]}</div>}
      {f && <style data-dpx-css>{filterCss(f, ids)}</style>}
    </div>
  );
}

const STATE_ICON = { hold: CirclePause, work: Wrench, late: Clock, accept: Inbox, rack: Layers };
export function DeptCardHead({ kind, held = false, lateAccept = false, overrun = false, mid = null }) {
  if (!usePhone()) return null;
  const st = cardStateOf({ kind, held, lateAccept, overrun });
  const Icon = STATE_ICON[st.key] || Wrench;
  return (
    <div className={`dpx-state is-${st.tone}`} data-dpx-state={st.key} data-dpx-mid={mid ?? undefined}>
      <span className="dpx-state-ic" aria-hidden="true"><Icon size={18} strokeWidth={2.4} /></span>
      <span>{st.word}</span>
    </div>
  );
}

const ROW_ICON = { hold: CirclePause, problem: TriangleAlert, part: Package, job: ClipboardList, remark: StickyNote };
export function DeptRemarks({ mid, hold = null, jobs = [], remarks = [], users = [], onOpen = null, now = Date.now(), fmt = null }) {
  const rows = deptRemarkRows({ hold, jobs, remarks, users, now, fmt });
  const ref = useRef(null);
  const phone = usePhone();
  const tag = phone && rows.length ? ["rem", ...(rows.some((r) => r.kind === "hold") ? ["hold"] : [])].join(" ") : "";
  // the card learns (before paint, so nothing jumps) that this block lists its hold and remarks: their old small
  // boxes then rest on a phone (deptPhone.css, [data-dpx-has]); the Release hold line and every button stay
  useLayoutEffect(() => {
    const card = ref.current && ref.current.closest(".wu-card");
    if (!card) return undefined;
    card.setAttribute("data-dpx-has", tag);
    return () => card.removeAttribute("data-dpx-has");
  }, [tag]);
  if (!phone || !rows.length) return null;
  const shown = rows.slice(0, 3);
  return (
    <section ref={ref} className="dpx-rem" data-dpx-remarks={mid ?? ""} aria-label="Remarks and problems">
      <header className="dpx-rem-head">
        <MessageSquareWarning size={18} strokeWidth={2.2} aria-hidden="true" />
        <span>Remarks / Problems</span>
        <b className="dpx-rem-n tabular-nums">{rows.length}</b>
      </header>
      <ul className="dpx-rem-list">
        {shown.map((r) => {
          const Icon = ROW_ICON[r.kind] || StickyNote;
          return (
            <li key={r.key} className={`dpx-rem-row is-${r.tone}`} data-dpx-rem-row={r.kind}>
              <span className="dpx-rem-ic" aria-hidden="true"><Icon size={16} strokeWidth={2.3} /></span>
              <span className="dpx-rem-body">
                <span className="dpx-rem-what">{r.what}</span>
                {(r.who || r.when) && <span className="dpx-rem-who">{[r.who, r.when].filter(Boolean).join(" · ")}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {onOpen && (
        <button type="button" className="dpx-rem-all" data-dpx-remarks-open={mid ?? ""} onClick={onOpen} aria-haspopup="dialog">
          {rows.length > shown.length ? `See all ${rows.length}` : "Open details"}<ChevronRight size={18} aria-hidden="true" />
        </button>
      )}
    </section>
  );
}

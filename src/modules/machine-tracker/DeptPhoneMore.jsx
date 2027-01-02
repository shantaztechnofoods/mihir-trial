// src/modules/machine-tracker/DeptPhoneMore.jsx — department phone: less scroll, full information (owner 2027-01-01
// ~11:00–12:00, repeated 2027-01-02 14:42: "मेरा खाली कंसर्न ये है कि ज़्यादा स्क्रॉल नहीं करना पड़े ... यूजर्स के लिए क्रिटिकल नहीं करना है").
// DISPLAY ONLY, own small chunk (loaded early by deptPhoneLazy.jsx, like DeptPhone.jsx): the work card's "More" row and
// the "Pending jobs" drawer. No handler, permission or data lives here. Phone only (max-width 767px, deptPhoneMore.css).
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X, ChevronDown } from "lucide-react";
import { setDeptJobsCount, subscribeDeptJobsNav, getDeptJobsNav, openDeptJobs, closeDeptJobs } from "../../shared/deptJobsNav.js";
import "./deptPhoneMore.css";

// Phone width, same line as the CSS (own copy: this chunk imports nothing from the tracker chunk — DeptPhone.jsx does the same).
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
// 2027-01-02 (owner 2027-01-01 ~11:00–12:00, repeated 2027-01-02 14:42: "कम स्क्रॉल, पूरी जानकारी, यूज़र के लिए आसान").
// Compact work card on a department phone: the card keeps its name + serial, the state chip, the timer, the ONE main
// next action (Finish → / Fill checklist / Release hold) and the first Remarks line; every other action (Report Issue,
// Put on hold, Mark jobs done, View pending, Certificate, checklist, Join…) and the rest of the information sit behind
// this "More" row — one extra tap, nothing removed (deptPhone.css, [data-dpx-compact]). DISPLAY ONLY: the row only
// shows / hides the card's own existing buttons. The card learns it before paint (no jump).
const MORE_SEL = ".mtx-sec-row button, .mt-jobs-row button, .dpx-rem-all";
export function DeptCardMore({ mid = null }) {
  const phone = usePhone();
  return phone ? <CardMore mid={mid} /> : null;   // a laptop never gets the row (nor the compact card)
}
function CardMore({ mid }) {
  const [open, setOpen] = useState(false);
  const [n, setN] = useState(0);
  const ref = useRef(null);
  useLayoutEffect(() => {
    const card = ref.current && ref.current.closest(".wu-card");
    if (!card) return undefined;
    card.setAttribute("data-dpx-compact", "");
    if (open) card.setAttribute("data-dpx-open", ""); else card.removeAttribute("data-dpx-open");
    const count = () => setN(card.querySelectorAll(MORE_SEL).length);
    count();
    let mo = null;
    try { mo = new MutationObserver(count); mo.observe(card, { childList: true, subtree: true }); } catch { /* old browser: count stays */ }
    return () => { if (mo) mo.disconnect(); card.removeAttribute("data-dpx-compact"); card.removeAttribute("data-dpx-open"); };
  }, [open]);
  return (
    <button ref={ref} type="button" className="dpx-more" data-dpx-more={mid ?? ""} aria-expanded={open}
            hidden={n === 0 && !open}
            aria-label={open ? "Show less" : `More: ${n} more action${n === 1 ? "" : "s"} and details`}
            onClick={() => setOpen((v) => !v)}>
      <span>{open ? "Less" : "More"}</span>
      {!open && n > 0 && <b className="dpx-more-n tabular-nums" aria-hidden="true">{n}</b>}
      <ChevronDown size={18} aria-hidden="true" className="dpx-more-ic" />
    </button>
  );
}

// 2027-01-02 (owner 14:42): "Pending jobs for your department" leaves the Machine Tracker home on a department phone —
// the left menu gets a "Pending jobs · N" entry (src/app/layout/DeptJobsEntry.jsx) and this SAME section opens as a
// drawer from the left (deptPhone.css, [data-dpx-jobs]). Every row and its Work completed / Part received / Give
// button stay exactly as they are, inside the drawer. The "Pending jobs" chip of My work today opens it too.
// Laptop / tablet: nothing changes (this renders nothing and the section stays on the page).
export function DeptJobsDrawer({ count = 0, userId = null }) {
  const phone = usePhone();
  const ref = useRef(null);
  const closeRef = useRef(null);
  const backTo = useRef(null);
  const [open, setOpen] = useState(() => getDeptJobsNav().open);
  useEffect(() => { if (phone) setDeptJobsCount(count, userId); }, [phone, count, userId]);
  useEffect(() => subscribeDeptJobsNav((s) => setOpen(!!s.open)), []);
  useEffect(() => () => { closeDeptJobs(); }, []);
  useEffect(() => { if (!phone) closeDeptJobs(); }, [phone]);
  useLayoutEffect(() => {
    const sec = ref.current && ref.current.closest("[data-staff-section]");
    if (!sec || !phone) return undefined;
    sec.setAttribute("data-dpx-jobs", open ? "open" : "");
    if (open) { sec.setAttribute("role", "dialog"); sec.setAttribute("aria-modal", "true"); sec.setAttribute("aria-label", "Pending jobs for your department"); }
    else { sec.removeAttribute("role"); sec.removeAttribute("aria-modal"); sec.removeAttribute("aria-label"); }
    return () => { sec.removeAttribute("data-dpx-jobs"); sec.removeAttribute("role"); sec.removeAttribute("aria-modal"); sec.removeAttribute("aria-label"); };
  }, [open, phone]);
  // focus in on open, back on close; Escape / a tap outside closes (a popup opened from a row stays above it)
  useEffect(() => {
    if (!open || !phone) return undefined;
    backTo.current = document.activeElement;
    try { closeRef.current && closeRef.current.focus({ preventScroll: true }); } catch { /* ignore */ }
    const sec = ref.current && ref.current.closest("[data-staff-section]");
    const onKey = (e) => { if (e.key === "Escape" && !document.querySelector(".modal-backdrop")) closeDeptJobs(); };
    const onDown = (e) => { if (sec && !sec.contains(e.target) && !(e.target.closest && e.target.closest(".modal-backdrop, [role='dialog']"))) closeDeptJobs(); };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown, true);
      const b = backTo.current; backTo.current = null;
      try { if (b && b.isConnected && b.focus) b.focus({ preventScroll: true }); } catch { /* ignore */ }
    };
  }, [open, phone]);
  // My work today's "Pending jobs" chip: open the drawer first, so its jump finds the job row inside it
  useEffect(() => {
    if (!phone) return undefined;
    const onClick = (e) => { if (e.target.closest && e.target.closest('[data-mwt-row="jobs"]')) { openDeptJobs(); const sec = ref.current && ref.current.closest("[data-staff-section]"); if (sec) sec.setAttribute("data-dpx-jobs", "open"); } };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [phone]);
  if (!phone) return null;
  return (
    <span ref={ref} className="dpx-jobs-ctl" data-dpx-jobs-ctl>
      <button ref={closeRef} type="button" className="dpx-jobs-close" data-dpx-jobs-close onClick={closeDeptJobs} aria-label="Close pending jobs">
        <X size={20} aria-hidden="true" />
      </button>
    </span>
  );
}

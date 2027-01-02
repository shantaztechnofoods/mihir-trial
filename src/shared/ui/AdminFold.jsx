// src/shared/ui/AdminFold.jsx — Admin / Super Admin PHONE view: long sections fold behind one clear tappable bar
// with a count (owner 2027-01-01 19:21 / 19:23 + 2027-01-02 11:41, quoted in the PR: do what the admin dashboard needs,
// it must be good on a phone; simple must not mean poor — organised and good).
// Display only: nothing is removed. The bar is the section's FIRST child; while folded it marks its parent section
// data-apc-open="0" and admin-fold.css hides every other child (they stay mounted). One tap opens it; the choice is
// remembered per browser (localStorage "erp_admin_fold:<id>"). The parent's own markup is not touched, so the page
// code only adds `{fold.bar({...})}` inside the section.
// `on` is false on a laptop and for every other role: then nothing at all is rendered and the section is as before.
// A jump to a folded section opens it by itself: code that flashes the section or anything in it (.mt-flash /
// .mt-arrive: the desk's "Go to rack"), and Machine Tracker's jumpTo (My work today rows: machine-tracker/mtJump.js openFoldOf taps the bar).
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import "./admin-fold.css";
import "./admin-fold-mt.css";   // the Machine Tracker admin phone layout (scoped to .mtf-admin at <= 767 px)

export const ADMIN_PHONE_QUERY = "(max-width: 767px)";
const KEY = (id) => `erp_admin_fold:${id}`;
const readOpen = (id) => { try { return localStorage.getItem(KEY(id)) === "1"; } catch { return false; } };
const writeOpen = (id, v) => { try { localStorage.setItem(KEY(id), v ? "1" : "0"); } catch { /* private mode: not remembered */ } };
const phoneNow = () => { try { return typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(ADMIN_PHONE_QUERY).matches; } catch { return false; } };

// True while an Admin / Super Admin (isAdmin) looks at the app at phone width (<= 767 px, the phone CSS line).
export function useAdminPhone(isAdmin) {
  const [phone, setPhone] = useState(phoneNow);
  useEffect(() => {
    let mq = null;
    try { mq = window.matchMedia(ADMIN_PHONE_QUERY); } catch { return undefined; }
    const on = () => setPhone(mq.matches);
    on();
    if (mq.addEventListener) mq.addEventListener("change", on); else if (mq.addListener) mq.addListener(on);
    return () => { if (mq.removeEventListener) mq.removeEventListener("change", on); else if (mq.removeListener) mq.removeListener(on); };
  }, []);
  return !!isAdmin && phone;
}

// The fold state of one section: `bar(props)` renders the bar (null when `on` is false).
export function useAdminFold(id, on) {
  const [open, setOpen] = useState(() => readOpen(id));
  const toggle = useCallback(() => setOpen((v) => { writeOpen(id, !v); return !v; }), [id]);
  const openNow = useCallback(() => { writeOpen(id, true); setOpen(true); }, [id]);
  return {
    on: !!on, open: !on || open, toggle,
    bar: (props) => (on ? <AdminFoldBar key="apc-bar" id={id} open={open} onToggle={toggle} onJump={openNow} {...props} /> : null),
  };
}

// The bar: title, a count chip, one grey line that says what is inside, and Show / Hide. >= 56 px tall, full width.
export function AdminFoldBar({ id, open, onToggle, onJump, title, count = null, tone = "ink", sub = null }) {
  const self = useRef(null);
  // mark the parent section (folded / open) — removed again when the bar goes (laptop width, other role)
  useLayoutEffect(() => {
    const sec = self.current && self.current.parentElement;
    if (!sec) return undefined;
    sec.setAttribute("data-apc-fold", id);
    sec.setAttribute("data-apc-open", open ? "1" : "0");
    return () => { sec.removeAttribute("data-apc-fold"); sec.removeAttribute("data-apc-open"); };
  }, [id, open]);
  // a jump that flashes the folded section opens it
  useEffect(() => {
    const sec = self.current && self.current.parentElement;
    if (open || !sec || typeof MutationObserver === "undefined") return undefined;
    const mo = new MutationObserver((list) => { if (list.some((r) => r.target.classList && (r.target.classList.contains("mt-flash") || r.target.classList.contains("mt-arrive")))) onJump && onJump(); });
    mo.observe(sec, { attributes: true, attributeFilter: ["class"], subtree: true });
    return () => mo.disconnect();
  }, [open, onJump]);
  return (
    <button ref={self} type="button" className="apc-bar" data-apc-bar={id} aria-expanded={open} onClick={onToggle}>
      <span className="apc-bar-l">
        <span className="apc-bar-t">{title}{count != null && <span className="apc-count" data-tone={tone} data-zero={Number(count) === 0 ? "" : undefined}>{count}</span>}</span>
        {sub && <span className="apc-bar-s">{sub}</span>}
      </span>
      <span className="apc-bar-r">{open ? "Hide" : "Show"}<ChevronDown size={18} strokeWidth={2.4} aria-hidden="true" className="apc-chev" data-open={open ? "" : undefined} /></span>
    </button>
  );
}

// Wrapper form: <AdminFold on id title count sub>{section part}</AdminFold>. Off → the children exactly as before.
export function AdminFold({ on, id, title, count = null, tone, sub = null, className = "apc-inline", children }) {   // default: the quiet bar inside a card
  const f = useAdminFold(id, on);
  if (!f.on) return children;
  return (
    <div className={`apc-fold ${className}`.trim()}>
      {f.bar({ title, count, tone, sub })}
      <div className="apc-body">{children}</div>
    </div>
  );
}

// Short form for a page with many folds (the Dashboard): one call per section; the tone turns "ok" at a count of 0.
export const adminFold = (on, id, title, n, tone, kids, sub) => <AdminFold on={on} id={id} title={title} count={n} tone={n ? tone : "ok"} sub={sub}>{kids}</AdminFold>;

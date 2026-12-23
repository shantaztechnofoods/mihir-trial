// src/modules/machine-tracker/MyWorkToday.jsx — the compact "My work today" panel at the top of Machine
// Tracker (2026-12-17, owner 16:34). DISPLAY + NAVIGATION ONLY: every row is one big tap target that
// jumps to the exact card (mtJump.js), and for an admin first opens the list that holds it (the same
// tab / filter state the tiles and Today chips set). Counts come from ./myWorkToday.js. Styles: the "My work today"
// panel section at the end of src/world-ui.css (entry CSS; the page CSS chunk is at its size budget).
// `embedded`: drawn inside the head's existing "My work today" panel (no second title, no second box).
import React, { useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import { rowAria } from "./myWorkToday.js";

// 2026-12-21 (owner 17:53, sweep fix 4): on a 390 px phone the one chip line cut "Pending jobs" in half and
// hid "Racks to fill" with no sign that more was there. hiddenRight() counts the chips not fully visible
// on the right (0 once scrolled to the end); the page then shows a "+N ›" cue (44 px, 12 px+ text) that
// scrolls the line. Nothing is removed; the strip stays one line (owner rule: cards are not pushed down).
export function hiddenRight(strip, cue = 0) {   // cue: px of the strip covered on the right (0: the cue sits beside it)
  if (!strip) return 0;
  if (strip.scrollLeft + strip.clientWidth >= strip.scrollWidth - 2) return 0;
  const edge = strip.getBoundingClientRect().right - cue;
  return [...strip.querySelectorAll("[data-mwt-row]")].filter((c) => c.getBoundingClientRect().right > edge + 1).length;
}

// MT audit 2026-12-23 (M5, owner 11:26): a chip that is only partly inside the strip was cut mid-word ("On h…").
// wholeChipClip() says how many px to hide on each side so only WHOLE chips show; the page clips the strip to
// that (CSS var --mwt-clip-l / --mwt-clip-r, world-ui.css "MT audit batch B"), and the "+N ›" cue beside it
// says how many are hidden. Swiping still scrolls the line. A chip wider than the strip is never hidden. Display only.
export function wholeChipClip(strip) {
  if (!strip) return { l: 0, r: 0 };
  const box = strip.getBoundingClientRect();
  if (!box.width) return { l: 0, r: 0 };
  let l = 0, r = 0;
  for (const c of strip.querySelectorAll("[data-mwt-row]")) {
    const b = c.getBoundingClientRect();
    if (b.right <= box.left + 1 || b.left >= box.right - 1) continue;            // fully outside: not drawn anyway
    if (b.right - b.left > box.width + 1) continue;                               // wider than the strip (a head's long chip): can never be whole — never hide it
    if (b.left < box.left - 1) l = Math.max(l, Math.ceil(b.right - box.left));    // cut on the left: hide it
    if (b.right > box.right + 1) r = Math.max(r, Math.ceil(box.right - b.left));  // cut on the right: hide it
  }
  return { l: Math.min(l, box.width), r: Math.min(r, box.width) };
}

export function MyWorkToday({ data, onGo, embedded = false, role = "staff" }) {
  const stripRef = useRef(null);
  const [more, setMore] = useState(0);
  const sig = data && !data.empty ? (data.groups || []).map((g) => `${g.dept || ""}:${g.rows.map((r) => `${r.key}${r.n}`).join(",")}`).join("|") : "";   // re-measure only when the chips change
  useEffect(() => {
    const el = stripRef.current;
    if (!el) { setMore(0); return undefined; }
    const check = () => {
      setMore(hiddenRight(el));
      const { l, r } = wholeChipClip(el);   // M5: whole chips only, never a cut word
      el.style.setProperty("--mwt-clip-l", `${l}px`); el.style.setProperty("--mwt-clip-r", `${r}px`);
    };
    check();
    el.addEventListener("scroll", check, { passive: true });
    window.addEventListener("resize", check);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(check) : null;
    if (ro) ro.observe(el);
    return () => { el.removeEventListener("scroll", check); window.removeEventListener("resize", check); if (ro) ro.disconnect(); };
  }, [sig]);
  if (!data) return null;
  const cue = more > 0 && (
    <button type="button" className="mwt-more" data-mwt-more={more} aria-label={`${more} more — scroll right`}
            onClick={() => { const el = stripRef.current; if (el) el.scrollBy({ left: Math.max(120, el.clientWidth * 0.8), behavior: "smooth" }); }}>
      <span className="tabular-nums">+{more}</span><ChevronRight size={16} strokeWidth={2.4} aria-hidden="true" />
    </button>
  );
  const body = data.empty ? (
    <p className="mwt-zero" data-mwt-zero>Nothing waiting for you right now ✓</p>
  ) : (
    // One .mwt-body: on a phone every chip of every group sits on ONE sideways line (src/world-ui.css)
    <div className="mwt-body" ref={stripRef}>{data.groups.map((g, gi) => (
      <div key={g.dept || `g${gi}`} className="mwt-group" data-mwt-group={g.dept || ""}>
        {g.dept && <h3 className="mwt-dept">{g.dept}</h3>}
        <ul className="mwt-rows">
          {g.rows.map((r) => (
            <li key={r.key}>
              <button type="button" className={`mwt-row is-${r.tone}`} data-mwt-row={r.key} data-mwt-dept={g.dept || undefined}
                      data-n={r.n} data-late={r.late != null ? r.late : undefined} aria-label={rowAria(r, g.dept)}
                      onClick={() => onGo && onGo(r)}>
                <span className="mwt-text">
                  {g.dept && <span className="mwt-chipdept" aria-hidden="true">{g.dept}</span>}
                  <span className="mwt-label">{r.label}</span>
                  {r.late > 0 && <span className="mwt-late" data-mwt-late>{r.late} late</span>}
                  {r.sub && <span className="mwt-sub">{r.sub}</span>}
                </span>
                <span className="mwt-n tabular-nums" aria-hidden="true">{r.n}</span>
                <ChevronRight size={18} strokeWidth={2.2} aria-hidden="true" className="mwt-go" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    ))}</div>
  );
  if (embedded) return <div className="mwt is-embedded" data-my-work-today={role} data-mwt-total={data.total}>{body}{cue}</div>;
  return (
    <section className="mwt" data-my-work-today={role} data-mwt-total={data.total} aria-label="My work today">
      <h2 className="mwt-title">My work today</h2>
      {body}{cue}
    </section>
  );
}

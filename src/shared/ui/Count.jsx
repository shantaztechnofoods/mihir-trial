// UI P0 (2026-11-05) — <Count value={n}/>: a number that rolls to its new value.
//
// Frame-budget pass (2026-11-05, owner: "no frame drops"): this used
// @number-flow/react. Every NumberFlow measures itself with offsetWidth /
// getBoundingClientRect before AND after each React commit, so a commit that
// changed several counts (Accept, Finish & Transfer) forced one synchronous
// layout per number in the middle of the commit (~45 ms at 4x CPU throttle).
// Now the roll is pure CSS: when the value changes, the new text is a fresh
// span that slides + fades in (transform/opacity only, 260 ms, see
// world-ui.css .wu-roll). No layout read, no library download. The first
// render never animates; non-numeric values are plain text; tabular-nums keeps
// the width steady. Reduced motion: no roll (world-ui.css).
//
//   import Count from "../../shared/ui/Count.jsx";
//   <Count value={stock} />   <Count value={pct} format={{ style: "percent" }} />
//
// motion3 (2026-11-27) — `intro="<page key>"`: stat numbers count up from 0 ONCE,
// the first time that page shows in this page load (claimFirstShow). Re-renders,
// live refreshes and coming back to the page never replay it. The real number is
// in the DOM from the first frame; the counting digits are CSS-painted on top
// (shared/motion/countIntro.js), so there is no layout shift and no React render
// per frame. Reduced motion: no count-up.
import { useEffect, useRef } from "react";
import { formatCount, isCountable } from "./countFormat.js";
import { canFirstShow } from "../motion/firstShow.js";
import { useCountUp } from "../motion/useCountUp.js";
import "../motion/motion3.css";
import { deltaChipText, shouldShowDelta, markUserAction } from "./countDelta.js";
import "./countDelta.css";

// motion pack (2026-12-15, item 7) — `delta` (opt-in, default off): when the number
// changes LIVE (someone else's action arriving by realtime), a small "+1" / "−2"
// chip shows top-right of it for ~1.5 s. Never on the first show, the count-up
// intro, the first 1.5 s after mount, or within 1 s of this user's own tap / key.
// aria-hidden (the number itself is what a screen reader reads); absolutely
// placed (no layout shift); transform / opacity only (countDelta.css).
export default function Count({ value, locales = "en-IN", format, className = "", intro = null, delta = false, ...rest }) {
  const cls = `tabular-nums ${className}`.trim();
  const text = formatCount(value, locales, format);
  const elRef = useRef(null);
  // count-up display hook (motion4): same behaviour, moved to shared/motion/useCountUp.js
  const introTried = useCountUp(elRef, value, { intro, locales, format });
  const seen = useRef({ first: value, dir: "up", last: value });
  const s = seen.current;
  const chipRef = useRef(null);
  const live = useRef({ prev: value, born: 0, flip: false, n: 0 });
  useEffect(() => { markUserAction.install(); live.current.born = Date.now(); }, []);
  useEffect(() => {
    const l = live.current; const before = l.prev; l.prev = value;
    if (before === value) return;
    const firstChange = l.n === 0; l.n += 1;
    if (!delta || !chipRef.current) return;
    if (!shouldShowDelta({ before, after: value, bornAt: l.born, now: Date.now(), lastUserAt: markUserAction.last(), firstChange })) return;
    const el = chipRef.current;
    const d = Number(value) - Number(before);
    el.textContent = deltaChipText(d);
    el.setAttribute("data-dir", d > 0 ? "up" : "down");
    l.flip = !l.flip;                                   // two names: a fresh change restarts it with no reflow
    el.className = `wu-delta ${l.flip ? "is-a" : "is-b"}`;
  }, [value, delta]);
  // intro: the first real number replaces an empty/zero first render as "first"
  // (counts up instead of rolling in) — only while the intro can still play.
  if (intro && !introTried.current && (s.first === 0 || !isCountable(s.first)) && isCountable(value) && value !== 0 && canFirstShow(`count:${intro}`)) {
    s.first = value; s.last = value;
  }
  if (value !== s.last) {
    if (isCountable(value) && isCountable(s.last)) s.dir = Number(value) < Number(s.last) ? "down" : "up";
    s.last = value;
  }
  const chip = delta ? <span ref={chipRef} className="wu-delta" aria-hidden="true" /> : null;
  if (!isCountable(value) || value === s.first) {
    const plain = <span ref={elRef} className={cls} {...rest}>{text}</span>;
    return delta ? <span className="wu-delta-wrap">{plain}{chip}</span> : plain;
  }
  const rolled = (
    <span className={cls} {...rest}>
      <span key={text} className={`wu-roll wu-roll-${s.dir}`}>{text}</span>
    </span>
  );
  return delta ? <span className="wu-delta-wrap">{rolled}{chip}</span> : rolled;
}

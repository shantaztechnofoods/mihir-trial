// motion4 (2026-12-09) — useCountUp: the count-up DISPLAY hook behind <Count intro>.
//
// Display only. The element keeps the REAL final number as its text from the first
// frame (screen readers, tests and copy-paste read the final value); the counting
// digits are CSS-painted on top (countIntro.js + motion3.css .wu-cu). Plays ONCE per
// page load per `intro` key (claimFirstShow), waits for the first real non-zero
// number, and a value change mid-count stops it at once. Reduced motion: no count-up.
// Moved unchanged out of shared/ui/Count.jsx so any number can use it.
import { useLayoutEffect, useRef } from "react";
import { isCountable } from "../ui/countFormat.js";
import { claimFirstShow } from "./firstShow.js";
import { startCountIntro } from "./countIntro.js";

export function useCountUp(elRef, value, { intro = null, locales = "en-IN", format } = {}) {
  const introTried = useRef(false);
  useLayoutEffect(() => {
    // Waits for the first real (non-zero) number: with Supabase a page can
    // mount with empty data and get its numbers a moment later.
    if (!intro || introTried.current || !isCountable(value) || value === 0) return undefined;
    introTried.current = true;
    if (!claimFirstShow(`count:${intro}`)) return undefined;
    return startCountIntro(elRef.current, Number(value), { locales, format });
    // a value change mid-count → cleanup stops it and the real number shows
  }, [intro, value]); // eslint-disable-line react-hooks/exhaustive-deps
  return introTried;
}

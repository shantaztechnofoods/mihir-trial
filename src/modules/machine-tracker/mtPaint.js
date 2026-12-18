// 2026-12-18 (owner 11:04, MT phone speed item 2) — "Saving…" on screen first,
// the heavy save after. Finish & Transfer, Accept and Put / Release ON HOLD set
// their busy flag, then await waitForPaint() before calling the same save with
// the same values (read before the wait). On a 4x-slow phone the Confirm tap
// used to freeze the screen 2.5–5.7 s before anything changed; now the button
// shows "Saving…" / "Please wait…" in the next frame and the save runs right
// after. A hidden tab (no animation frames) still saves: the wait ends after
// at most `maxMs`.
export function waitForPaint(maxMs = 120) {
  return new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    const t = setTimeout(finish, maxMs);
    try {
      requestAnimationFrame(() => setTimeout(() => { clearTimeout(t); finish(); }, 0));
    } catch { /* no rAF: the timeout above ends the wait */ }
  });
}

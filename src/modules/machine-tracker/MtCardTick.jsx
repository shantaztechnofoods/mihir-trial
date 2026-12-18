// 2026-12-18 (owner 11:04, MT phone speed item 4) — one Active Builds card with
// its own minute tick (see cardClock.js). Same SafeBoundary as before (name
// "machine-card", label "this machine card"); the card's render callback gets
// this card's `now` and the accept-late check for that `now`, so the card's
// timer chip, timeline pills and "Accept · Late" flip each minute WITHOUT the
// page redrawing every card. `now` is never older than the page clock.
import { useEffect, useState } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { acceptClockFor } from "../../utils/handoverLogic.js";
import { subscribeCardMinute } from "./cardClock.js";

export function useCardMinute(pageNow) {
  const [own, setOwn] = useState(() => pageNow || Date.now());
  useEffect(() => subscribeCardMinute((t) => setOwn(t)), []);
  return Math.max(own, Number(pageNow) || 0);
}

export function MtCardTick({ render, machineLog, pageNow }) {
  const now = useCardMinute(pageNow);
  return <SafeBoundary name="machine-card" label="this machine card" render={() => render(now, acceptClockFor(machineLog, now).acceptLateNow)} />;
}

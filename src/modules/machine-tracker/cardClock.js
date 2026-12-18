// 2026-12-18 (owner 11:04, MT phone speed item 4) — each Active Builds card has
// its own minute tick. Before, the page's 60 s tick re-rendered the whole page
// AND redrew every card in one go every minute. Now the page tick still updates
// the page (counts, Today line, rack), and the cards are told one small group
// at a time (CARDS_PER_TASK per task, each in its own macrotask), so a phone
// never freezes on the minute and a tap in between is answered at once.
// Display only: the same time functions run with the same "now" — at most a
// few tasks (well under a second) after the page tick, and never older than
// the page's own clock (MtCardTick takes the newer of the two).

export const CARD_TICK_MS = 60000;
export const CARDS_PER_TASK = 4;

const subs = new Set();
let timer = null;

// Splits the subscriber list into groups of `per` (pure, unit-tested).
export function tickGroups(list, per = CARDS_PER_TASK) {
  const out = [];
  for (let i = 0; i < list.length; i += Math.max(1, per)) out.push(list.slice(i, i + Math.max(1, per)));
  return out;
}

function fire() {
  const now = Date.now();
  tickGroups([...subs]).forEach((group, i) => {
    setTimeout(() => { for (const cb of group) if (subs.has(cb)) { try { cb(now); } catch { /* one card never stops the others */ } } }, i);
  });
}

// cb(nowMs) every minute; returns the unsubscribe function. One shared
// interval for all cards, stopped when the last card goes away.
export function subscribeCardMinute(cb) {
  subs.add(cb);
  if (!timer) timer = setInterval(fire, CARD_TICK_MS);
  return () => {
    subs.delete(cb);
    if (!subs.size && timer) { clearInterval(timer); timer = null; }
  };
}

export const cardClockSize = () => subs.size;

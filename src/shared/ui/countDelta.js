// motion pack (2026-12-15, item 7) — the live "+1" chip of <Count delta/>.
// Display only. Pure helpers (unit-tested) + one tiny listener that remembers
// when this user last tapped or typed, so a number the user changed themselves
// never shows a chip (the chip is for changes made by someone else).

export const DELTA_SETTLE_MS = 1500;   // no chip in the first 1.5 s after a number appears
export const DELTA_OWN_MS = 1000;      // no chip within 1 s of this user's own tap / key

const isNum = (v) => v !== null && v !== "" && typeof v !== "boolean" && Number.isFinite(Number(v));

// "+1", "+12", "−2" (a real minus sign); "" for no change.
export function deltaChipText(d) {
  const n = Math.round(Number(d) || 0);
  if (!n) return "";
  return n > 0 ? `+${n}` : `−${Math.abs(n)}`;
}

export function shouldShowDelta({ before, after, bornAt = 0, now = 0, lastUserAt = -Infinity, firstChange = false } = {}) {
  if (!isNum(before) || !isNum(after)) return false;
  const d = Number(after) - Number(before);
  if (!d || !Number.isFinite(d)) return false;
  if (now - bornAt < DELTA_SETTLE_MS) return false;          // first data load / count-up intro
  if (firstChange && Number(before) === 0) return false;    // 0 → N is the data arriving, not a live change
  if (now - lastUserAt < DELTA_OWN_MS) return false;        // the user's own optimistic update
  return true;
}

let lastUser = -Infinity;
let installed = false;
export const markUserAction = {
  install() {
    if (installed || typeof document === "undefined") return;
    installed = true;
    const mark = () => { lastUser = Date.now(); };
    document.addEventListener("pointerdown", mark, { capture: true, passive: true });
    document.addEventListener("keydown", mark, { capture: true, passive: true });
  },
  last: () => lastUser,
};

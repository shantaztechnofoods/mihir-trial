// 2026-12-15 (owner-approved item 6, 23:20): the brief "✓ Sent to <Dept>" / "✓ Accepted into <Dept>"
// stamp shown after a SUCCESSFUL Finish & Transfer / Accept. Visual only: nothing here reads or writes
// ERP data. Styles in boardingPass.css (.bp-sent*). Tested by tests/mtBoardingPass.test.mjs.
export const BP_SENT_MS = 1600;

/**
 * Brief "✓ Sent to <Dept>" stamp after a SUCCESSFUL save. Call it only after
 * the existing handler resolved with success (the caller's afterPaint block).
 * Non-modal, pointer-events: none, aria-hidden (the success toast announces it),
 * removed after BP_SENT_MS. Never throws.
 */
export function showPassSent({ text, serial = "", doc } = {}) {
  const d = doc || (typeof document !== "undefined" ? document : null);
  if (!d || !d.body || !text) return false;
  try {
    const root = d.createElement("div");
    root.className = "bp-sent";
    root.setAttribute("aria-hidden", "true");
    root.setAttribute("data-pass-sent", "");
    const card = d.createElement("div"); card.className = "bp-sent-card";
    const tick = d.createElement("b"); tick.className = "bp-sent-tick"; tick.textContent = "✓";
    const t = d.createElement("span"); t.className = "bp-sent-text"; t.textContent = String(text).slice(0, 48);
    card.append(tick, t);
    if (serial) { const s = d.createElement("span"); s.className = "bp-sent-serial"; s.textContent = String(serial).slice(0, 32); card.appendChild(s); }
    root.appendChild(card);
    d.body.appendChild(root);
    setTimeout(() => { try { root.remove(); } catch { /* gone */ } }, BP_SENT_MS);
    return true;
  } catch { return false; }   // decoration must never break an action
}

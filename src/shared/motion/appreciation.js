// Appreciation moment (owner approved 2026-12-06 12:02: a "well done" for the
// worker who just finished his step — Accept, Finish & Transfer, Ready).
// Visual only: nothing here reads or writes ERP data and nothing waits for it.
//
//   appreciate(res, { kind, user, toDepartment, onTime })
//
// * Fires ONLY when `res` is a successful save result (not null, not
//   { success: false }). Callers pass the result they already have, after the
//   save resolved, so a failed save can never show it.
// * < 1.2 s: a medal (Ready) or check badge turns and settles, a light confetti
//   burst, "Great work, <first name>!" + "Sent to Electrical ✓" (+ "On time"
//   when the caller already knows the timer was met).
// * Non-modal: fixed overlay with pointer-events: none, removed after 1.2 s.
// * Reduced motion: the same card, static, no confetti. Cheap phone (wu-lite):
//   no confetti (CSS rule in mtMotion.css / world-ui.css).
// Re-uses the celebrate() confetti from utils/worldMotion.js (one code path).
import { addConfetti, isLiteDevice } from "../../utils/worldMotion.js";
import { prefersReducedMotion } from "./viewTransition.js";
import "./appreciation.css";

export const APPRECIATION_MS = 1200;

/** First word of the user's name ("Ravi Kumar" → "Ravi"); "" when unknown. */
export function firstNameOf(user) {
  const raw = String((user && (user.fullName || user.full_name || user.name || user.username)) || "").trim();
  if (!raw) return "";
  const first = raw.split(/[\s._@-]+/)[0] || "";
  return first ? first.charAt(0).toUpperCase() + first.slice(1) : "";
}

/** Copy for the moment. kind: "transfer" | "accept" | "ready" | "rack". */
export function appreciationCopy({ kind = "transfer", user = null, toDepartment = "", onTime = null } = {}) {
  const name = firstNameOf(user);
  const title = name ? `Great work, ${name}!` : "Great work!";
  const dept = String(toDepartment || "").trim();
  let sub;
  if (kind === "ready") sub = "Machine is Ready ✓";
  else if (kind === "accept") sub = dept ? `Accepted into ${dept} ✓` : "Accepted ✓";
  else if (kind === "rack") sub = "Assembled · back on the rack ✓";
  else sub = dept ? `Sent to ${dept} ✓` : "Sent ✓";
  return { title, sub, onTime: onTime === true, medal: kind === "ready" };
}

/** True when a handler result means the save went through. */
export function isSavedResult(res) {
  return !!res && typeof res === "object" && res.success !== false;
}

const NS = "http://www.w3.org/2000/svg";
function icon(doc, medal) {
  const svg = doc.createElementNS(NS, "svg");
  [["viewBox", "0 0 24 24"], ["fill", "none"], ["stroke", "currentColor"], ["stroke-width", medal ? "2.2" : "2.8"],
    ["stroke-linecap", "round"], ["stroke-linejoin", "round"]].forEach(([k, v]) => svg.setAttribute(k, v));
  const p = doc.createElementNS(NS, "path");
  // medal: a star; badge: a check
  p.setAttribute("d", medal ? "M12 3.6l2.5 5.2 5.7.8-4.1 4 1 5.6L12 16.5l-5.1 2.7 1-5.6-4.1-4 5.7-.8z" : "M5 12.5l4.5 4.5L19 7.5");
  svg.appendChild(p);
  return svg;
}

/**
 * Show the moment. Returns true when shown, false when skipped (failed save,
 * no DOM). Never throws.
 */
export function appreciate(res, opts = {}) {
  if (!isSavedResult(res)) return false;
  const doc = opts.doc || (typeof document !== "undefined" ? document : null);
  if (!doc || !doc.body) return false;
  try {
    const { title, sub, onTime, medal } = appreciationCopy(opts);
    const still = opts.reduced != null ? !!opts.reduced : prefersReducedMotion();
    const root = doc.createElement("div");
    root.className = `wu-appreciate${medal ? " is-medal" : ""}${still ? " is-still" : ""}`;
    root.setAttribute("aria-hidden", "true");          // the success toast already announces it
    root.setAttribute("data-appreciation", opts.kind || "transfer");
    const card = doc.createElement("div"); card.className = "wu-appr-card";
    const coin = doc.createElement("div"); coin.className = "wu-appr-coin";
    coin.appendChild(icon(doc, medal));
    const t = doc.createElement("b"); t.className = "wu-appr-title"; t.textContent = title.slice(0, 40);
    const s = doc.createElement("span"); s.className = "wu-appr-sub"; s.textContent = sub.slice(0, 48);
    card.append(coin, t, s);
    if (onTime) { const c = doc.createElement("i"); c.className = "wu-appr-ontime"; c.textContent = "On time"; card.appendChild(c); }
    root.appendChild(card);
    if (!still && !isLiteDevice()) addConfetti(root, medal ? 22 : 12, { doc, delay: 60, spread: medal ? 150 : 120 });
    doc.body.appendChild(root);
    setTimeout(() => { try { root.remove(); } catch { /* gone */ } }, APPRECIATION_MS);
    return true;
  } catch { return false; }   // decoration must never break an action
}

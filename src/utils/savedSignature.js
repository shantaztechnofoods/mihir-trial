// "Use my saved signature" (owner 2026-12-17 14:04; Accept pad only) — one signature per signed-in
// user, kept on THIS device only (localStorage key erp_saved_sig_<userId>).
//
// Rules:
//   * Only the signed-in user's own saved signature is ever offered: the
//     signature pad asks getActiveSigner(), which the app shell sets from the
//     signed-in user, and reads only that user's key.
//   * Sign-out of that user clears it (onSignerChange); signing in as someone
//     else also drops every other user's saved signature from this device.
//   * Saving is opt-in ("Save my signature" tick, off by default).
//   * What a hand-over stores is unchanged: a saved signature fills the same
//     pad, which produces the same SVG a hand-drawn one does.
//   * The stored SVG is never trusted as markup: it is parsed back into
//     strokes and rebuilt in the pad's own format before it is shown or used.
//
// No database column: users / app_users has no per-user settings column, and
// employee_signatures is written automatically on every Finish (not opt-in).

export const SAVED_SIG_PREFIX = "erp_saved_sig_";
export const SIG_W = 400;
export const SIG_H = 150;
const MAX_LEN = 200000;          // a real signature is a few KB
const MAX_STROKES = 400;

export const savedSigKey = (userId) => SAVED_SIG_PREFIX + String(userId);

const store = (storage) => {
  if (storage) return storage;
  try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; }
};
const validId = (userId) => userId !== null && userId !== undefined && String(userId).trim() !== "";

// Same SVG the signature pad writes (src/shared/ui/SignaturePad.jsx toSvg).
export function strokesToSvg(strokes) {
  const polylines = strokes.map((st) =>
    `<polyline points="${st.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}" />`
  ).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${SIG_W} ${SIG_H}" width="${SIG_W}" height="${SIG_H}" fill="none" stroke="#111" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${polylines}</svg>`;
}

// Parses an SVG written by the pad back into strokes; [] when it is not one.
export function svgToStrokes(svg) {
  if (typeof svg !== "string" || svg.length > MAX_LEN || !svg.startsWith("<svg")) return [];
  const out = [];
  const re = /<polyline points="([0-9.,\s-]*)"\s*\/>/g;
  let m;
  while ((m = re.exec(svg)) && out.length < MAX_STROKES) {
    const pts = [];
    for (const pair of m[1].trim().split(/\s+/)) {
      const [xs, ys] = pair.split(",");
      const x = Number(xs), y = Number(ys);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      pts.push({ x: Math.min(SIG_W, Math.max(0, x)), y: Math.min(SIG_H, Math.max(0, y)) });
    }
    if (pts.length) out.push(pts);
  }
  return out;
}

// The user's saved signature on this device as clean SVG, or null.
export function readSavedSignature(userId, storage) {
  const s = store(storage);
  if (!s || !validId(userId)) return null;
  let raw = null;
  try { raw = s.getItem(savedSigKey(userId)); } catch { return null; }
  if (!raw) return null;
  let svg = raw;
  try { const o = JSON.parse(raw); if (o && typeof o.svg === "string" && String(o.userId) === String(userId)) svg = o.svg; else return null; } catch { return null; }
  const strokes = svgToStrokes(svg);
  return strokes.length ? strokesToSvg(strokes) : null;
}

export function writeSavedSignature(userId, svg, storage) {
  const s = store(storage);
  if (!s || !validId(userId)) return false;
  const strokes = svgToStrokes(svg);
  if (!strokes.length) return false;
  try {
    s.setItem(savedSigKey(userId), JSON.stringify({ userId: String(userId), svg: strokesToSvg(strokes), savedAt: new Date().toISOString() }));
    emit();
    return true;
  } catch { return false; }
}

export function forgetSavedSignature(userId, storage) {
  const s = store(storage);
  if (!s || !validId(userId)) return;
  try { s.removeItem(savedSigKey(userId)); } catch { /* ignore */ }
  emit();
}

// Removes every saved signature on this device except keepUserId's.
export function purgeOtherSavedSignatures(keepUserId, storage) {
  const s = store(storage);
  if (!s) return;
  const keep = validId(keepUserId) ? savedSigKey(keepUserId) : null;
  try {
    const keys = [];
    for (let i = 0; i < s.length; i++) { const k = s.key(i); if (k && k.startsWith(SAVED_SIG_PREFIX) && k !== keep) keys.push(k); }
    keys.forEach((k) => s.removeItem(k));
  } catch { /* ignore */ }
}

// ── The signer: the signed-in user, set by the app shell ──────────────────────
let activeSigner = null;
const listeners = new Set();
function emit() { listeners.forEach((fn) => { try { fn(); } catch { /* ignore */ } }); }
export const subscribeSavedSignature = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const getActiveSigner = () => activeSigner;

// Called by the app shell whenever the signed-in user changes.
// prevUserId → nextUserId: a sign-out (next null) or a user switch clears the
// previous user's saved signature; a sign-in drops anyone else's from this device.
export function onSignerChange(prevUserId, nextUserId, storage) {
  if (validId(prevUserId) && String(prevUserId) !== String(nextUserId ?? "")) forgetSavedSignature(prevUserId, storage);
  activeSigner = validId(nextUserId) ? String(nextUserId) : null;
  if (activeSigner) purgeOtherSavedSignatures(activeSigner, storage);
  emit();
}

// Audit hook: the app shell registers logAudit here (kind: "saved" | "used").
let auditor = null;
export const setSavedSignatureAuditor = (fn) => { auditor = typeof fn === "function" ? fn : null; };
export function auditSavedSignature(kind) {
  if (!auditor || !activeSigner) return;
  try { auditor(kind, activeSigner); } catch { /* audit is best-effort */ }
}

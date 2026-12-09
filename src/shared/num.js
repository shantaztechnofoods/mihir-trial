// SHANTAZ ERP — one way to read a quantity typed into a box (hardening H3, 2026-12-09).
//
// `parseFloat(e.target.value) || 0` let a worker store -5, turned a box cleared
// to retype into 0, and kept float noise like 0.30000000000000004.
// safeQty() is the single reader for typed quantities on screen:
//   * blank (or text that is not a number) stays blank ""  — never 0, never NaN
//   * a negative number becomes `min` (0 by default)       — never below zero
//   * at most `dp` decimals (4 by default, same as roundQty in format.js)
// Pure, no React; unit-tested in tests/hardenH3Helpers.test.mjs.

export function safeQty(raw, { min = 0, dp = 4 } = {}) {
  const t = String(raw ?? "").trim();
  if (t === "") return "";
  const n = Number(t);
  if (!Number.isFinite(n)) return "";
  const f = 10 ** dp;
  const v = Math.max(min, Math.round(n * f) / f);
  return v === 0 ? 0 : v;   // never -0
}

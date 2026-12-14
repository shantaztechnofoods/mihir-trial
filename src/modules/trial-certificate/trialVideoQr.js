// src/modules/trial-certificate/trialVideoQr.js — 2026-12-14 (owner 17:56): the QR code on the Trial
// Certificate that opens the trial video's Drive link. Encoded locally by the pinned library
// qrcode-generator@1.4.4 (MIT, no network at render, works inside the print window's static HTML).
// Pure (tested in node: tests/trialVideo.test.mjs decodes it back with jsQR).
import qrcode from "qrcode-generator";

/** QR modules of `text` (error correction M, smallest version that fits): { size, dark(r, c) } or null. */
export function tvQrMatrix(text) {
  const s = String(text || "");
  if (!s) return null;
  try {
    const q = qrcode(0, "M");
    q.addData(s, "Byte");
    q.make();
    const size = q.getModuleCount();
    return { size, dark: (r, c) => q.isDark(r, c) };
  } catch { return null; }
}

/** One SVG path ("M x y h1v1h-1z" per dark module) and the view size including a 4-module quiet zone. */
export function tvQrSvgPath(text, quiet = 4) {
  const m = tvQrMatrix(text);
  if (!m) return null;
  let d = "";
  for (let r = 0; r < m.size; r++) {
    for (let c = 0; c < m.size; c++) if (m.dark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  }
  return { view: m.size + quiet * 2, d };
}

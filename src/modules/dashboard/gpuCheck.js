// src/modules/dashboard/gpuCheck.js — can this device draw the Dashboard 3D view? (2026-12-06)
// TV sweep: on software WebGL the 3D view hung on "Preparing 3D view…" (light) and
// crashed the tab (dark). A weak factory PC or TV must never crash, so before
// three.js is loaded we probe once per page:
//   * WebGL at all (webgl2 or webgl);
//   * failIfMajorPerformanceCaveat (software / blocklisted GPU → "caveat");
//   * navigator.deviceMemory (GB, Chrome) and navigator.hardwareConcurrency.
// decide3d() turns that into "full" (normal scene), "safe" (DPR 1, no shadows,
// no environment map, no blur behind tags) or "off" (stay on the 2D Line view
// with a short English note). Plain JS, no three.js: it lives with Line3DView.

export const LOAD_TIMEOUT_MS = 8000; // no first 3D frame this long AFTER photos + three.js have loaded → back to Line

export const NOTE_NO_WEBGL = "3D view needs WebGL, which this browser has turned off. Showing Line.";
export const NOTE_TOO_LIGHT = "This device is too light for the 3D view. Showing Line.";
export const NOTE_TIMEOUT = "3D view took too long to start. Showing Line.";
export const NOTE_LOST = "3D view stopped (graphics memory ran out). Showing Line.";

const num = (v) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null);

/** Pure: { webgl, caveat, deviceMemory, cores } → { mode: "full"|"safe"|"off", note } */
export function decide3d({ webgl, caveat = false, deviceMemory = null, cores = null } = {}) {
  const mem = num(deviceMemory), cpu = num(cores);
  if (!webgl) return { mode: "off", note: NOTE_NO_WEBGL };
  if ((mem !== null && mem <= 1) || (cpu !== null && cpu <= 1)) return { mode: "off", note: NOTE_TOO_LIGHT };
  if (caveat && mem !== null && mem <= 2) return { mode: "off", note: NOTE_TOO_LIGHT };
  // Safe scene only for a genuinely weak GPU (software / blocklisted WebGL), the #421
  // intent. A normal 4 GB / 2-core laptop or tablet keeps the full scene (regression-hunt 08 #4).
  if (caveat) return { mode: "safe", note: "" };
  return { mode: "full", note: "" };
}

function tryContext(doc, opts) {
  try {
    const c = doc.createElement("canvas");
    const gl = c.getContext("webgl2", opts) || c.getContext("webgl", opts) || c.getContext("experimental-webgl", opts);
    if (!gl) return false;
    try { const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext(); } catch { /* ignore */ }
    return true;
  } catch { return false; }
}

/** Probe the browser (cached: one pair of throw-away contexts per page). */
let cached = null;
export function probeGpu(win = typeof window !== "undefined" ? window : undefined) {
  if (cached && win === (typeof window !== "undefined" ? window : undefined)) return cached;
  const doc = win && win.document, nav = (win && win.navigator) || {};
  let webgl = false, caveat = false;
  if (doc) {
    const fast = tryContext(doc, { failIfMajorPerformanceCaveat: true });
    webgl = fast || tryContext(doc, undefined);
    caveat = webgl && !fast;
  }
  const res = { webgl, caveat, deviceMemory: num(nav.deviceMemory), cores: num(nav.hardwareConcurrency) };
  if (win && typeof window !== "undefined" && win === window) cached = res;
  return res;
}

/** Probe + decide in one call. */
export function check3d(win) { return decide3d(probeGpu(win)); }

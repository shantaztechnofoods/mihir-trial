// src/shared/ui/inkSmooth.js — smoother signature ink ON SCREEN only (owner 2026-12-17 16:26,
// premium item 3). The pad draws each stroke with quadratic curves through the midpoints of its
// points (midpoint method) and a speed-based line width (slow = thicker, fast = thinner, clamped
// INK_MIN_W..INK_MAX_W). WHAT IS STORED NEVER CHANGES: the points stay {x, y} and SignaturePad's
// toSvg still writes the same <polyline> SVG (guarded by tests/signatureInk.test.mjs), so old
// signatures, PDFs and reports render exactly as before. Pure functions + canvas drawing only.

export const INK_MIN_W = 1.6;
export const INK_MAX_W = 3.2;
export const INK_START_W = 2.4;
const FAST = 2.2;          // canvas px per ms at which the line reaches its thinnest
const EASE = 0.35;         // how quickly the width follows the speed (no sudden jumps)
const FALLBACK_DT = 16;    // ms between points when no time is known (a saved signature)

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// Target width for a speed (canvas px / ms).
export function widthForSpeed(v) {
  const s = Number.isFinite(v) && v > 0 ? v : 0;
  return clamp(INK_MAX_W - (INK_MAX_W - INK_MIN_W) * Math.min(1, s / FAST), INK_MIN_W, INK_MAX_W);
}

// Next width: eased from the previous one toward the speed's width, always clamped.
export function nextInkWidth(prevW, dist, dt) {
  const t = Number.isFinite(dt) && dt > 0 ? dt : FALLBACK_DT;
  const target = widthForSpeed((Number(dist) || 0) / t);
  const p = Number.isFinite(prevW) ? prevW : INK_START_W;
  return clamp(p + (target - p) * EASE, INK_MIN_W, INK_MAX_W);
}

// One width per point. times[i] (ms) when known; otherwise a steady 16 ms is assumed.
export function strokeWidths(pts, times = null) {
  const list = Array.isArray(pts) ? pts : [];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    if (i === 0) { out.push(INK_START_W); continue; }
    const a = list[i - 1], b = list[i];
    const dt = times && Number.isFinite(times[i]) && Number.isFinite(times[i - 1]) ? times[i] - times[i - 1] : FALLBACK_DT;
    out.push(nextInkWidth(out[i - 1], Math.hypot(b.x - a.x, b.y - a.y), dt));
  }
  return out;
}

const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

// Segment i (i >= 1) of a stroke, i.e. the piece that point i completes:
//   i = 1: a straight line from point 0 to the midpoint of 0-1;
//   i >= 2: a quadratic curve from mid(i-2, i-1) to mid(i-1, i), control point i-1.
// The live pad draws exactly these pieces as points arrive, and a repaint draws them all, so a
// committed stroke looks the same as while it was being drawn.
export function drawInkSegment(ctx, pts, widths, i) {
  if (!ctx || !pts || i < 1 || i >= pts.length) return;
  const w = (widths && widths[i]) || INK_START_W;
  ctx.lineWidth = w;
  ctx.beginPath();
  if (i === 1) {
    const m = mid(pts[0], pts[1]);
    ctx.moveTo(pts[0].x, pts[0].y);
    ctx.lineTo(m.x, m.y);
  } else {
    const s = mid(pts[i - 2], pts[i - 1]);
    const e = mid(pts[i - 1], pts[i]);
    ctx.moveTo(s.x, s.y);
    ctx.quadraticCurveTo(pts[i - 1].x, pts[i - 1].y, e.x, e.y);
  }
  ctx.stroke();
}

// The last half-segment, mid(n-2, n-1) → point n-1, drawn when the stroke ends.
export function drawInkTail(ctx, pts, widths) {
  const n = pts ? pts.length : 0;
  if (!ctx || n < 2) return;
  const m = mid(pts[n - 2], pts[n - 1]);
  ctx.lineWidth = (widths && widths[n - 1]) || INK_START_W;
  ctx.beginPath();
  ctx.moveTo(m.x, m.y);
  ctx.lineTo(pts[n - 1].x, pts[n - 1].y);
  ctx.stroke();
}

// A dot for a tap (one point), sized like the start of a stroke.
export function drawInkDot(ctx, pt, w = INK_START_W) {
  if (!ctx || !pt) return;
  ctx.beginPath();
  ctx.arc(pt.x, pt.y, w / 2, 0, Math.PI * 2);
  ctx.fill();
}

// A whole stroke: dot for a tap, else every segment plus the tail.
export function drawInkStroke(ctx, pts, widths = null) {
  if (!ctx || !Array.isArray(pts) || pts.length < 1) return;
  if (pts.length === 1) { drawInkDot(ctx, pts[0]); return; }
  const w = widths && widths.length === pts.length ? widths : strokeWidths(pts);
  for (let i = 1; i < pts.length; i++) drawInkSegment(ctx, pts, w, i);
  drawInkTail(ctx, pts, w);
}

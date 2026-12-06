// src/modules/machine-tracker/machine3dControls.js — rotation rules for the
// Machine "3D view" (owner approved 2026-12-06). Pure maths, no three.js, so it
// is unit-tested (tests/machine3d.test.mjs) and stays out of the 3D chunk's way.
//
// The worker may only turn the model left and right: azimuth is clamped to
// ±90° (180° in total, never a full spin) with a small up/down tilt. There is
// no zoom. On release the model springs gently back to its home view.

export const AZIMUTH_LIMIT = Math.PI / 2;     // ±90°
export const POLAR_HOME = 0.3;                // camera ~17° above the machine
export const POLAR_RANGE = 0.14;              // ±8° of tilt around home
export const POLAR_MIN = POLAR_HOME - POLAR_RANGE;
export const POLAR_MAX = POLAR_HOME + POLAR_RANGE;
export const HOME = Object.freeze({ azimuth: 0, polar: POLAR_HOME });

const num = (v, d) => (typeof v === "number" && Number.isFinite(v) ? v : d);
export const clamp = (v, min, max) => Math.min(max, Math.max(min, num(v, (min + max) / 2)));

// Any rotation → the allowed one (NaN / missing values fall back to home).
export function clampRotation(r) {
  return {
    azimuth: clamp(num(r && r.azimuth, HOME.azimuth), -AZIMUTH_LIMIT, AZIMUTH_LIMIT),
    polar: clamp(num(r && r.polar, HOME.polar), POLAR_MIN, POLAR_MAX),
  };
}

// A drag of dx/dy CSS px on a stage `width` px wide. Dragging across the whole
// stage turns the full 180°; vertical drag only tilts a little. Dragging right
// turns the machine to the right (camera moves left).
export function dragRotation(r, dx, dy, width) {
  const w = Math.max(120, num(width, 360));
  const from = clampRotation(r);
  return clampRotation({
    azimuth: from.azimuth - (num(dx, 0) / w) * Math.PI,
    polar: from.polar + (num(dy, 0) / w) * POLAR_RANGE * 2,
  });
}

// One step of a damped spring from `value` (with `velocity`) toward `target`.
// Slightly under-critically damped so the return is soft with no visible
// overshoot; dt is capped so a slow frame cannot fling the model.
export function springStep(value, velocity, target, dt, { stiffness = 38, damping = 11.5 } = {}) {
  const t = Math.min(0.05, Math.max(0, num(dt, 0)));
  const x = num(value, 0), v = num(velocity, 0), to = num(target, 0);
  const a = -stiffness * (x - to) - damping * v;
  const nv = v + a * t;
  return { value: x + nv * t, velocity: nv };
}

// Advance current → target for both axes and keep the result inside limits.
export function stepRotation(cur, vel, target, dt, opts) {
  const c = clampRotation(cur), g = clampRotation(target);
  const az = springStep(c.azimuth, vel && vel.azimuth, g.azimuth, dt, opts);
  const po = springStep(c.polar, vel && vel.polar, g.polar, dt, opts);
  const next = clampRotation({ azimuth: az.value, polar: po.value });
  // Hitting a limit kills the velocity on that axis (no bounce past ±90°).
  return {
    rotation: next,
    velocity: {
      azimuth: next.azimuth === az.value ? az.velocity : 0,
      polar: next.polar === po.value ? po.velocity : 0,
    },
  };
}

// True once the model is (visually) at rest on its target.
export function isSettled(cur, vel, target, eps = 0.003) {
  const c = clampRotation(cur), g = clampRotation(target);
  return Math.abs(c.azimuth - g.azimuth) < eps && Math.abs(c.polar - g.polar) < eps
    && Math.abs(num(vel && vel.azimuth, 0)) < eps * 4 && Math.abs(num(vel && vel.polar, 0)) < eps * 4;
}

// Keyboard: ← / → turn by 15°, ↑ / ↓ tilt a little, Home resets.
export function keyRotation(r, key) {
  const c = clampRotation(r), s = Math.PI / 12;
  if (key === "ArrowLeft") return clampRotation({ ...c, azimuth: c.azimuth + s });
  if (key === "ArrowRight") return clampRotation({ ...c, azimuth: c.azimuth - s });
  if (key === "ArrowUp") return clampRotation({ ...c, polar: c.polar + POLAR_RANGE / 2 });
  if (key === "ArrowDown") return clampRotation({ ...c, polar: c.polar - POLAR_RANGE / 2 });
  if (key === "Home") return { ...HOME };
  return null;
}

// Device pixel ratio for the canvas: never above 1.5 on phones, 1.75 elsewhere.
export function cappedPixelRatio(dpr, phone) {
  return Math.min(num(dpr, 1) > 0 ? num(dpr, 1) : 1, phone ? 1.5 : 1.75);
}

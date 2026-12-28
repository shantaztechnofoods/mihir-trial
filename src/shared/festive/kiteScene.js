// src/shared/festive/kiteScene.js — premium Uttarayan scene (owner 2026-12-27 20:46 / 21:02: "WORLD BEST THEAM
// CHAHIE LOG IN TIME PAR", "MOTION GRAPHICS KA ACCHE SE ISTEMAL"). Its own lazy chunk, fetched only while the
// kite festival is active (FestiveLayer picks it for theme "kite"); Christmas keeps festiveArt.js untouched.
//
// A Makar Sankranti morning in the login sky band: pre-dawn brightens to sunrise (~1.6 s), the winter sun rises,
// patang kites launch one by one from below the horizon on curved paths while their manja pays out, then fly
// on for ever (drift + sway + an occasional dip, every kite its own phase and speed). Soft clouds drift, far
// birds and a tiny far kite cross now and then; desktop pointer adds a capped parallax by depth. The card gets
// a faint sunlight rim; the greeting's kite flutters once.
// Rules kept: transform / opacity only (silky pass 2026-12-28: no stroke-dashoffset, no CSS filter, no per-frame
// repaint; parallax writes one transform per promoted layer), nothing over the
// logo or the card (everything lives in the measured sky band: festiveArt.js layoutLogin), pointer-events none,
// paused while the tab is hidden, prefers-reduced-motion = the final frame, still, phones fewer kites.
import { paintFestive as basePaint } from "./festiveArt.js";
import "./kiteScene.css";

// Gujarati patang: taller than wide, cross spar high, a bowed kaman, paper sheen, edge tape, a small tassel
// (phumtu) and a long thin manja that fades out. motif: 0 two-tone halves, 1 chand (moon disc), 2 top patch.
// Silky-smooth build (owner 2026-12-28 10:44): three stacked drawings with the same viewBox, so each moving part
// is its own compositor layer and nothing is ever repainted per frame —
//   svg            the kite: a baked two-step soft shadow (no CSS filter), lit left facet, sheen, spars
//   .fx-manja svg  the string: pays out with ONE scaleY from the bridle (no stroke-dashoffset paint)
//   .fx-tail svg   the tassel: flutters with a small rotate from the kite's bottom point
const VB = `viewBox="-30 -4 60 176" aria-hidden="true"`;
const BODY = "M0 0 24 21 0 58-24 21Z";
export function kiteSvg(id, a, b, motif = 0, flip = 0) {
  const s = flip ? 1 : -1;
  const m = motif === 1 ? `<circle cx="0" cy="22" r="8.5" fill="${b}"/><circle cx="0" cy="22" r="8.5" fill="none" stroke="rgba(20,12,6,.25)" stroke-width=".5"/>`
    : motif === 2 ? `<path d="M0 0 24 21H-24Z" fill="${b}"/><path d="M0 58-7 40H7Z" fill="${b}" opacity=".95"/>`
    : `<path d="M0 0 24 21 0 58Z" fill="${b}"/>`;
  return `<svg ${VB}><defs>` +
    `<linearGradient id="${id}s" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient></defs>` +
    `<path d="${BODY}" transform="translate(3.2 6.4)" fill="rgba(8,6,28,.1)"/><path d="${BODY}" transform="translate(1.6 3.4)" fill="rgba(8,6,28,.16)"/>` +
    `<path d="${BODY}" fill="${a}"/>${m}` +
    `<path d="M0 0-24 21 0 58Z" fill="#fff" opacity=".07"/><path d="${BODY}" fill="url(#${id}s)"/>` +
    `<path d="${BODY}" fill="none" stroke="rgba(25,14,6,.38)" stroke-width=".8" stroke-linejoin="round"/>` +
    `<path d="M-23 20.6 0 .9 23 20.6" fill="none" stroke="#FFDCA6" stroke-opacity=".55" stroke-width=".9"/><path d="M0 .6V57.4" stroke="rgba(40,24,10,.55)" stroke-width=".9"/><path d="M-23.4 21Q0 3.5 23.4 21" fill="none" stroke="rgba(40,24,10,.6)" stroke-width="1"/></svg>` +
    `<span class="fx-manja"><svg ${VB}><defs><linearGradient id="${id}m" x2="0" y2="1"><stop offset="0" stop-color="#FFF4E2" stop-opacity=".85"/><stop offset=".46" stop-color="#FFF4E2" stop-opacity="0"/></linearGradient></defs>` +
    `<path d="M0 30C${10 * s} 72 ${32 * s} 106 ${24 * s} 172" fill="none" stroke="url(#${id}m)" stroke-width=".75"/></svg></span>` +
    `<span class="fx-tail"><svg ${VB}><path d="M0 56.5-7.5 70 0 66.5 7.5 70Z" fill="${b}"/><path d="M-1 66.5Q-4.6 71.5-4.2 79M1 66.5Q4.6 71.5 4.2 79" fill="none" stroke="${a}" stroke-width=".9" stroke-linecap="round"/></svg></span>`;
}

// [body, accent, motif, flip, drift s, sway s, dip s, launch x px, depth px]
export const SCENE_KITES = [
  ["#E8731F", "#FFF0D6", 1, 0, 11, 4.2, 17, -70, 22],
  ["#24357F", "#F4B23F", 0, 1, 13, 3.6, 21, 60, 14],
  ["#C8102E", "#FFE0A3", 2, 0, 10, 4.8, 19, -40, 8],
  ["#0E6E57", "#F6E8CE", 1, 1, 12, 3.9, 23, 30, 5],
  ["#6E2A86", "#FFB15A", 0, 0, 14, 4.4, 18, -60, 18],
  ["#D9481F", "#1D2A5E", 2, 1, 12.5, 4.6, 22, 50, 11],
  ["#B8860B", "#FFF3D9", 1, 1, 15, 5.2, 25, -50, 24],
  ["#1F4E8C", "#FFD27A", 2, 0, 13.5, 4.1, 20, 60, 16],
];
// login: k1-k6 in the sky band above the logo and the card (phones show k1-k3), k7-k8 = two large near
// kites in the low band under the logo, left of the card (laptops only; that band hides elsewhere)
export const TOP_KITES = 6;

// entrance choreography (~2 s, cinematic): dawn + sun first, then the kites take off one after another
export const KITE_IN_MS = 380, KITE_STAGGER_MS = 130, KITE_FLIGHT_AT_MS = 3200;
const kite = (p, i, n, launch) => {
  const [a, b, motif, flip, dd, dn, dp, lx, d] = SCENE_KITES[i];
  const svg = kiteSvg(`${p}k${i}`, a, b, motif, flip);
  const inner = `<div class="fx-kite-drift"><div class="fx-kite-dip"><div class="fx-kite-dance">${svg}</div></div></div>`;
  // phases: drift / sway+tail / dip each start at their own point of the loop (never in sync between kites)
  const style = `--dd:${dd}s;--dn:${dn}s;--dp:${dp}s;--dl:-${(i * 2.3).toFixed(1)}s;--dl2:-${(0.4 + i * 1.37).toFixed(2)}s;--dl3:-${((i * 5.3) % dp).toFixed(1)}s;--dt:${(1.3 + (i % 4) * 0.17).toFixed(2)}s;--lx:${lx}px;--lr:${(-lx / 4).toFixed(0)}deg;--d:${d};--in:${(KITE_IN_MS + i * KITE_STAGGER_MS)}ms`;
  return launch
    ? `<div class="fx-kite k${i + 1}" style="${style}"><div class="fx-kl"><div class="fx-kly"><div class="fx-kp" data-d="${d}">${inner}</div></div></div></div>`
    : `<div class="fx-kite k${i + 1}" style="${style}">${inner}</div>`;
};
const kites = (p, n, launch, from = 0) => Array.from({ length: n }, (_, i) => kite(p, from + i, n, launch)).join("");

// the sun's glow is baked into the drawing (a soft radial disc) instead of a CSS drop-shadow filter
const SUN = (p) => `<svg viewBox="-60 -60 120 120"><defs><radialGradient id="${p}sg"><stop offset=".45" stop-color="#FFD58A" stop-opacity=".62"/><stop offset=".7" stop-color="#FFC070" stop-opacity=".22"/><stop offset="1" stop-color="#FFB060" stop-opacity="0"/></radialGradient><radialGradient id="${p}sf" cx=".42" cy=".38"><stop offset="0" stop-color="#FFF8E4"/><stop offset=".55" stop-color="#FFD98A"/><stop offset="1" stop-color="#F49A3A"/></radialGradient></defs><circle r="34" fill="url(#${p}sg)"/><circle r="20" fill="url(#${p}sf)"/></svg>`;
const BIRDS = `<svg viewBox="0 0 60 20"><g fill="none" stroke="rgba(28,24,58,.6)" stroke-width="1.1" stroke-linecap="round"><path d="M2 8Q6 4 9 8Q12 4 16 8"/><path d="M24 14Q27 11 29.5 14Q32 11 35 14"/><path d="M42 5Q45 2 47.5 5Q50 2 53 5"/></g></svg>`;
const ICON = `<svg width="14" height="18" viewBox="-8 -1 16 22" aria-hidden="true"><path d="M0 0 7 6 0 16-7 6Z" fill="#F28C28"/><path d="M0 0 7 6 0 16Z" fill="#C8102E"/><path d="M0 .3V15.7M-6.6 6Q0 1.5 6.6 6" stroke="rgba(40,20,0,.55)" stroke-width=".7" fill="none"/><path d="M0 15.5-2.4 20 0 19 2.4 20Z" fill="#FFD27A"/></svg>`;
const greet = (fest) => (fest.greeting ? `<span class="fx-greet"><span class="shine"></span>${ICON}<span>${fest.greeting}</span></span>` : "");
const layer = (d, html) => `<div class="fx-k-layer" data-d="${d}">${html}</div>`;

export function kiteMarkup(place, fest) {
  const p = `fk${place}`;
  if (place === "card") return `<i class="fx-bloom"></i>` + greet(fest);
  if (place === "login") {
    // the pre-dawn veil is the sky's sibling (its own opacity layer, fade baked into its gradient), not a child of
    // the masked sky: an opacity animation inside a mask re-rastered the whole sky every frame
    return `<div class="fx-sky fx-k-sky"></div><i class="fx-k-predawn"></i><div class="fx-band fx-band--top">` +
      layer(3, `<div class="fx-orb"><i class="fx-halo"></i>${SUN(p)}</div>`) +
      layer(4, `<i class="fx-cloud c1"></i><i class="fx-cloud c2"></i><i class="fx-cloud c3"></i>`) +
      layer(5, `<div class="fx-birds">${BIRDS}</div><div class="fx-far"><div class="fx-far-x">${kiteSvg(`${p}far`, "#E8731F", "#24357F", 0, 0)}</div></div>`) +
      kites(p, TOP_KITES, true) + `</div>` +
      `<div class="fx-band fx-band--low fx-k-low">${kites(p, SCENE_KITES.length - TOP_KITES, true, TOP_KITES)}</div>`;
  }
  // dash: the same patang drawing in the header's free middle (3 kites, no launch)
  return `<div class="fx-line"></div><div class="fx-zone"><div class="fx-sky"></div>${kites(p, 3, false)}${greet(fest)}</div>`;
}

// Hold the entrance while the 3D logo compiles (same reason as the Christmas sleigh: a busy compositor would
// freeze a moving scene), at most 6 s; a key or tap releases it at once.
export const KITE_HOLD_CAP_MS = 6000;
// Parallax: pointer offset from the centre, each axis capped at ±0.5 → at most depth × 0.5 px (≤ 11 px).
export const PARALLAX_EASE = 0.075;   // share of the remaining distance per 60 Hz frame (soft, no lag spikes)
export const parallaxOffset = (x, y, w, h) => {
  const c = (v) => Math.max(-0.5, Math.min(0.5, v));
  return [c((Number(x) || 0) / (w || 1) - 0.5), c((Number(y) || 0) / (h || 1) - 0.5)];
};

function sceneMotion(host) {
  const mm = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  const reduce = mm("(prefers-reduced-motion: reduce)");
  let mo = null, cap = 0, flightT = 0, settleT = 0, raf = 0, released = false;
  const root = host.closest("[data-login-screen]");
  const ready = () => {
    if (!root || root.getAttribute("data-logo3d") === "started") return true;
    const po = root.querySelector(".lg-poster");
    return !po || po.getAttribute("data-hero") !== "webgl";
  };
  const go = () => {
    if (released) return; released = true;
    if (mo) mo.disconnect(); clearTimeout(cap); clearTimeout(settleT);
    host.classList.remove("fx-k-hold"); host.dataset.fxKites = "launch";
    flightT = setTimeout(() => { host.dataset.fxKites = "flight"; }, KITE_FLIGHT_AT_MS);
  };
  if (reduce) { released = true; host.dataset.fxKites = "flight"; }
  else if (ready()) go();
  else {
    host.classList.add("fx-k-hold"); host.dataset.fxKites = "hold";
    if (typeof MutationObserver === "function" && root) {
      // the short settle wait is a tracked timer: cleared on unmount (watcher note 2026-12-28)
      mo = new MutationObserver(() => { if (ready()) { mo.disconnect(); clearTimeout(settleT); settleT = setTimeout(go, 250); } });
      mo.observe(root, { attributes: true, subtree: true, attributeFilter: ["data-logo3d", "data-hero"] });
    }
    cap = setTimeout(go, KITE_HOLD_CAP_MS);
  }
  const onAct = () => go();
  document.addEventListener("keydown", onAct, true); document.addEventListener("pointerdown", onAct, true);

  // depth parallax: desktop mouse only. One rAF loop eases (frame-rate independent lerp) toward the pointer and
  // writes ONE transform per layer (no inherited CSS variable, so no style recalc of the whole scene, no
  // repaint: the layers are promoted while parallax is on). It stops as soon as it has caught up, and
  // never runs while the tab is hidden.
  let onMove = null;
  if (!reduce && mm("(hover: hover) and (pointer: fine)")) {
    const els = [...host.querySelectorAll(".fx-k-layer, .fx-kp")].map((el) => [el, Number(el.dataset.d) || 0]);
    host.classList.add("fx-k-px");
    let tx = 0, ty = 0, x = 0, y = 0, last = 0;
    const tick = (now) => {
      raf = 0; if (document.hidden) { last = 0; return; }
      const dt = last ? Math.min(64, now - last) : 16.7; last = now;
      const k = 1 - Math.pow(1 - PARALLAX_EASE, dt / 16.7);
      x += (tx - x) * k; y += (ty - y) * k;
      const done = Math.abs(tx - x) < 0.0015 && Math.abs(ty - y) < 0.0015;
      if (done) { x = tx; y = ty; }
      for (const [el, d] of els) el.style.transform = `translate3d(${(x * d).toFixed(2)}px,${(y * d * 0.6).toFixed(2)}px,0)`;
      if (done) last = 0; else raf = requestAnimationFrame(tick);
    };
    onMove = (e) => { [tx, ty] = parallaxOffset(e.clientX, e.clientY, window.innerWidth, window.innerHeight); if (!raf) raf = requestAnimationFrame(tick); };
    window.addEventListener("pointermove", onMove, { passive: true });
  }
  return () => {
    if (mo) mo.disconnect(); clearTimeout(cap); clearTimeout(flightT); clearTimeout(settleT); if (raf) cancelAnimationFrame(raf);
    document.removeEventListener("keydown", onAct, true); document.removeEventListener("pointerdown", onAct, true);
    if (onMove) window.removeEventListener("pointermove", onMove);
  };
}

export function paintFestive(host, place, fest) {
  if (!fest || fest.theme !== "kite") return basePaint(host, place, fest);
  const dispose = basePaint(host, place, fest, { markup: kiteMarkup });
  const stop = place === "login" && host ? sceneMotion(host) : null;
  return () => { if (stop) stop(); dispose(); };
}

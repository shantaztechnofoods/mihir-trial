// src/shared/festive/kiteScene.js — premium Uttarayan scene (owner 2026-12-27 20:46 / 21:02: "WORLD BEST THEAM
// CHAHIE LOG IN TIME PAR", "MOTION GRAPHICS KA ACCHE SE ISTEMAL"). Its own lazy chunk, fetched only while the
// kite festival is active (FestiveLayer picks it for theme "kite"); Christmas keeps festiveArt.js untouched.
//
// A Makar Sankranti morning in the login sky band: pre-dawn brightens to sunrise (~1.6 s), the winter sun rises,
// patang kites launch one by one from below the horizon on curved paths while their manja pays out, then fly
// on for ever (drift + sway + an occasional dip, every kite its own phase and speed). Soft clouds drift, far
// birds and a tiny far kite cross now and then; desktop pointer adds a capped parallax by depth. The card gets
// a faint sunlight rim; the greeting's kite flutters once.
// Rules kept: transform / opacity only (the manja draw-in is one short stroke-dashoffset pass), nothing over the
// logo or the card (everything lives in the measured sky band: festiveArt.js layoutLogin), pointer-events none,
// paused while the tab is hidden, prefers-reduced-motion = the final frame, still, phones fewer kites.
import { paintFestive as basePaint } from "./festiveArt.js";
import "./kiteScene.css";

// Gujarati patang: taller than wide, cross spar high, a bowed kaman, paper sheen, edge tape, a small tassel
// (phumtu) and a long thin manja that fades out. motif: 0 two-tone halves, 1 chand (moon disc), 2 top patch.
export function kiteSvg(id, a, b, motif = 0, flip = 0) {
  const s = flip ? 1 : -1;
  const m = motif === 1 ? `<circle cx="0" cy="22" r="8.5" fill="${b}"/><circle cx="0" cy="22" r="8.5" fill="none" stroke="rgba(20,12,6,.25)" stroke-width=".5"/>`
    : motif === 2 ? `<path d="M0 0 24 21H-24Z" fill="${b}"/><path d="M0 58-7 40H7Z" fill="${b}" opacity=".95"/>`
    : `<path d="M0 0 24 21 0 58Z" fill="${b}"/>`;
  return `<svg viewBox="-30 -4 60 176" aria-hidden="true"><defs>` +
    `<linearGradient id="${id}m" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFF4E2" stop-opacity=".85"/><stop offset=".46" stop-color="#FFF4E2" stop-opacity="0"/></linearGradient>` +
    `<linearGradient id="${id}s" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".38"/><stop offset=".5" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".16"/></linearGradient></defs>` +
    `<path class="fx-manja" pathLength="1" d="M0 30C${10 * s} 72 ${32 * s} 106 ${24 * s} 172" fill="none" stroke="url(#${id}m)" stroke-width=".75"/>` +
    `<path d="M0 0 24 21 0 58-24 21Z" fill="${a}"/>${m}` +
    `<path d="M0 0 24 21 0 58-24 21Z" fill="url(#${id}s)"/>` +
    `<path d="M0 0 24 21 0 58-24 21Z" fill="none" stroke="rgba(25,14,6,.38)" stroke-width=".8" stroke-linejoin="round"/>` +
    `<path d="M0 .6V57.4" stroke="rgba(40,24,10,.55)" stroke-width=".9"/><path d="M-23.4 21Q0 3.5 23.4 21" fill="none" stroke="rgba(40,24,10,.6)" stroke-width="1"/>` +
    `<path d="M0 56.5-7.5 70 0 66.5 7.5 70Z" fill="${b}"/><path d="M-1 66.5-4 77M1 66.5 4 77" stroke="${a}" stroke-width=".9" stroke-linecap="round"/></svg>`;
}

// [body, accent, motif, flip, drift s, sway s, dip s, launch x px, depth px]
export const SCENE_KITES = [
  ["#E8731F", "#FFF0D6", 1, 0, "11s", "4.2s", "17s", -70, 22],
  ["#24357F", "#F4B23F", 0, 1, "13s", "3.6s", "21s", 60, 14],
  ["#C8102E", "#FFE0A3", 2, 0, "10s", "4.8s", "19s", -40, 8],
  ["#0E6E57", "#F6E8CE", 1, 1, "12s", "3.9s", "23s", 30, 5],
  ["#6E2A86", "#FFB15A", 0, 0, "14s", "4.4s", "18s", -60, 18],
  ["#D9481F", "#1D2A5E", 2, 1, "12.5s", "4.6s", "22s", 50, 11],
  ["#B8860B", "#FFF3D9", 1, 1, "15s", "5.2s", "25s", -50, 24],
  ["#1F4E8C", "#FFD27A", 2, 0, "13.5s", "4.1s", "20s", 60, 16],
];
// login: k1-k6 in the sky band above the logo and the card (phones show k1-k3), k7-k8 = two large near
// kites in the low band under the logo, left of the card (laptops only; that band hides elsewhere)
export const TOP_KITES = 6;

const kite = (p, i, n, launch) => {
  const [a, b, motif, flip, dd, dn, dp, lx, d] = SCENE_KITES[i];
  const svg = kiteSvg(`${p}k${i}`, a, b, motif, flip);
  const inner = `<div class="fx-kite-drift"><div class="fx-kite-dip"><div class="fx-kite-dance">${svg}</div></div></div>`;
  const style = `--dd:${dd};--dn:${dn};--dp:${dp};--dl:-${(i * 2.3).toFixed(1)}s;--lx:${lx}px;--lr:${(-lx / 4).toFixed(0)}deg;--d:${d};--in:${(500 + i * 190)}ms`;
  return launch
    ? `<div class="fx-kite k${i + 1}" style="${style}"><div class="fx-kl"><div class="fx-kly"><div class="fx-kp">${inner}</div></div></div></div>`
    : `<div class="fx-kite k${i + 1}" style="${style}">${inner}</div>`;
};
const kites = (p, n, launch, from = 0) => Array.from({ length: n }, (_, i) => kite(p, from + i, n, launch)).join("");

const SUN = (p) => `<svg viewBox="-60 -60 120 120"><defs><radialGradient id="${p}sf" cx=".42" cy=".38"><stop offset="0" stop-color="#FFF8E4"/><stop offset=".55" stop-color="#FFD98A"/><stop offset="1" stop-color="#F49A3A"/></radialGradient></defs><circle r="20" fill="url(#${p}sf)"/></svg>`;
const BIRDS = `<svg viewBox="0 0 60 20"><g fill="none" stroke="rgba(28,24,58,.6)" stroke-width="1.1" stroke-linecap="round"><path d="M2 8Q6 4 9 8Q12 4 16 8"/><path d="M24 14Q27 11 29.5 14Q32 11 35 14"/><path d="M42 5Q45 2 47.5 5Q50 2 53 5"/></g></svg>`;
const ICON = `<svg width="14" height="18" viewBox="-8 -1 16 22" aria-hidden="true"><path d="M0 0 7 6 0 16-7 6Z" fill="#F28C28"/><path d="M0 0 7 6 0 16Z" fill="#C8102E"/><path d="M0 .3V15.7M-6.6 6Q0 1.5 6.6 6" stroke="rgba(40,20,0,.55)" stroke-width=".7" fill="none"/><path d="M0 15.5-2.4 20 0 19 2.4 20Z" fill="#FFD27A"/></svg>`;
const greet = (fest) => (fest.greeting ? `<span class="fx-greet"><span class="shine"></span>${ICON}<span>${fest.greeting}</span></span>` : "");
const layer = (d, html) => `<div class="fx-k-layer" style="--d:${d}">${html}</div>`;

export function kiteMarkup(place, fest) {
  const p = `fk${place}`;
  if (place === "card") return `<i class="fx-bloom"></i>` + greet(fest);
  if (place === "login") {
    return `<div class="fx-sky fx-k-sky"><i class="fx-k-predawn"></i></div><div class="fx-band fx-band--top">` +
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
export const parallaxOffset = (x, y, w, h) => {
  const c = (v) => Math.max(-0.5, Math.min(0.5, v));
  return [c((Number(x) || 0) / (w || 1) - 0.5), c((Number(y) || 0) / (h || 1) - 0.5)];
};

function sceneMotion(host) {
  const mm = (q) => !!(window.matchMedia && window.matchMedia(q).matches);
  const reduce = mm("(prefers-reduced-motion: reduce)");
  let mo = null, cap = 0, flightT = 0, raf = 0, released = false;
  const root = host.closest("[data-login-screen]");
  const ready = () => {
    if (!root || root.getAttribute("data-logo3d") === "started") return true;
    const po = root.querySelector(".lg-poster");
    return !po || po.getAttribute("data-hero") !== "webgl";
  };
  const go = () => {
    if (released) return; released = true;
    if (mo) mo.disconnect(); clearTimeout(cap);
    host.classList.remove("fx-k-hold"); host.dataset.fxKites = "launch";
    flightT = setTimeout(() => { host.dataset.fxKites = "flight"; }, 3400);
  };
  if (reduce) { released = true; host.dataset.fxKites = "flight"; }
  else if (ready()) go();
  else {
    host.classList.add("fx-k-hold"); host.dataset.fxKites = "hold";
    if (typeof MutationObserver === "function" && root) {
      mo = new MutationObserver(() => { if (ready()) { mo.disconnect(); setTimeout(go, 250); } });
      mo.observe(root, { attributes: true, subtree: true, attributeFilter: ["data-logo3d", "data-hero"] });
    }
    cap = setTimeout(go, KITE_HOLD_CAP_MS);
  }
  const onAct = () => go();
  document.addEventListener("keydown", onAct, true); document.addEventListener("pointerdown", onAct, true);

  // depth parallax: desktop mouse only, eased in one rAF loop that stops when it has caught up
  let onMove = null;
  if (!reduce && mm("(hover: hover) and (pointer: fine)")) {
    let tx = 0, ty = 0, x = 0, y = 0;
    const tick = () => {
      raf = 0; if (document.hidden) return;
      x += (tx - x) * 0.08; y += (ty - y) * 0.08;
      if (Math.abs(tx - x) < 0.002 && Math.abs(ty - y) < 0.002) { x = tx; y = ty; }
      host.style.setProperty("--mx", x.toFixed(3)); host.style.setProperty("--my", y.toFixed(3));
      if (x !== tx || y !== ty) raf = requestAnimationFrame(tick);
    };
    onMove = (e) => { [tx, ty] = parallaxOffset(e.clientX, e.clientY, window.innerWidth, window.innerHeight); if (!raf) raf = requestAnimationFrame(tick); };
    window.addEventListener("pointermove", onMove, { passive: true });
  }
  return () => {
    if (mo) mo.disconnect(); clearTimeout(cap); clearTimeout(flightT); if (raf) cancelAnimationFrame(raf);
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

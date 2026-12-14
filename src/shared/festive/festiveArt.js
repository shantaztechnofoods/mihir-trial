// src/shared/festive/festiveArt.js — festival artwork (lazy chunk; owner 2026-12-10).
// Our own inline SVG (no outside assets): moon, falling snow, a sleigh with reindeer, gift
// boxes with red bows, a snow rim — and for Uttarayan a winter sun and patang kites on fading
// strings. paintFestive(host, place, fest) fills the host and returns dispose().
import "./festive.css";

const deer = (x, y, c) => `<g transform="translate(${x} ${y})" fill="${c}" stroke="${c}" stroke-linecap="round" stroke-linejoin="round"><path stroke="none" d="M-13 0C-13-5-6-7 2-6.5 7-6.2 10-5 12-3.5L16-10C17-12 19.5-13.5 22-13.2L25.5-12.6C26.4-12.4 26.3-11.2 25.4-11L22-10.4 18-2.5C16 2 12 4.5 6 4.8-2 5.2-13 5-13 0Z"/><g fill="none" stroke-width="1.15"><path d="M19.5-13 16.5-20.5M17.6-17.8 14.2-18.6M18.8-13.4 21-21M20.2-17.6 23.6-19"/><path stroke-width="1.7" d="M9 3 15.5 7.5 21 6.2M7 3.6 12.5 10"/><path stroke-width="1.7" d="M-10 2.4-17.5 6-23.5 4.6M-8.5 3.4-15 9.6"/><path stroke-width="1.4" d="M-12.6-1.5-16-4"/></g></g>`;

const ART = {
  moon: (p) => `<svg viewBox="-60 -60 120 120"><defs><radialGradient id="${p}mh"><stop offset="0" stop-color="#DCE6FF" stop-opacity=".42"/><stop offset=".45" stop-color="#B9C9F0" stop-opacity=".12"/><stop offset="1" stop-color="#B9C9F0" stop-opacity="0"/></radialGradient><radialGradient id="${p}mf" cx=".38" cy=".36"><stop offset="0" stop-color="#FFFBEE"/><stop offset=".7" stop-color="#EFEAD9"/><stop offset="1" stop-color="#D5D3C6"/></radialGradient></defs><circle r="17" fill="url(#${p}mf)"/><g fill="#C9C4B2" opacity=".35"><circle cx="-5" cy="-4" r="3.2"/><circle cx="6" cy="5" r="2.2"/><circle cx="-2" cy="8" r="1.5"/><circle cx="7" cy="-7" r="1.2"/></g></svg>`,
  sun: (p) => `<svg viewBox="-60 -60 120 120"><defs><radialGradient id="${p}sh"><stop offset="0" stop-color="#FFC56B" stop-opacity=".55"/><stop offset=".5" stop-color="#FF9933" stop-opacity=".14"/><stop offset="1" stop-color="#FF9933" stop-opacity="0"/></radialGradient><radialGradient id="${p}sf" cx=".4" cy=".38"><stop offset="0" stop-color="#FFF4D6"/><stop offset=".6" stop-color="#FFD27A"/><stop offset="1" stop-color="#F5A23C"/></radialGradient></defs><circle r="16" fill="url(#${p}sf)"/></svg>`,
  sleigh: (c, p = "s") => `<svg viewBox="-70 -40 300 80"><g fill="#F6E3B0" opacity=".8"><circle class="spark" cx="-58" cy="22" r="1.3"/><circle class="spark" cx="-44" cy="14" r="1.8"/><circle class="spark" cx="-30" cy="20" r="1.1"/><circle class="spark" cx="-18" cy="11" r="1.5"/><circle class="spark" cx="-50" cy="6" r="1"/><circle class="spark" cx="-64" cy="12" r="1.2"/></g><g fill="${c}" stroke="${c}" stroke-linecap="round" stroke-linejoin="round"><path fill="none" stroke-width="1.3" d="M-8 26H50C58 26 62 21 59 16"/><path fill="none" stroke-width="1" d="M6 26 8 19M38 26 36 19"/><path stroke="none" d="M-10 8C-11 15-5 20 4 20H40C48 20 53 15 55 6L58-2C58.6-4 56-5 55-3L49 6H2C-2 6-6 4-7 0-7.5-2-10.5-2-10.4 0Z"/><ellipse stroke="none" cx="4" cy="1" rx="9" ry="8"/><path stroke="none" d="M22 6C20-4 26-9 33-8 38-7 40-2 39 6Z"/><circle stroke="none" cx="32" cy="-12" r="4.6"/><path fill="none" stroke-width=".9" opacity=".75" d="M38-4C60-10 78-6 98-8M98-8C120-10 140-12 162-12"/></g><path fill="#D8283A" d="M28.5-14.5C29-20 34-23 39.5-21 38-19 37.5-17.5 37.4-15.6Z"/><circle cx="40.6" cy="-21.2" r="1.8" fill="#FFF7E8"/>${deer(110, -6, c)}${deer(166, -14, c)}</svg>`,
  gifts: (p) => `<svg viewBox="0 0 150 80"><defs><linearGradient id="${p}gA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22325A"/><stop offset="1" stop-color="#141E38"/></linearGradient><linearGradient id="${p}gB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F4ECDD"/><stop offset="1" stop-color="#DCD1BD"/></linearGradient><linearGradient id="${p}gC" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C8102E"/><stop offset="1" stop-color="#8E0B21"/></linearGradient><radialGradient id="${p}gS"><stop offset="0" stop-opacity=".55"/><stop offset="1" stop-opacity="0"/></radialGradient></defs><ellipse cx="75" cy="77" rx="72" ry="4" fill="url(#${p}gS)"/><rect x="6" y="30" width="54" height="46" rx="3" fill="url(#${p}gA)"/><rect x="29" y="30" width="8" height="46" fill="#C8102E"/><rect x="6" y="31" width="54" height="7" fill="#C8102E" opacity=".9"/><path d="M33 30C24 18 12 22 17 28 20 31 28 31 33 30ZM33 30C42 18 54 22 49 28 46 31 38 31 33 30Z" fill="#E0213F"/><circle cx="33" cy="29.5" r="3.4" fill="#A90E28"/><rect x="64" y="46" width="42" height="30" rx="3" fill="url(#${p}gB)"/><rect x="82" y="46" width="7" height="30" fill="#C8102E"/><rect x="64" y="55" width="42" height="6" fill="#C8102E"/><path d="M85.5 46C79 37 70 40 73.5 45 76 47.5 81 47 85.5 46ZM85.5 46C92 37 101 40 97.5 45 95 47.5 90 47 85.5 46Z" fill="#E0213F"/><circle cx="85.5" cy="45.6" r="2.8" fill="#A90E28"/><rect x="110" y="56" width="32" height="20" rx="2.5" fill="url(#${p}gC)"/><rect x="123" y="56" width="6" height="20" fill="#E7C27D"/><path d="M126 56C121 50 114 52 117 55.5 119 57 123 56.8 126 56ZM126 56C131 50 138 52 135 55.5 133 57 129 56.8 126 56Z" fill="#F1D08F"/><circle cx="126" cy="55.7" r="2" fill="#C99A45"/><path fill="#fff" opacity=".9" d="M6 33C14 29 22 31 30 30H36C44 31 52 29 60 33V31C52 27 44 29 36 28.5H30C22 29 14 27 6 31Z"/></svg>`,
  kite: (p, i, a, b, flip) => { const s = flip ? 1 : -1; return `<svg viewBox="-30 -6 60 150"><defs><linearGradient id="${p}k${i}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F3E6CF" stop-opacity=".8"/><stop offset="1" stop-color="#F3E6CF" stop-opacity="0"/></linearGradient></defs><path d="M0 34C${16 * s} 70 ${30 * s} 100 ${26 * s} 144" fill="none" stroke="url(#${p}k${i})" stroke-width="1.1"/><path d="M0 0 26 26 0 54-26 26Z" fill="${a}"/><path d="M0 0 26 26H0Z" fill="${b}"/><path d="M0 26H-26L0 54Z" fill="${b}" opacity=".92"/><path d="M0 0 26 26 0 54-26 26Z" fill="none" stroke="rgba(0,0,0,.25)" stroke-width=".8"/><path d="M0 1V53" stroke="rgba(30,20,10,.45)"/><path d="M-25 26Q0 12 25 26" fill="none" stroke="rgba(30,20,10,.45)"/><path d="M0 53-6 63H6Z" fill="${b}"/></svg>`; },
  cap: (p) => `<svg viewBox="0 0 400 16" preserveAspectRatio="none"><defs><linearGradient id="${p}cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff"/><stop offset="1" stop-color="#E4EBF5"/></linearGradient></defs><path fill="url(#${p}cg)" d="M0 0H400V5C392 7 386 6 380 8 372 11 366 7 358 8 350 9 346 13 338 11 330 9 324 7 314 8 304 9 300 6 290 7 280 8 276 12 266 10 256 8 250 6 240 7 230 8 226 11 214 10 202 9 196 6 186 7 176 8 170 13 160 11 150 9 144 6 132 7 120 8 116 11 104 10 92 9 88 6 78 7 68 8 62 12 52 10 42 8 36 6 26 7 16 8 10 10 0 8Z"/><path fill="#F2F6FB" d="M166 10.5C167 13 168 15 169 15 170 15 170.5 13 171 10.8ZM60 9.6C61 12 61.6 13.6 62.5 13.6 63.4 13.6 63.8 12 64.2 9.8ZM300 7.6C301 10.5 301.8 12.6 302.8 12.6 303.8 12.6 304.2 10.5 304.6 7.8Z"/></svg>`,
  icon: {
    star: `<svg width="14" height="14" viewBox="-7 -7 14 14"><path d="M0-6.5 1.5-1.5 6.5 0 1.5 1.5 0 6.5-1.5 1.5-6.5 0-1.5-1.5Z" fill="currentColor"/></svg>`,
    spark: `<svg width="14" height="14" viewBox="-7 -7 14 14"><path d="M0-6.5 1.2-1.2 6.5 0 1.2 1.2 0 6.5-1.2 1.2-6.5 0-1.2-1.2Z" fill="currentColor"/><circle cx="5" cy="-5" r="1" fill="currentColor"/><circle cx="-5" cy="4.6" r=".8" fill="currentColor"/></svg>`,
    kite: `<svg width="14" height="16" viewBox="-8 -1 16 19"><path d="M0 0 7 7 0 14-7 7Z" fill="#FF9933"/><path d="M0 0 7 7H0Z" fill="#3B3FB6"/><path d="M0 14-2 17H2Z" fill="#3B3FB6"/></svg>`,
    flag: `<svg width="16" height="11" viewBox="0 0 18 12"><path fill="#FF671F" d="M0 0h18v4H0z"/><path fill="#fff" d="M0 4h18v4H0z"/><path fill="#046A38" d="M0 8h18v4H0z"/><circle cx="9" cy="6" r="1.4" fill="none" stroke="#06038D" stroke-width=".6"/></svg>`,
  },
};

const KITES = [["#FF9933", "#FFF3E0", 0, "11s", "4.2s"], ["#3B3FB6", "#FF9933", 1, "13s", "3.6s"], ["#138808", "#F4F1E6", 0, "10s", "4.8s"], ["#C8102E", "#FFD27A", 1, "12s", "3.9s"], ["#FF9933", "#3B3FB6", 0, "14s", "4.4s"]];

// Snow = two tiled layers (far + near) that each slide by exactly one tile: 2 nodes, transform only.
const snow = () => `<div class="fx-snow fx-snow--far"></div><div class="fx-snow fx-snow--near"></div>`;
// A few stars that twinkle softly in the login sky (1 node, opacity only).
const stars = () => `<div class="fx-stars"></div>`;
const kites = (p, n) => KITES.slice(0, n).map(([a, b, flip, dd, dn], i) =>
  `<div class="fx-kite k${i + 1}" style="--dd:${dd};--dn:${dn};--dl:-${(i * 1.7).toFixed(1)}s;--in:${300 + i * 140}ms"><div class="fx-kite-drift"><div class="fx-kite-dance">${ART.kite(p, i, a, b, flip)}</div></div></div>`).join("");
const greet = (fest) => (fest.greeting ? `<span class="fx-greet"><span class="shine"></span>${ART.icon[fest.icon] || ""}<span>${fest.greeting}</span></span>` : "");
const sleigh = (col) => `<div class="fx-sleigh"><div class="fx-sleigh-arc">${ART.sleigh(col)}</div></div>`;

export function festiveMarkup(place, fest, dark = false) {
  const p = `fx${place}`, xmas = fest.theme === "xmas";
  if (place === "card") return (xmas ? `<div class="fx-cap">${ART.cap(p)}</div>` : "") + greet(fest);
  if (place === "login") {
    // Everything that moves lives in the sky band ABOVE the logo and the card (its height is measured
    // from their rects, layoutLogin), and on laptops a low band under the logo, left of the card.
    return `<div class="fx-sky"></div><div class="fx-band fx-band--top"><div class="fx-orb"><i class="fx-halo"></i>${xmas ? ART.moon(p) : ART.sun(p)}</div>` +
      (xmas ? stars() + snow() + sleigh("#EBD9A8") : kites(p, fest.highlight ? 5 : 3)) + `</div>` +
      (xmas ? `<div class="fx-band fx-band--low">${snow()}</div><div class="fx-gifts">${ART.gifts(p)}</div>` : "");
  }
  // dash: a rim on the header card + a small scene in the header's free middle
  return (xmas ? `<div class="fx-cap">${ART.cap(p)}</div>` : `<div class="fx-line"></div>`) +
    `<div class="fx-zone"><div class="fx-sky"></div>` +
    (xmas ? `<div class="fx-orb"><i class="fx-halo"></i>${ART.moon(p)}</div>${snow()}${sleigh(dark ? "#C9D6DE" : "#3C5468")}` : kites(p, 3)) +
    `${greet(fest)}</div>`;
}

// Login: measure the logo (the poster: the 3D logo's exact place and size) and the sign-in card, and
// size the bands so nothing animated ever overlaps either. Runs on paint and on resize only.
const GAP = 12;
export function loginBands(host, logo, card) {
  const top = Math.max(0, Math.min(logo.top, card.top) - host.top - GAP);
  const side = card.left > logo.right;                       // laptop: card beside the logo
  const lowTop = Math.max(logo.bottom, side ? 0 : card.bottom) - host.top + GAP;
  const lowRight = side ? host.right - card.left + GAP : 0;
  // login-fx (owner 2026-12-11): Santa flies on phones too, so the sleigh needs only a 64 px sky band (was 120)
  return { top, lowTop, lowRight, low: side && host.bottom - host.top - lowTop > 60, sleigh: top >= SLEIGH_MIN_BAND };
}
export const SLEIGH_MIN_BAND = 64;
// A rect without the element's running entrance translate (the sign-in card rises 14 px on load):
// the bands are sized from where the card RESTS, so they never change size mid-flight.
const restingRect = (el) => {
  const r = el.getBoundingClientRect();
  let dx = 0, dy = 0;
  try { const t = getComputedStyle(el).transform; if (t && t !== "none" && typeof DOMMatrixReadOnly === "function") { const m = new DOMMatrixReadOnly(t); dx = m.m41; dy = m.m42; } } catch { /* no DOMMatrix: use the rect as is */ }
  return { left: r.left - dx, right: r.right - dx, top: r.top - dy, bottom: r.bottom - dy };
};
function layoutLogin(host) {
  const logoEl = document.querySelector(".lg-poster .lg-logo2d") || document.querySelector(".lg-logo2d");
  const cardEl = document.querySelector(".lg-card");
  if (!logoEl || !cardEl) return;
  const hr = host.getBoundingClientRect();
  const b = loginBands(hr, restingRect(logoEl), restingRect(cardEl));
  const vars = { "--fx-top-h": Math.round(b.top), "--fx-low-t": Math.round(b.lowTop), "--fx-low-r": Math.round(b.lowRight), "--fx-fw": Math.round(hr.width) };
  // write only what changed (no style churn, no band that twitches by a pixel mid-flight)
  Object.keys(vars).forEach((k) => { const v = `${vars[k]}px`; if (host.style.getPropertyValue(k) !== v) host.style.setProperty(k, v); });
  host.classList.toggle("fx-no-low", !b.low);
  host.classList.toggle("fx-no-sleigh", !b.sleigh);
}
// Santa's flight across the login sky: one crossing, its length set from the screen width once at paint
// (a calm ~220 px/s on every screen), then the scene settles (data-fx-phase="settled").
export const flightSeconds = (width) => Math.min(8, Math.max(4.5, (Number(width) || 0) / 210));

// Run fn after the browser has painted the current frame (requestAnimationFrame → macrotask), so an input's
// own feedback is on screen before heavier visual work — but never later than `cap` ms: when the main thread
// is busy (the 3D logo's frames) rAF can be ~500 ms away, and the flight must still end at once.
// Falls back to a plain timeout without rAF. fn runs exactly once.
export function afterPaint(fn, raf = typeof requestAnimationFrame === "function" ? requestAnimationFrame : null, cap = 32) {
  const h = { raf: 0, timer: 0, cap: 0, done: false };
  const run = () => { if (h.done) return; h.done = true; clearTimeout(h.timer); clearTimeout(h.cap); fn(); };
  if (raf) { h.raf = raf(() => { h.raf = 0; h.timer = setTimeout(run, 0); }); h.cap = setTimeout(run, cap); }
  else h.timer = setTimeout(run, 0);
  return h;
}
export function cancelAfterPaint(h, caf = typeof cancelAnimationFrame === "function" ? cancelAnimationFrame : null) {
  if (!h) return;
  h.done = true;
  if (h.raf && caf) caf(h.raf);
  clearTimeout(h.timer); clearTimeout(h.cap);
}

export function paintFestive(host, place, fest) {
  if (!host || !fest) return () => {};
  const t0 = typeof performance !== "undefined" ? performance.now() : 0;
  const dark = () => document.documentElement.getAttribute("data-theme") === "dark";
  host.innerHTML = festiveMarkup(place, fest, dark());
  // login: size the bands from the logo + card rects now, after the card's entrance, and on resize
  let ro = null, settleTimer = 0, phaseTimer = 0, onFlightEnd = null, holdMo = null, holdTimer = 0, capTimer = 0, released = false;
  if (place === "login") {
    host.style.setProperty("--fx-flight", `${flightSeconds(host.getBoundingClientRect().width)}s`);
    layoutLogin(host);
    settleTimer = setTimeout(() => layoutLogin(host), 1200);
    if (typeof ResizeObserver === "function") { ro = new ResizeObserver(() => layoutLogin(host)); ro.observe(host); }
    // flight → settled: snow keeps falling, the moon and the greeting keep breathing, the logo never moves
    const sl = host.querySelector(".fx-sleigh");
    const still = !sl || host.classList.contains("fx-no-sleigh") || (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    const settle = () => { host.dataset.fxPhase = "settled"; host.classList.add("fx-settled"); };
    if (still) settle();
    else {
      // hold → flight: the 3D logo compiles its shaders and draws its first frames right after load; that
      // work also stalls the compositor, so snow or a sleigh already moving would freeze for a moment (the
      // "pause" the owner saw). The sky, moon and stars paint at once; the snow and Santa start only when
      // the logo is up (data-logo3d="started"), when there is no 3D logo, or after 6 s at the latest.
      host.dataset.fxPhase = "hold"; host.classList.add("fx-hold");
      const fly = () => {
        if (released) return; released = true;
        if (holdMo) holdMo.disconnect(); clearTimeout(holdTimer); clearTimeout(capTimer);
        host.classList.remove("fx-hold"); host.dataset.fxPhase = "flight";
        onFlightEnd = (e) => { if (e.target === sl) settle(); };
        sl.addEventListener("animationend", onFlightEnd);
        phaseTimer = setTimeout(settle, 10000);   // safety net: a hidden tab may never fire animationend
      };
      const root = host.closest("[data-login-screen]");
      const ready = () => {
        if (!root) return true;
        if (root.getAttribute("data-logo3d") === "started") return true;
        const po = root.querySelector(".lg-poster");
        return !po || po.getAttribute("data-hero") !== "webgl";   // flat logo (reduced motion, low-end, no WebGL, or the 3D gave up)
      };
      const check = () => { if (!released && ready()) { holdTimer = setTimeout(fly, 300); if (holdMo) holdMo.disconnect(); holdMo = null; } };
      if (ready()) fly();
      else {
        if (typeof MutationObserver === "function" && root) { holdMo = new MutationObserver(check); holdMo.observe(root, { attributes: true, subtree: true, attributeFilter: ["data-logo3d", "data-hero"] }); }
        capTimer = setTimeout(fly, 6000);
      }
    }
  } else if (place === "dash") {
    const z = host.querySelector(".fx-zone"); if (z) host.style.setProperty("--fx-fw", `${Math.round(z.getBoundingClientRect().width)}px`);
  }
  // Typing never competes with the animation (owner 2026-12-14): the moment a login field gets focus or a
  // key, Santa's flight ends at once (settled) and everything but the light CSS snow rests (fx-quiet).
  let onType = null, quietTimer = 0;
  if (place === "login" || place === "card") {
    onType = (e) => {
      const t = e && e.target;
      if (e.type === "focusin" && !(t && t.matches && t.matches("input, textarea, select"))) return;
      document.removeEventListener("focusin", onType, true); document.removeEventListener("keydown", onType, true); document.removeEventListener("pointerdown", onType, true);
      released = true; clearTimeout(holdTimer); clearTimeout(capTimer); if (holdMo) holdMo.disconnect();
      // Yield to paint (INP): the tap's own feedback (focus ring, caret, the typed letter) paints first; the
      // scene's restyle (pause every animation, hide the sleigh) runs in the next frame, never inside the tap.
      quietTimer = afterPaint(() => {
        quietTimer = 0;
        host.classList.add("fx-quiet");
        if (place === "login" && host.dataset.fxPhase !== "settled") {
          clearTimeout(phaseTimer);
          host.classList.remove("fx-hold"); host.dataset.fxPhase = "settled"; host.classList.add("fx-settled");
        }
      });
    };
    document.addEventListener("focusin", onType, true); document.addEventListener("keydown", onType, true); document.addEventListener("pointerdown", onType, true);
    // (the Username box's autofocus happened before this paint: it does not cancel the flight; a tap or key does)
  }
  // pause every animation while the tab is hidden
  const onVis = () => host.classList.toggle("fx-paused", document.hidden);
  document.addEventListener("visibilitychange", onVis); onVis();
  // the sleigh's ink follows Light / Dark on the Dashboard
  let mo = null;
  if (place === "dash" && fest.theme === "xmas" && typeof MutationObserver === "function") {
    mo = new MutationObserver(() => { const g = host.querySelector(".fx-sleigh svg > g:nth-of-type(2)"); if (g) { const c = dark() ? "#C9D6DE" : "#3C5468"; g.setAttribute("fill", c); g.setAttribute("stroke", c); host.querySelectorAll(".fx-sleigh svg g[transform]").forEach((d) => { d.setAttribute("fill", c); d.setAttribute("stroke", c); }); } });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  }
  if (t0) host.dataset.fxPaintMs = String(Math.round(performance.now() - t0));   // measured by tests/e2e/login-festival.mjs
  return () => { document.removeEventListener("visibilitychange", onVis); if (mo) mo.disconnect(); if (ro) ro.disconnect(); if (onType) { document.removeEventListener("focusin", onType, true); document.removeEventListener("keydown", onType, true); document.removeEventListener("pointerdown", onType, true); cancelAfterPaint(quietTimer); } clearTimeout(settleTimer); clearTimeout(phaseTimer); clearTimeout(holdTimer); clearTimeout(capTimer); if (holdMo) holdMo.disconnect(); host.innerHTML = ""; };
}

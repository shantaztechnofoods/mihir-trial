// src/modules/dashboard/line3d.js — Dashboard "Production line today" 3D view.
// v6 (2026-11-06): a compact smart-factory "digital twin". Each department is a
// WORKCELL bay: an epoxy floor with painted safety lines and a soft pool of
// light, low glass partitions on aluminium rails, a slim navy header sign with
// the department name + head, and an ANDON stack light (red / amber / green /
// purple) on the bay post. Every machine is its own BOM photo cut-out (full
// resolution, anisotropic), slightly tilted to the camera, with a contact
// shadow, a floor reflection, its own small andon and a progress ring on the
// floor (time used vs target). A conveyor runs along the back of the line; it
// moves only while the pointer is on the scene or for ~3 s after a data change.
// Camera: a gentle 3/4 view; a click dollies in to the machine, Esc / outside
// click glides back. Display only: data from productionLine.js; a click calls
// back into the panel (in-place summary + "Open in Machine Tracker").
// Loaded ONLY via dynamic import() when "3D view" is tapped. Renders on demand
// (idle = 0 frames). stop() disposes every geometry, material, texture and the
// WebGL context.
// Phone (2026-11-27, `lite`): the same scene on a wide, swipeable stage (the
// panel scrolls it natively, one department per snap). Budget: pixel ratio
// capped at 1.5, no shadow map (the soft blob shadows stay), no intro motion,
// no dolly on tap, touch never "hovers" — so a swipe draws zero WebGL frames.
// Phone v2 (2026-11-27): after the scene is built, every mesh that shares a
// material is merged into ONE draw call (static scene; the original machine
// meshes stay, hidden, for tap picking). Glow halos are left out (the lit lamp
// is enough at phone size). Any data change remounts instead of animating.
// First frame (2026-11-27): shaders are compiled with compileAsync before the
// first draw (parallel compile where the GPU allows it; the panel shows a CSS
// poster meanwhile), onFirst fires after the first real frame, and setPhoto()
// swaps a small photo cut-out for the full one without a remount.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

// Owner 2026-12-09 12:09: Late amber, On hold red (same as the Line view). Colour values only.
const C = { late: "#d97706", hold: "#dc2626", near: "#d97706", ok: "#16a34a", idle: "#94a3b8", incoming: "#94a3b8" };
const BOX_W = 1.9, BOX_H = 1.36, GAP_X = 0.12, PAD_X = 0.48, PAD_D = 3.0, MINZ = 2.6, END_W = 2.3; // v9: a machine never touches its bay edge / andon post
const TWO_ROWS_AT = 6, ROW2_SCALE = 0.8; // 6+ machines in a bay → two neat rows, a little smaller
const LAMPS = ["late", "near", "ok", "hold"]; // andon stack, top → bottom: red, amber, green, purple
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const INTRO = 1.6;  // s of conveyor motion after mount, then idle
const AFTER_CHANGE = 3; // s of conveyor motion after a data change

export function webglAvailable() {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (!gl) return false;
    const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext();
    return true;
  } catch { return false; }
}

// Billboard size from the photo's aspect, fitted in one box.
export function cardSize(aspect) {
  const a = aspect > 0 && Number.isFinite(aspect) ? aspect : BOX_W / BOX_H;
  const w = Math.min(BOX_W, BOX_H * a);
  return { w, h: w / a };
}

// Machines of one bay: one row (biggest machines) up to 5, two neat rows from 6
// (front row first, back row staggered half a slot so every machine stays
// visible). `widths` (optional, per id) = each photo's own card width, so a
// narrow machine takes a narrow slot. Pure: returns cells [{ id, col, row, x }]
// (row 0 = front, x = centre from the bay centre), the card scale and the
// bay's needed width.
export function zoneGrid(ids, w = BOX_W, widths = null) {
  const n = ids.length;
  const rows = n >= TWO_ROWS_AT ? 2 : 1, cols = Math.max(1, Math.ceil(n / rows));
  const scale = rows === 2 ? ROW2_SCALE : 1;
  const wOf = (i) => (rows === 1 && widths && widths[i] > 0 ? Math.min(w, widths[i]) : w) * scale;
  const gap = GAP_X * scale, pitch = w * scale + gap;
  const cells = ids.map((id, i) => ({ id, col: i % cols, row: rows === 2 && i >= cols ? 1 : 0, x: 0 }));
  let span;
  if (rows === 1) {
    span = ids.reduce((a, _, i) => a + wOf(i), 0) + gap * Math.max(0, n - 1);
    let acc = -span / 2; cells.forEach((c, i) => { c.x = acc + wOf(i) / 2; acc += wOf(i) + gap; });
  } else {
    span = (cols - 1) * pitch + w * scale + pitch / 2;
    cells.forEach((c) => { c.x = -span / 2 + (w * scale) / 2 + c.col * pitch + (c.row === 1 ? pitch / 2 : 0); });
  }
  return { cells, cols, rows, pitch, scale, span, width: n ? span + PAD_X * 2 : MINZ };
}

/**
 * mountLine(host, { zones, machines, ready, rackCount, dark, reduce, onPick, onHover })
 *   zones:    [{ k, label, head, tone, count }] six stages (first = Rack, last = Ready)
 *   machines: [{ id, z, state, share, family, photo: { image, aspect } | null }]
 *   ready:    [{ id, photo }] ready-today machines (shown on the Ready bay)
 */
export const PHONE_DPR = 1.5;
// safe (2026-12-06, gpuCheck.js): software / weak GPU → DPR 1, no MSAA, no shadow
// map, no environment map and normal (not additive) blending, so a factory PC or
// TV never runs out of graphics memory. onLost: the browser dropped the WebGL
// context (GPU reset / out of memory) → the view falls back to Line.
export const SAFE_DPR = 1, MAX_CANVAS_PX = 2560; // big TV: never a buffer wider than 2560 device px
export function dprFor(deviceDpr, { lite = false, safe = false, width = 0 } = {}) {
  const d = Number(deviceDpr) > 0 ? Number(deviceDpr) : 1;
  if (safe) return Math.min(d, SAFE_DPR);
  if (lite) return Math.min(d, PHONE_DPR);
  const byWidth = width > 0 ? Math.max(1, MAX_CANVAS_PX / width) : 2;
  return Math.min(d, 2, byWidth);
}
// ---- one shared renderer (perf/dashboard-3d-toggle, 2026-12-09) ----
// Owner rule "dispose everything when switching back to Line" now means: everything
// EXCEPT one reused WebGLRenderer (its canvas + WebGL context, its compiled shader
// programs) and its PMREM environment texture. Every switch to 3D used to create a
// new context, a new PMREM pass and ~16 new shader programs (1.4-3 s on a laptop,
// more on a phone). Now the scene, its geometries, materials, textures, listeners
// and the render loop are still disposed on every switch back to Line; the one
// renderer is kept, detached, and its canvas is re-attached to the next 3D view.
// Safe teardown: the shared renderer is disposed and re-created when its WebGL
// context was lost, or when the device check mode (safe / full) or the phone
// (lite) budget changes. A second view open at the same time gets its own private
// renderer, disposed in full on close (the old behaviour).
let shared = null; // { r, key, envTex, lost, busy, pinned: Set, onLost }
function teardownShared() {
  const s = shared; shared = null; if (!s) return;
  const r = s.r;
  try { r.domElement.removeEventListener("webglcontextlost", s.onLost); } catch { /* ignore */ }
  try { if (s.envTex) s.envTex.dispose(); } catch { /* ignore */ }
  try { r.dispose(); r.forceContextLoss(); } catch { /* context already gone */ }
  if (r.domElement.parentNode) r.domElement.parentNode.removeChild(r.domElement);
}
const makeRenderer = ({ lite, safe }) => new THREE.WebGLRenderer({ antialias: !safe, alpha: true, powerPreference: lite || safe ? "default" : "high-performance" });
function takeRenderer({ lite, safe }) {
  const key = (safe ? "safe" : "full") + (lite ? ":lite" : "");
  if (shared && (shared.lost || shared.key !== key || (shared.r.getContext && shared.r.getContext().isContextLost && shared.r.getContext().isContextLost())) && !shared.busy) teardownShared();
  if (shared && shared.busy) return { r: makeRenderer({ lite, safe }), own: null }; // a second view at once: private renderer
  if (!shared) {
    const s = { r: makeRenderer({ lite, safe }), key, envTex: null, lost: false, busy: false, pinned: new Set() };
    s.onLost = () => { s.lost = true; };
    s.r.domElement.addEventListener("webglcontextlost", s.onLost);
    shared = s;
  }
  shared.busy = true;
  return { r: shared.r, own: shared };
}
// Keep the compiled shader programs alive while the scene's materials are disposed
// (three.js destroys a program when its last material goes), so the next switch to
// 3D does not compile them again. Released with the shared renderer.
function pinPrograms(own) {
  if (!own || shared !== own) return;
  for (const p of own.r.info.programs || []) if (!own.pinned.has(p)) { p.usedTimes++; own.pinned.add(p); }
}
/** Test / e2e hook: drop the shared renderer (the next 3D view builds a new one). */
export function releaseSharedRenderer() { if (shared && !shared.busy) teardownShared(); }

export function mountLine(host, { zones, machines, ready = [], rackCount = 0, dark = false, reduce = false, lite = false, safe = false, onSpan, onPick, onHover, onLost } = {}) {
  const N = zones.length;
  const noEnv = lite || safe, noShadow = lite || safe;
  const { r, own } = takeRenderer({ lite, safe }); // own = the shared renderer (kept on stop), null = private
  r.domElement.style.cursor = "";
  r.setPixelRatio(dprFor(window.devicePixelRatio || 1, { lite, safe, width: host.clientWidth || 0 }));
  const onCtxLost = (e) => { try { e.preventDefault(); } catch { /* ignore */ } if (onLost) onLost(); };
  r.domElement.addEventListener("webglcontextlost", onCtxLost);
  r.setClearColor(0x000000, 0);
  r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = dark ? 1.05 : 1.12;
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = !noShadow; r.shadowMap.type = THREE.PCFSoftShadowMap; r.shadowMap.autoUpdate = false; r.shadowMap.needsUpdate = true; // static floor: re-draw shadows only when a machine moves
  // perf/dashboard-3d-lcp (2026-12-11): size the drawing buffer FIRST, while the context
  // is still idle. Resizing a canvas waits for every queued GPU command; sized after the
  // environment pass and the texture uploads it stalled the tap's task (~0.4 s headless).
  // resize() below skips setSize when the size is already right (same buffer, same look).
  if (host.clientWidth > 0) r.setSize(host.clientWidth, Math.max(1, host.clientHeight));
  host.appendChild(r.domElement);
  const maxAniso = r.capabilities.getMaxAnisotropy ? r.capabilities.getMaxAnisotropy() : 4;
  const sc = new THREE.Scene();
  // Phone: no image-based light (the PMREM pass + its shaders cost most of a second on a
  // mid phone); the hemisphere + key + a soft front fill light the scene instead.
  // perf/dashboard-3d-lcp (2026-12-11): the environment pass (first 3D view of the page only)
  // runs in its own task after the scene is built, before the shaders are compiled (they
  // read scene.environment), instead of inside the tap's task. Same texture, same look.
  let envTex = null;
  const makeEnv = () => {
    if (envTex) return;
    if (!noEnv) { const pmrem = own && own.envTex ? null : new THREE.PMREMGenerator(r); if (pmrem) { envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; pmrem.dispose(); if (own) own.envTex = envTex; else textures.push(envTex); } else envTex = own.envTex; sc.environment = envTex; } // shared: the PMREM pass runs once
    mark("dash3d-env");
  };
  const mark = (n) => { try { performance.mark(n); } catch { /* old browser */ } };
  const cam = new THREE.PerspectiveCamera(8, 6, 1, 2000);
  const baseCam = new THREE.PerspectiveCamera(8, 6, 1, 2000); // never zooms: zone chips stay put
  sc.add(new THREE.HemisphereLight(0xffffff, dark ? 0x0d2224 : 0xdfe5ee, noEnv ? (dark ? 1.1 : 1.5) : dark ? 0.55 : 0.75));
  if (noEnv) { const fill = new THREE.DirectionalLight(0xffffff, dark ? 0.5 : 0.7); fill.position.set(0, 4, 12); sc.add(fill); }
  const key = new THREE.DirectionalLight(0xffffff, dark ? 1.5 : 1.9);
  key.castShadow = !noShadow; sc.add(key, key.target);

  const textures = []; // makeEnv() adds a private environment texture; the shared one stays with the shared renderer
  const tex = (w, h, draw, srgb = true) => {
    const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h);
    const t = new THREE.CanvasTexture(c); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; textures.push(t); return t;
  };
  const radial = (inner, outer, mid) => tex(128, 128, (g, w, h) => { const rg = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); rg.addColorStop(0, inner); if (mid) rg.addColorStop(0.35, mid); rg.addColorStop(1, outer); g.fillStyle = rg; g.fillRect(0, 0, w, h); });
  const rr = (g, x, y, w, h, rad) => { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, rad); else g.rect(x, y, w, h); };
  // perf/dashboard-3d-lcp: one geometry per distinct size (posts, rails, legs, silhouettes
  // repeat), never mutated, disposed once with the scene — less CPU on the tap, same shapes.
  const geoCache = new Map();
  const cachedGeo = (k, make) => { let g = geoCache.get(k); if (!g) { g = make(); geoCache.set(k, g); } return g; };
  const RB = (w, h, d, rad = 0.05, seg = 3) => cachedGeo(`rb${w},${h},${d},${rad},${seg}`, () => new RoundedBoxGeometry(w, h, d, lite ? 1 : seg, /* phone: a corner is ~1 px, one segment reads the same */ Math.min(rad, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)));
  const mesh = (geo, mat, x = 0, y = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); return m; };
  const font = "Inter, system-ui, sans-serif";
  const M = {
    pad: new THREE.MeshStandardMaterial({ color: dark ? 0x1a3436 : 0xf4f6f9, roughness: 0.5, metalness: 0.05, envMapIntensity: 0.7 }),
    metal: new THREE.MeshStandardMaterial({ color: dark ? 0x8aa3a8 : 0xd5dbe3, roughness: 0.22, metalness: 0.85, envMapIntensity: 1.1 }),
    dark: new THREE.MeshStandardMaterial({ color: dark ? 0x0b1b1d : 0x334155, roughness: 0.35, metalness: 0.6 }),
    body: new THREE.MeshStandardMaterial({ color: dark ? 0x3d5559 : 0xe3e8ef, roughness: 0.35, metalness: 0.45 }),
    dim: new THREE.MeshStandardMaterial({ color: dark ? 0x2a4044 : 0xc5cdd8, roughness: 0.4, metalness: 0.5 }),
    crate: new THREE.MeshStandardMaterial({ color: dark ? 0x2f6aa8 : 0x2f66d0, roughness: 0.45, envMapIntensity: 0.6 }),
    glass: new THREE.MeshPhysicalMaterial({ color: dark ? 0x9fd6d6 : 0xdbeafe, roughness: 0.06, metalness: 0, transparent: true, opacity: dark ? 0.13 : 0.22, envMapIntensity: 1.6, depthWrite: false, side: THREE.DoubleSide }),
    led: new THREE.MeshBasicMaterial({ color: dark ? 0xbff6ee : 0xffffff, toneMapped: false }),
    sign: new THREE.MeshStandardMaterial({ color: dark ? 0x0c2b30 : 0x0f2a5c, roughness: 0.35, metalness: 0.3 }),
  };
  if (lite) {
    // No environment to reflect on a phone: metals would turn black, so they go satin; glass is a plain
    // see-through standard material (one shader less to compile than the physical one).
    for (const m of Object.values(M)) if (m.isMeshStandardMaterial && m.metalness > 0.2) { m.metalness = Math.min(m.metalness, 0.2); m.roughness = Math.max(m.roughness, 0.4); }
    const g = M.glass; M.glass = new THREE.MeshStandardMaterial({ color: g.color, roughness: 0.2, metalness: 0, transparent: true, opacity: g.opacity, depthWrite: false, side: THREE.DoubleSide }); g.dispose();
  }
  const shadowTex = radial("rgba(0,0,0,1)", "rgba(0,0,0,0)", "rgba(0,0,0,.55)");
  const shadowMats = new Map(); // phone: one material per opacity, so the merge pass can join them
  const shadowMat = (o) => { const mk = () => new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, opacity: dark ? o * 1.6 : o, depthWrite: false }); if (!lite) return mk(); if (!shadowMats.has(o)) shadowMats.set(o, mk()); return shadowMats.get(o); };
  const shadow = (w, d, o = 0.22, x = 0, z = 0) => { const s = mesh(new THREE.PlaneGeometry(w, d), shadowMat(o)); s.rotation.x = -Math.PI / 2; s.position.set(x, 0.012, z); s.renderOrder = 2; return s; };
  const flat = (w, d, map, x = 0, y = 0.011, z = 0, opacity = 1, blending = THREE.NormalBlending) => { const s = mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false, toneMapped: false, blending })); s.rotation.x = -Math.PI / 2; s.position.set(x, y, z); s.renderOrder = 1; return s; };

  // ---- andon stack light: shared geometry, one lit lamp + a soft glow halo ----
  const CS = lite ? 12 : 24; // phone: half the radial segments (a lamp is a few px wide)
  const lampGeo = new THREE.CylinderGeometry(1, 1, 1, CS), capGeo = new THREE.CylinderGeometry(1, 1, 1, CS), poleGeo = new THREE.CylinderGeometry(1, 1, 1, 10);
  const lampOn = {}, lampOff = {}, haloMat = {};
  for (const k of LAMPS) {
    const col = new THREE.Color(C[k]);
    lampOn[k] = new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.25), toneMapped: false });
    lampOff[k] = new THREE.MeshStandardMaterial({ color: col.clone().lerp(new THREE.Color(dark ? 0x1d3436 : 0xcbd5e1), 0.72), roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.8, envMapIntensity: 0.9 });
    haloMat[k] = new THREE.SpriteMaterial({ map: radial(C[k], "rgba(0,0,0,0)", C[k] + "55"), transparent: true, depthWrite: false, toneMapped: false, opacity: dark ? 0.9 : 0.55, blending: dark && !safe ? THREE.AdditiveBlending : THREE.NormalBlending });
  }
  const lampOf = (state) => (state === "late" || state === "near" || state === "ok" || state === "hold" ? state : null);
  const andon = (s, poleH) => {
    const g = new THREE.Group(), R = 0.07 * s, LH = 0.1 * s;
    const pole = mesh(poleGeo, M.metal, 0, poleH / 2, 0); pole.scale.set(0.02 * s, poleH, 0.02 * s); pole.castShadow = true; g.add(pole);
    const lamps = {};
    LAMPS.forEach((k, i) => {
      const y = poleH + (LAMPS.length - 1 - i) * (LH + 0.008 * s) + LH / 2 + 0.012 * s;
      const l = mesh(lampGeo, lampOff[k], 0, y, 0); l.scale.set(R, LH, R); l.castShadow = true; g.add(l); lamps[k] = l;
    });
    // perf/dashboard-3d-lcp: the 4 dark lamp rings + the top cap (same material, never
    // change) are one mesh — one draw call instead of five; same positions and sizes.
    g.add(mesh(cachedGeo(`andon-dark${s},${poleH}`, () => {
      const at = (y, sx, sy) => capGeo.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(0, y, 0), new THREE.Quaternion(), new THREE.Vector3(sx, sy, sx)));
      const parts = LAMPS.map((_, i) => at(poleH + (LAMPS.length - 1 - i) * (LH + 0.008 * s) + LH / 2 + 0.012 * s - LH / 2 - 0.004 * s, R * 1.04, 0.008 * s));
      parts.push(at(poleH + LAMPS.length * (LH + 0.008 * s) + 0.02 * s, R * 1.05, 0.03 * s));
      const one = mergeGeometries(parts, false); parts.forEach((x) => x.dispose()); return one;
    }), M.dark));
    const halo = new THREE.Sprite(haloMat.ok); halo.scale.setScalar(0.62 * s); halo.renderOrder = 6; halo.visible = false; g.add(halo);
    const set = (state) => {
      const on = lampOf(state);
      for (const k of LAMPS) lamps[k].material = k === on ? lampOn[k] : lampOff[k];
      halo.visible = !!on; if (on) { halo.material = haloMat[on]; halo.position.set(0, lamps[on].position.y, 0.02); }
    };
    return { g, set, top: poleH + LAMPS.length * (LH + 0.008 * s) + 0.04 * s };
  };

  // ---- progress ring on the floor: time used vs target ----
  const RING_SEG = 72;
  const trackMat = new THREE.MeshBasicMaterial({ color: dark ? 0x3b5a5e : 0xcbd5e1, transparent: true, opacity: dark ? 0.55 : 0.7, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const arcMat = {}; for (const k of ["ok", "near", "late", "hold", "incoming"]) arcMat[k] = new THREE.MeshBasicMaterial({ color: new THREE.Color(C[k]), transparent: true, opacity: 0.95, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const glowTex = { late: radial(C.late + "cc", "rgba(0,0,0,0)"), hold: radial(C.hold + "cc", "rgba(0,0,0,0)") };
  const glowMats = {}; // phone: shared per state (merged into one draw call)
  const glowMat = (state) => { const mk = () => new THREE.MeshBasicMaterial({ map: glowTex[state], transparent: true, opacity: dark ? 0.32 : 0.2, depthWrite: false, toneMapped: false }); if (!lite) return mk(); return glowMats[state] || (glowMats[state] = mk()); };
  const ringKeyOf = (state, share) => { const s = share == null || !Number.isFinite(share) ? null : clamp01(share); return `${state}:${s == null ? "-" : Math.round(s * RING_SEG)}`; };
  const setRing = (g, state, share) => {
    const s = share == null || !Number.isFinite(share) ? null : clamp01(share);
    const key2 = ringKeyOf(state, share);
    if (g.userData.ringKey === key2) return;
    g.userData.ringKey = key2;
    const u = g.userData;
    if (u.arc) { u.ringG.remove(u.arc); u.arc.geometry.dispose(); u.arc = null; }
    if (u.glow) { u.ringG.remove(u.glow); u.glow.geometry.dispose(); if (!lite) u.glow.material.dispose(); u.glow = null; }
    if (u.andon) u.andon.set(state);
    const len = state === "hold" || state === "late" ? 1 : s;
    if (len != null && len > 0.005) {
      const arc = mesh(new THREE.RingGeometry(0.9, 1, Math.max(8, Math.round(RING_SEG * len)), 1, Math.PI / 2, -Math.PI * 2 * len), arcMat[state] || arcMat.ok);
      arc.renderOrder = 3; u.ringG.add(arc); u.arc = arc;
    }
    if (state === "late" || state === "hold") {
      const glow = mesh(new THREE.PlaneGeometry(2.6, 2.6), glowMat(state));
      glow.renderOrder = 2; u.ringG.add(glow); u.glow = glow;
    }
  };
  const trackGeo = new THREE.RingGeometry(0.93, 0.97, RING_SEG, 1);

  const hintTex = tex(300, 56, (g, w, h) => {
    g.fillStyle = dark ? "rgba(20,40,44,.92)" : "rgba(255,255,255,.96)"; rr(g, 2, 2, w - 4, h - 4, 26); g.fill();
    g.strokeStyle = dark ? "rgba(140,170,175,.5)" : "rgba(148,163,184,.6)"; g.lineWidth = 2; g.stroke();
    g.fillStyle = dark ? "#b7cdd0" : "#64748b"; g.font = `600 24px ${font}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("No photo · add in BOM", w / 2, h / 2 + 1);
  });
  // Neutral silhouette of the machine family (never an invented look-alike photo).
  const silhouette = (family, w) => {
    const s = new THREE.Group(), bw = w * 0.78;
    const add = (m) => { m.castShadow = true; s.add(m); return m; };
    add(mesh(RB(bw, 0.55, 0.66, 0.06), M.body, 0, 0.33, 0));
    add(mesh(RB(bw * 0.96, 0.08, 0.64, 0.03), M.dim, 0, 0.04, 0));
    if (family === "R") { const drum = add(mesh(cachedGeo(`cy-drum${bw}`, () => new THREE.CylinderGeometry(0.19, 0.19, bw * 0.7, 28)), M.metal, 0, 0.74, 0)); drum.rotation.z = Math.PI / 2; }
    else { add(mesh(RB(bw * 0.42, 0.38, 0.44, 0.05), M.body, -bw * 0.12, 0.8, 0)); add(mesh(cachedGeo("cy-hop", () => new THREE.CylinderGeometry(0.16, 0.1, 0.22, 24)), M.metal, -bw * 0.12, 1.09, 0)); }
    add(mesh(RB(0.26, 0.32, 0.05, 0.02), M.dim, bw * 0.3, 0.46, 0.35));
    const hint = mesh(new THREE.PlaneGeometry(1.1, 0.205), new THREE.MeshBasicMaterial({ map: hintTex, transparent: true, depthWrite: false, toneMapped: false }), 0, 0.14, 0.56);
    hint.rotation.x = -0.6; hint.renderOrder = 4; s.add(hint);
    return { obj: s, h: 1.2 };
  };
  // Reflection fade: opaque at the floor line, gone by a third of the card.
  const fadeTex = tex(4, 128, (g, w, h) => { const lg = g.createLinearGradient(0, h, 0, 0); lg.addColorStop(0, "rgba(255,255,255,1)"); lg.addColorStop(0.38, "rgba(255,255,255,0)"); lg.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = lg; g.fillRect(0, 0, w, h); }, false);
  const TILT = -0.1;
  const photoMats = new Map(); // photo object → the materials that show it (setPhoto swaps their map)
  const photoTexOf = (image) => {
    const map = new THREE.Texture(image); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = maxAniso;
    map.generateMipmaps = true; map.minFilter = THREE.LinearMipmapLinearFilter; map.magFilter = THREE.LinearFilter; map.needsUpdate = true; textures.push(map);
    return map;
  };
  const photoCard = (photo, w, h, withReflection = true) => {
    const map = photoTexOf(photo.image);
    const grp = new THREE.Group();
    const card = mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.06, toneMapped: false }), 0, 0.03 + h / 2, 0);
    card.rotation.x = TILT; card.castShadow = true; card.renderOrder = 5; grp.add(card);
    let refl = null;
    if (withReflection) {
      refl = mesh(card.geometry, new THREE.MeshBasicMaterial({ map, alphaMap: fadeTex, transparent: true, opacity: dark ? 0.2 : 0.16, depthWrite: false, toneMapped: false }), 0, -(0.03 + h / 2), 0);
      refl.scale.y = -1; refl.rotation.x = -TILT; refl.renderOrder = 2; grp.add(refl);
      // the floor would hide it: drawn on top of the floor, under everything else
      refl.material.depthTest = false;
    }
    if (!photoMats.has(photo)) photoMats.set(photo, []);
    photoMats.get(photo).push(card.material, ...(refl ? [refl.material] : []));
    return { grp, card, refl };
  };

  // ---- machine units ----
  const units = new Map(), parts = [];
  const ids = machines.map((m) => String(m.id));
  const zoneOf = new Map(machines.map((m) => [String(m.id), m.z]));
  for (const m of machines) {
    const has = !!(m.photo && m.photo.image);
    const { w, h } = has ? cardSize(m.photo.aspect) : { w: BOX_W * 0.82, h: 1.0 };
    const g = new THREE.Group(); g.userData = { sn: String(m.id), w, h, ringKey: null, fade: 1, fadeT: 1, mats: [], ts: 1 };
    if (has) { const pc = photoCard(m.photo, w, h); g.add(pc.grp); g.userData.mats.push(pc.card.material); if (pc.refl) g.userData.mats.push(pc.refl.material); pc.refl.material.userData.base = pc.refl.material.opacity; }
    else { const s = silhouette(m.family, w); g.add(s.obj); g.userData.h = s.h; }
    g.add(shadow(w * 1.1, 0.8, 0.3, 0, 0.04));
    g.add(shadow(w * 0.92, 0.26, 0.55, 0, 0.0)); // v9: tight contact shadow right under the base (grounded); phone: merged with all the others
    // floor ring (ellipse under the machine) + a small andon behind its right edge
    const ringG = new THREE.Group(); ringG.rotation.x = -Math.PI / 2; ringG.position.y = 0.014; ringG.scale.set(w * 0.56 + 0.1, 0.58, 1);
    const track = mesh(trackGeo, trackMat); track.renderOrder = 3; ringG.add(track);
    g.add(ringG); g.userData.ringG = ringG;
    const an = andon(1, 0.62); an.g.position.set(w / 2 + 0.02, 0, -0.22); g.add(an.g); g.userData.andon = an;
    setRing(g, m.state, m.share);
    units.set(String(m.id), g); parts.push(g);
  }

  // ---- bays: widths from what is actually there ----
  const inZone = (z, map = zoneOf) => ids.filter((id) => map.get(id) === z);
  const cardW = new Map(machines.map((m) => [String(m.id), m.photo && m.photo.image ? cardSize(m.photo.aspect).w : BOX_W * 0.82]));
  const gridOf = (list) => zoneGrid(list, BOX_W, list.map((id) => cardW.get(id)));
  const widthOf = (z, map = zoneOf) => (z === 0 || z === N - 1 ? END_W : Math.max(MINZ, gridOf(inZone(z, map)).width));
  const ZW = zones.map((_, i) => widthOf(i));
  const GUT = 0.16, TOT = ZW.reduce((a, b) => a + b, 0) + GUT * (N - 1), ZC = [];
  { let acc = -TOT / 2; ZW.forEach((w) => { ZC.push(acc + w / 2); acc += w + GUT; }); }
  // Phone: the panel sizes its swipeable stage from the line's length before any
  // sign is drawn (the signs read the host width to pick their text size).
  if (onSpan) onSpan(TOT);

  // ---- workcell bays ----
  const padH = 0.56, padY = padH; // raised workcell plinth; its front face carries the bay sign
  const BELT_Z = -PAD_D / 2 + 0.5, WALL_Z = -PAD_D / 2 + 0.07, WALL_H = 0.46;
  const yellow = dark ? "rgba(214,178,58,.85)" : "rgba(234,179,8,.95)";
  const bayAndons = [];
  zones.forEach((zn, i) => {
    const W = ZW[i], x0 = ZC[i];
    const pad = mesh(RB(W, padH, PAD_D, 0.04), M.sign, x0, padH / 2, 0); pad.receiveShadow = true; pad.castShadow = true; sc.add(pad);
    sc.add(shadow(W + 0.7, PAD_D + 0.8, 0.12, x0, 0));
    // epoxy floor: soft pool of light, painted safety line, walkway hatch at the front
    const ppu = Math.min(lite ? 96 : 150, 2048 / W) /* phone: ~74 css px per metre × DPR 1.5 → 96 texels is enough */, cw = Math.round(W * ppu), ch = Math.round(PAD_D * ppu);
    const floor = tex(cw, ch, (g, w, h) => {
      g.fillStyle = dark ? "#132b2d" : "#eef2f6"; g.fillRect(0, 0, w, h);
      const rg = g.createRadialGradient(w / 2, h * 0.5, 0, w / 2, h * 0.5, Math.max(w, h) * 0.62);
      rg.addColorStop(0, dark ? "rgba(120,220,210,.16)" : "rgba(255,255,255,1)"); rg.addColorStop(1, dark ? "rgba(0,0,0,0)" : "rgba(226,232,240,0)");
      g.fillStyle = rg; g.fillRect(0, 0, w, h);
      const u = ppu, inset = 0.14 * u, lw = Math.max(2, 0.045 * u);
      g.strokeStyle = yellow; g.lineWidth = lw; rr(g, inset, inset, w - inset * 2, h - inset * 2, 0.08 * u); g.stroke();
      // lane line in front of the conveyor (white, dashed)
      g.strokeStyle = dark ? "rgba(220,240,240,.35)" : "rgba(148,163,184,.55)"; g.lineWidth = Math.max(1.5, 0.025 * u); g.setLineDash([0.22 * u, 0.14 * u]);
      const ly = (BELT_Z + 0.32 + PAD_D / 2) * u; g.beginPath(); g.moveTo(inset * 1.8, ly); g.lineTo(w - inset * 1.8, ly); g.stroke(); g.setLineDash([]);
      // v9: an empty work bay says so, calmly, on its floor (the chip below says it too)
      if (i > 0 && i < N - 1 && !(zn.count > 0)) { g.save(); g.fillStyle = dark ? "rgba(200,230,230,.34)" : "rgba(71,85,105,.42)"; g.font = `700 ${0.34 * u}px ${font}`; g.textAlign = "center"; g.textBaseline = "middle"; try { g.letterSpacing = `${0.08 * u}px`; } catch { /* older canvas */ } g.fillText("EMPTY", w / 2, h * 0.55); g.restore(); }
      // walkway hatch at the front edge
      g.save(); g.beginPath(); g.rect(inset * 1.6, h - inset - 0.2 * u, w - inset * 3.2, 0.14 * u); g.clip();
      g.strokeStyle = dark ? "rgba(214,178,58,.45)" : "rgba(234,179,8,.55)"; g.lineWidth = 0.04 * u;
      for (let x = -h; x < w + h; x += 0.14 * u) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 0.4 * u, h - 0.4 * u); g.stroke(); }
      g.restore();
    });
    const fl = mesh(new THREE.PlaneGeometry(W - 0.04, PAD_D - 0.04), new THREE.MeshStandardMaterial({ map: floor, roughness: 0.38, metalness: 0.0, envMapIntensity: 0.8 }), x0, padY + 0.001, 0);
    fl.rotation.x = -Math.PI / 2; fl.receiveShadow = true; sc.add(fl);
    // low glass partitions: back wall + side walls (middle of the bay, the conveyor runs behind)
    const back = mesh(RB(W - 0.12, WALL_H, 0.03, 0.012), M.glass, x0, padY + WALL_H / 2, WALL_Z); back.renderOrder = 7; sc.add(back);
    const rail = (len, x, z, rotY = 0) => { const m = mesh(RB(len, 0.035, 0.045, 0.012), M.metal, x, padY + WALL_H + 0.012, z); m.rotation.y = rotY; m.castShadow = true; sc.add(m); };
    rail(W - 0.1, x0, WALL_Z);
    const led = mesh(new THREE.BoxGeometry(W - 0.3, 0.012, 0.012), M.led, x0, padY + WALL_H + 0.036, WALL_Z); sc.add(led);
    const SW0 = BELT_Z + 0.36, SW1 = 0.55, SL = SW1 - SW0;
    for (const sx of [-1, 1]) {
      const wx = x0 + sx * (W / 2 - 0.05);
      const side = mesh(RB(0.03, WALL_H * 0.86, SL, 0.012), M.glass, wx, padY + WALL_H * 0.43, SW0 + SL / 2); side.renderOrder = 7; sc.add(side);
      rail(SL, wx, SW0 + SL / 2, Math.PI / 2);
      for (const pz of [SW0, SW1, WALL_Z]) { const p = mesh(RB(0.05, WALL_H + 0.03, 0.05, 0.012), M.metal, wx, padY + (WALL_H + 0.03) / 2, pz); p.castShadow = true; sc.add(p); }
    }
    // header sign on the plinth's front face: department name + head, white on navy
    const sw = W - 0.08, sh = padH - 0.06, scw = Math.min(2048, Math.round(sw * (lite ? 140 : 220))), sch = Math.round(scw * sh / sw);
    const signTex = tex(scw, sch, (g, w, h) => {
      const name = String(zn.label || zn.k).toUpperCase(); let head = zn.head || "";
      g.fillStyle = C[zn.tone] || C.idle; if (zn.tone === "idle") g.globalAlpha = 0.45; rr(g, h * 0.22, h * 0.26, h * 0.1, h * 0.48, h * 0.05); g.fill(); g.globalAlpha = 1;
      let fs = h * 0.6; g.textBaseline = "middle";
      const sp = () => fs * 0.1;
      const measure = () => { g.font = `800 ${fs}px ${font}`; const nw = [...name].reduce((a, c) => a + g.measureText(c).width + sp(), 0); g.font = `500 ${fs * 0.82}px ${font}`; return nw + (head ? g.measureText("   " + head).width : 0); };
      const avail = w - h * 0.62;
      if (measure() > avail && head) head = ""; // the name stays big; the head is in the tag + summary too
      // v8: the head's name only when it renders at 11 px or more on this screen (else it is in the tag + summary)
      const ppu = Math.max(1, host.clientWidth || 1000) * 0.96 / TOT, pxPerTexel = (sh * ppu * 0.91) / h;
      if (head && fs * 0.82 * pxPerTexel < 11) head = "";
      if (measure() > avail) fs *= avail / measure();
      let x = h * 0.5; g.font = `800 ${fs}px ${font}`; g.fillStyle = "#ffffff";
      for (const c of name) { g.fillText(c, x, h / 2 + 1); x += g.measureText(c).width + sp(); }
      if (head) { g.font = `500 ${fs * 0.82}px ${font}`; g.fillStyle = dark ? "rgba(170,225,220,.95)" : "rgba(191,219,254,.98)"; g.fillText("   " + head, x, h / 2 + 1); }
    });
    const face = mesh(new THREE.PlaneGeometry(sw, sh), new THREE.MeshBasicMaterial({ map: signTex, transparent: true, toneMapped: false }), x0, padH / 2, PAD_D / 2 + 0.003);
    sc.add(face);
    // top edge highlight: a thin LED line along the plinth lip
    sc.add(mesh(new THREE.BoxGeometry(W - 0.1, 0.01, 0.01), M.led, x0, padH - 0.012, PAD_D / 2 + 0.006));
    // bay andon on the back-right post
    const ba = andon(1.45, 0.78); ba.g.position.set(x0 + W / 2 - 0.05, padY, WALL_Z); ba.set(zn.tone === "idle" ? null : zn.tone); sc.add(ba.g); bayAndons.push(ba);
  });

  // ---- conveyor along the back of the whole line (moves only when asked) ----
  const beltTex = tex(256, 64, (g, w, h) => {
    g.fillStyle = dark ? "#0f1f21" : "#3b4656"; g.fillRect(0, 0, w, h);
    g.fillStyle = dark ? "rgba(140,200,195,.16)" : "rgba(255,255,255,.12)";
    for (let x = 0; x < w; x += 32) { g.fillRect(x, 0, 3, h); }
    g.fillStyle = dark ? "rgba(140,200,195,.22)" : "rgba(255,255,255,.2)";
    for (let x = 8; x < w; x += 64) { g.beginPath(); g.moveTo(x, h * 0.25); g.lineTo(x + 14, h / 2); g.lineTo(x, h * 0.75); g.lineTo(x + 6, h * 0.75); g.lineTo(x + 20, h / 2); g.lineTo(x + 6, h * 0.25); g.fill(); }
  });
  beltTex.wrapS = THREE.RepeatWrapping; const BL = TOT - 0.4; beltTex.repeat.set(BL / 1.2, 1);
  const beltY = padY + 0.2;
  const frameM = mesh(RB(BL + 0.08, 0.1, 0.42, 0.03), M.metal, 0, beltY - 0.06, BELT_Z); frameM.castShadow = true; frameM.receiveShadow = true; sc.add(frameM);
  const belt = mesh(new THREE.PlaneGeometry(BL, 0.34), new THREE.MeshStandardMaterial({ map: beltTex, roughness: 0.7, metalness: 0.05 }), 0, beltY + 0.002, BELT_Z);
  belt.rotation.x = -Math.PI / 2; belt.receiveShadow = true; sc.add(belt);
  for (const sz of [-1, 1]) { const g2 = mesh(RB(BL + 0.08, 0.05, 0.03, 0.01), M.metal, 0, beltY + 0.02, BELT_Z + sz * 0.2); sc.add(g2); }
  const legH = beltY - 0.1 - padY, legGeo = RB(0.05, legH, 0.05, 0.01);
  for (let x = -BL / 2 + 0.3; x <= BL / 2 - 0.2; x += 2.2) for (const sz of [-1, 1]) sc.add(mesh(legGeo, M.dark, x, padY + legH / 2, BELT_Z + sz * 0.17));
  // roller drums at both ends
  for (const ex of [-BL / 2, BL / 2]) { const d = mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.4, 20), M.metal, ex, beltY - 0.04, BELT_Z); d.rotation.x = Math.PI / 2; sc.add(d); }

  // ---- machine placement ----
  const holder = new THREE.Group(); holder.position.y = padY; sc.add(holder);
  for (const g of units.values()) holder.add(g);
  const rowZ = (row, rows) => (rows === 2 ? (row === 0 ? 0.62 : -0.32) : 0.2);
  const layoutZone = (z, animate) => {
    const list = inZone(z); if (!list.length) return;
    const grid = gridOf(list);
    for (const c of grid.cells) {
      const g = units.get(c.id);
      g.userData.tx = ZC[z] + c.x;
      g.userData.tz = rowZ(c.row, grid.rows); g.userData.ts = grid.scale;
      if (!animate) { g.position.x = g.userData.tx; g.position.z = g.userData.tz; g.scale.setScalar(grid.scale); }
    }
  };
  for (let z = 1; z < N - 1; z++) layoutZone(z, false);

  // ---- Rack bay: a real rack, labelled crates ----
  const rack = new THREE.Group(); rack.position.set(ZC[0], padY, 0.05); sc.add(rack);
  const RW = 1.72, RH = 1.25, RD = 0.72;
  const up = RB(0.055, RH, 0.055, 0.015);
  for (const x of [-RW / 2, RW / 2]) for (const z of [-RD / 2, RD / 2]) { const m = mesh(up, M.sign, x, RH / 2, z); /* v9: solid navy uprights (was pale) */ m.castShadow = true; rack.add(m); }
  const shelf = RB(RW + 0.06, 0.035, RD + 0.04, 0.012);
  for (const y of [0.1, 0.6, 1.1]) { const m = mesh(shelf, M.metal, 0, y, 0); m.castShadow = true; m.receiveShadow = true; rack.add(m); }
  const crateLabel = tex(128, 64, (g, w, h) => { g.fillStyle = "#fff"; g.fillRect(0, 0, w, h); g.fillStyle = "#1e3a8a"; g.font = `700 26px ${font}`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("PARTS", w / 2, h / 2); });
  const crateGeo = RB(0.46, 0.32, 0.5, 0.04), labGeo = new THREE.PlaneGeometry(0.27, 0.13);
  const labMat = new THREE.MeshBasicMaterial({ map: crateLabel, toneMapped: false });
  const nCrates = Math.max(0, Math.min(6, rackCount));
  for (let i = 0; i < nCrates; i++) {
    const row = i < 3 ? 0 : 1, col = i % 3;
    const y = (row === 0 ? 0.12 : 0.62) + 0.16, x = (col - 1) * 0.54;
    const c = mesh(crateGeo, M.crate, x, y, 0.02); c.castShadow = true; c.receiveShadow = true; rack.add(c); rack.add(mesh(labGeo, labMat, x, y, 0.283));
  }
  rack.add(shadow(2.5, 1.2, 0.26));

  // ---- Ready bay: the ready machines' own photos + a green "✓ Ready" plate ----
  const readyG = new THREE.Group(); readyG.position.set(ZC[N - 1], padY, 0.05); sc.add(readyG);
  const shown = ready.slice(0, 3);
  shown.forEach((rm, i) => {
    const x = (i - (shown.length - 1) / 2) * 0.72, s = shown.length > 1 ? 0.6 : 0.95;
    if (rm.photo && rm.photo.image) { const { w, h } = cardSize(rm.photo.aspect); const pc = photoCard(rm.photo, w * s, h * s); pc.grp.position.set(x, 0, -i * 0.05); readyG.add(pc.grp); }
    else { const sl = silhouette(rm.family, BOX_W * 0.8); sl.obj.scale.setScalar(s); sl.obj.position.x = x; readyG.add(sl.obj); }
    readyG.add(shadow(1.0, 0.55, 0.24, x, 0));
  });
  const plateTex = tex(320, 96, (g, w, h) => {
    g.fillStyle = shown.length ? "#15803d" : (dark ? "#24403f" : "#94a3b8"); rr(g, 0, 0, w, h, 22); g.fill();
    g.fillStyle = "#fff"; g.font = `700 44px ${font}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(shown.length ? "✓ Ready" : "None today", w / 2, h / 2 + 2);
  });
  const plate = mesh(new THREE.PlaneGeometry(0.95, 0.285), new THREE.MeshBasicMaterial({ map: plateTex, toneMapped: false, transparent: true }), 0, 0.17, 0.92);
  plate.rotation.x = -0.5; readyG.add(plate);

  // ---- phone: one draw call per material (static scene) ----
  const merged = []; let joinedFrom = 0; // laptop: meshes joined into merged (info(), e2e)
  // perf/dashboard-3d-lcp: runs in its own task before the shaders are compiled (first-frame chain).
  const mergeLite = () => {
    if (!lite || !run) return;
    sc.updateMatrixWorld(true);
    const groups = new Map();
    sc.traverse((o) => {
      if (o.isSprite) { o.visible = false; return; } // glow halos: not on a phone
      if (!o.isMesh || !o.visible) return;
      const k = o.material.uuid + "|" + o.renderOrder;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(o);
    });
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const geos = list.map((m) => {
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const a of Object.keys(g.attributes)) if (a !== "position" && a !== "normal" && a !== "uv") g.deleteAttribute(a);
        g.clearGroups(); g.applyMatrix4(m.matrixWorld); return g;
      });
      const one = mergeGeometries(geos, false); geos.forEach((g) => g.dispose());
      if (!one) continue;
      const mm = new THREE.Mesh(one, list[0].material); mm.renderOrder = list[0].renderOrder; mm.matrixAutoUpdate = false; mm.userData.noPick = true;
      sc.add(mm); merged.push(mm);
      for (const m of list) m.visible = false; // kept (hidden) for tap picking; raycasts ignore visibility
    }
  };

  // ---- laptop / TV (perf/dashboard-3d-lcp, 2026-12-11): the static line (plinths, rails,
  // posts, conveyor legs, rack, LED lips, bay andon parts) is joined into one draw call per
  // opaque material + shadow setting. The machines (they glide, fade, change lamps) and
  // every see-through part (glass, shadows, glows — drawn back to front) stay as they are,
  // so the picture is the same. The originals stay, hidden (dispose path unchanged).
  // Runs in its own task before the shaders are compiled (see the first-frame chain).
  const mergeStatic = () => {
    if (lite || !run) return;
    sc.updateMatrixWorld(true);
    const groups = new Map();
    const walk = (o) => {
      if (o === holder || !o.visible) return; // machines: never joined
      if (o.isMesh && !o.isSkinnedMesh && !o.isInstancedMesh && o.material && !Array.isArray(o.material) && !o.material.transparent && o.material.depthWrite !== false) {
        const k = `${o.material.uuid}|${o.renderOrder}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}`;
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(o);
      }
      for (const c of o.children) walk(c);
    };
    walk(sc);
    for (const list of groups.values()) {
      if (list.length < 2) continue;
      const geos = list.map((m) => {
        const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
        for (const a of Object.keys(g.attributes)) if (a !== "position" && a !== "normal" && a !== "uv") g.deleteAttribute(a);
        g.clearGroups(); g.applyMatrix4(m.matrixWorld); return g;
      });
      if (geos.some((g) => !g.attributes.normal || !g.attributes.uv)) { geos.forEach((g) => g.dispose()); continue; }
      const one = mergeGeometries(geos, false); geos.forEach((g) => g.dispose());
      if (!one) continue;
      const mm = new THREE.Mesh(one, list[0].material); mm.renderOrder = list[0].renderOrder; mm.castShadow = list[0].castShadow; mm.receiveShadow = list[0].receiveShadow; mm.matrixAutoUpdate = false; mm.userData.noPick = true;
      sc.add(mm); merged.push(mm); joinedFrom += list.length;
      for (const m of list) m.visible = false;
    }
  };

  mark("dash3d-scene");
  // ---- shadow camera fitted tightly to the floor ----
  const TOPY = padY + BOX_H + 0.3;
  key.position.set(-TOT * 0.18, 14, 10); key.target.position.set(0, 0, 0);
  key.shadow.mapSize.set(2048, 512);
  { const sc2 = key.shadow.camera; const hw = TOT / 2 + 1.2; sc2.left = -hw; sc2.right = hw; sc2.top = 3.4; sc2.bottom = -3.4; sc2.near = 1; sc2.far = 60; sc2.updateProjectionMatrix(); }
  key.shadow.bias = -0.0004; key.shadow.normalBias = 0.02; key.shadow.radius = 3;

  // ---- camera: straight at the line, slightly from above (no yaw → every bay edge,
  // floor line and name plate is perfectly horizontal); a narrow lens pulled far
  // back keeps perspective distortion minimal while the plinths still read as 3D ----
  const PITCH = THREE.MathUtils.degToRad(24), YAW = 0;
  const DIR = new THREE.Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH));
  const baseLook = new THREE.Vector3(0, 0.45, 0.15);
  let dBase = 30, offY = 0, W = 1, H = 1;
  const corners = [];
  for (const x of [-TOT / 2, TOT / 2]) for (const z of [-PAD_D / 2, PAD_D / 2]) for (const y of [0, TOPY]) corners.push(new THREE.Vector3(x, y, z));
  const v = new THREE.Vector3(), sizeV = new THREE.Vector2();
  const place = (c, look, d) => { c.position.copy(look).addScaledVector(DIR, d); c.lookAt(look); c.updateMatrixWorld(); };
  const extent = (c) => { let x0 = 9, x1 = -9, y0 = 9, y1 = -9; for (const p of corners) { v.copy(p).project(c); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); } return { x0, x1, y0, y1 }; };
  // zoom state: 0 = whole line, 1 = dolly in on one machine
  let zoom = 0, zoomTarget = 0;
  const zLook = new THREE.Vector3(), curLook = new THREE.Vector3();
  const placeCam = () => {
    const e = ease(clamp01(zoom));
    curLook.copy(baseLook).lerp(zLook, e);
    place(cam, curLook, dBase * (1 - 0.56 * e));
  };
  const resize = () => {
    if (!host.clientWidth && W > 1) return; // hidden behind Line (kept mounted, 2026-12-09): keep the sized drawing buffer
    W = Math.max(1, host.clientWidth); H = Math.max(1, host.clientHeight);
    { const cur = r.getSize(sizeV); if (cur.x !== W || cur.y !== H || r.domElement.width !== Math.floor(W * r.getPixelRatio()) || r.domElement.height !== Math.floor(H * r.getPixelRatio())) r.setSize(W, H); } // same size → no buffer realloc
    for (const c of [cam, baseCam]) { c.aspect = W / H; c.fov = THREE.MathUtils.clamp(2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(12)) / c.aspect)), 3.5, 10); c.clearViewOffset(); c.updateProjectionMatrix(); }
    // distance: the smallest that keeps the line inside 96% of the width and ~62% of the height
    let lo = 1, hi = 600;
    hi = 1600; for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; place(baseCam, baseLook, mid); const ex = extent(baseCam); if (ex.x1 - ex.x0 <= 1.97 && ex.y1 - ex.y0 <= 1.6) hi = mid; /* v9: few machines → the line fills more of the card */ else lo = mid; }
    dBase = hi; place(baseCam, baseLook, dBase);
    const ex = extent(baseCam), cx = (ex.x0 + ex.x1) / 2;
    offY = Math.round((-0.95 - ex.y0) * H / 2); // sit the floor on the bottom edge; tags + header use the top band
    const offX = Math.round(cx * W / 2);
    for (const c of [cam, baseCam]) { c.setViewOffset(W, H, offX, offY, W, H); c.updateProjectionMatrix(); }
    place(baseCam, baseLook, dBase); placeCam(); kick();
  };

  const project = (c, x, y, z = 0) => { v.set(x, y, z).project(c); return { x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H }; };
  const zoneScreen = () => zones.map((_, i) => { const z = PAD_D / 2; const a = project(baseCam, ZC[i] - ZW[i] / 2, 0, z), b = project(baseCam, ZC[i] + ZW[i] / 2, 0, z); return { x: (a.x + b.x) / 2, w: b.x - a.x, y: Math.max(a.y, b.y) }; });
  const machineScreen = () => ids.map((id) => { const g = units.get(id), top = project(cam, g.position.x, padY + g.position.y + 0.06 + g.userData.h * g.scale.y, g.position.z); return { sn: id, x: top.x, y: top.y }; });

  // ---- picking + "interacting" (the conveyor runs while the pointer is on the scene) ----
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(); let hovered = null, picked = null, inside = false;
  const zone = host.parentElement || host;
  const hitAt = (e) => {
    const b = r.domElement.getBoundingClientRect(); ndc.set(((e.clientX - b.left) / b.width) * 2 - 1, -((e.clientY - b.top) / b.height) * 2 + 1);
    ray.setFromCamera(ndc, cam); const hit = ray.intersectObjects(parts, true).find((h) => !h.object.userData.noPick);
    let o = hit && hit.object; while (o && !o.userData.sn) o = o.parent; return o || null;
  };
  const focusOn = () => { if (lite) return; /* phone: merged scene, the tag shows the focus */ const f = picked || hovered; for (const g of units.values()) g.userData.fadeT = !f || g === f ? 1 : 0.28; };
  const setHover = (o) => {
    if (o === hovered) return; hovered = o; r.domElement.style.cursor = o ? "pointer" : "";
    focusOn(); if (onHover) onHover(o ? o.userData.sn : null); kick();
  };
  // A finger never hovers: a swipe must not start fades or the conveyor (0 frames while scrolling).
  const onMove = (e) => { if (e.pointerType !== "touch") setHover(hitAt(e)); }, onLeave = () => setHover(null);
  const onClick = (e) => { const o = hitAt(e); if (o) pick(o.userData.sn); else if (picked) { pick(null); if (onPick) onPick(null); } };
  const onEnter = (e) => { if (e.pointerType === "touch") return; inside = true; kick(); }, onExit = () => { inside = false; };
  r.domElement.addEventListener("pointermove", onMove);
  r.domElement.addEventListener("pointerleave", onLeave);
  r.domElement.addEventListener("click", onClick);
  zone.addEventListener("pointerenter", onEnter); zone.addEventListener("pointerleave", onExit);
  const pick = (sn) => {
    const o = sn == null ? null : units.get(String(sn)) || null;
    picked = o; focusOn();
    if (o && !lite) { zLook.set(o.position.x + 0.95 * o.scale.x, padY + o.userData.h * o.scale.y * 0.5, o.position.z); zoomTarget = 1; } else zoomTarget = 0; // phone: no dolly (the stage is wider than the screen)
    kick(); if (o && onPick) onPick(String(sn));
  };

  // ---- data changes: a dept change glides; the conveyor runs ~3 s ----
  const glides = new Map(); const DUR = 1.4;
  let beltUntil = lite ? 0 : performance.now() + INTRO * 1000; // phone: idle right after the first frame
  function update(next) {
    if (!run) return false;
    const nextIds = next.map((m) => String(m.id));
    if (nextIds.length !== ids.length || nextIds.some((id) => !units.has(id))) return false;
    // phone: the scene is merged — any visible change remounts (rare; no glide)
    if (lite) { const same = next.every((m) => zoneOf.get(String(m.id)) === m.z && units.get(String(m.id)).userData.ringKey === ringKeyOf(m.state, m.share)); if (same) kick(); return same; }
    const trial = new Map(zoneOf); let moved = false;
    for (const m of next) { const id = String(m.id); if (zoneOf.get(id) !== m.z) { trial.set(id, m.z); moved = true; } }
    if (moved) for (let z = 1; z < N - 1; z++) if (Math.abs(widthOf(z, trial) - ZW[z]) > 1e-6) return false; // bays change → remount
    let changed = moved;
    for (const m of next) { const g = units.get(String(m.id)), before = g.userData.ringKey; setRing(g, m.state, m.share); if (g.userData.ringKey !== before) changed = true; }
    if (changed && !reduce) beltUntil = performance.now() + AFTER_CHANGE * 1000;
    if (!moved) { kick(); return true; }
    const now = performance.now(), touched = new Set();
    for (const m of next) { const id = String(m.id); if (zoneOf.get(id) !== m.z) { touched.add(zoneOf.get(id)); touched.add(m.z); zoneOf.set(id, m.z); const g = units.get(id); glides.set(id, { fx: g.position.x, fz: g.position.z, t0: now }); } }
    for (const z of touched) layoutZone(z, true);
    kick(); return true;
  }

  let run = true, visible = true, raf = 0, lastFrame = 0;
  function frame(now) {
    raf = 0; if (!run || !visible || document.hidden) { lastFrame = 0; return; }
    const dt = Math.min(0.05, (now - (lastFrame || now)) / 1000); lastFrame = now;
    let moving = false, shadowsMoved = false;
    const beltOn = !reduce && (inside || now < beltUntil || glides.size > 0);
    if (beltOn) { beltTex.offset.x -= dt * 0.22; moving = true; }
    for (const [id, gl] of glides) {
      const g = units.get(id), k = reduce ? 1 : clamp01((now - gl.t0) / 1000 / DUR), e = ease(k);
      g.position.x = gl.fx + (g.userData.tx - gl.fx) * e; g.position.z = gl.fz + (g.userData.tz - gl.fz) * e; g.position.y = Math.sin(Math.PI * e) * 0.14;
      if (k >= 1) { glides.delete(id); g.position.set(g.userData.tx, 0, g.userData.tz); } else moving = true;
      shadowsMoved = true;
    }
    const sp = reduce ? 1 : Math.min(1, dt * 10);
    for (const g of units.values()) {
      if (glides.has(g.userData.sn)) continue;
      if (Math.abs(g.position.x - g.userData.tx) > 0.001 || Math.abs(g.position.z - g.userData.tz) > 0.001) { g.position.x += (g.userData.tx - g.position.x) * sp; g.position.z += (g.userData.tz - g.position.z) * sp; moving = shadowsMoved = true; }
      if (Math.abs(g.scale.x - g.userData.ts) > 0.001) { g.scale.setScalar(g.scale.x + (g.userData.ts - g.scale.x) * sp); moving = shadowsMoved = true; }
      const tgt = !lite && (g === hovered || g === picked) ? 0.08 : 0;
      if (Math.abs(g.position.y - tgt) > 0.001) { g.position.y += (tgt - g.position.y) * sp; moving = shadowsMoved = true; }
      if (Math.abs(g.userData.fade - g.userData.fadeT) > 0.005) {
        g.userData.fade += (g.userData.fadeT - g.userData.fade) * sp;
        for (const m of g.userData.mats) m.opacity = g.userData.fade * (m.userData.base ?? 1);
        moving = true;
      }
    }
    if (Math.abs(zoom - zoomTarget) > 0.002) { zoom += (zoomTarget - zoom) * (reduce ? 1 : Math.min(1, dt * 4.2)); if (Math.abs(zoom - zoomTarget) <= 0.002) zoom = zoomTarget; placeCam(); moving = true; }
    if (shadowsMoved) r.shadowMap.needsUpdate = true;
    r.render(sc, cam);
    api.frames++;
    if (api.onFrame) api.onFrame();
    if (api.frames === 1) { pinPrograms(own); try { performance.mark("dash3d-first"); } catch { /* old browser */ } if (api.onFirst) api.onFirst(); }
    if (moving) raf = requestAnimationFrame(frame); // idle → no loop
    else lastFrame = 0;
  }
  let compiled = false; // true once the shaders are compiled (first frame waits for it)
  function kick() { if (!raf && run && visible && compiled) raf = requestAnimationFrame(frame); }
  const ro = new ResizeObserver(resize); ro.observe(host);
  const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; kick(); }); io.observe(host);
  const onVis = () => kick(); document.addEventListener("visibilitychange", onVis);
  resize();
  // Compile every shader before the first draw, off the critical path where the
  // browser supports parallel compile (KHR_parallel_shader_compile).
  {
    const SLICE_MS = 12; // perf/dashboard-3d-lcp: work per task before yielding to the page
    const go = () => { if (!run || compiled) return; compiled = true; try { performance.mark("dash3d-compiled"); } catch { /* old browser */ } kick(); };
    // Own poll instead of compileAsync(): that one throws from a timer if the scene is
    // disposed mid-compile (leaving the 3D view early). Without the parallel-compile
    // extension the driver links on first use, so the first draw just follows a yield.
    const compileAll = () => {
      if (!run || compiled) return;
      const mats = r.compile(sc, cam), par = r.extensions.has("KHR_parallel_shader_compile");
      const check = () => {
        if (!run) return;
        for (const m of mats) { const pg = r.properties.get(m).currentProgram; if (pg && pg.isReady && !pg.isReady()) { setTimeout(check, 16); return; } }
        go();
      };
      // perf/dashboard-3d-lcp (2026-12-11): without the parallel-compile extension the
      // driver linked all ~16 programs inside the first frame (one ~0.35 s freeze headless).
      // Now each program is linked in its own short task (getUniforms() = the link the
      // first draw does anyway), then the first frame draws. Same programs, same look.
      const progs = par ? [] : [...new Set([...mats].map((m) => r.properties.get(m).currentProgram).filter((pg) => pg && pg.getUniforms))];
      const linkNext = () => {
        if (!run) return;
        const t0 = performance.now();
        while (progs.length) { // a few programs per task while each is quick; a slow driver gets one per task
          const pg = progs.shift();
          try { pg.getUniforms(); } catch { /* the first frame links it */ }
          if (progs.length && performance.now() - t0 > SLICE_MS) { setTimeout(linkNext, 0); return; }
        }
        go();
      };
      setTimeout(par ? check : linkNext, 0);
    };
    // perf/dashboard-3d-lcp: one short task per step (environment, static join, compile,
    // each texture upload), so the tap never waits on one long freeze. Any failure → the
    // old path (draw at once; three.js does the same work inside the first frame).
    const steps = [makeEnv, mergeLite, mergeStatic, ...textures.map((t) => () => { if (t !== envTex) r.initTexture(t); })];
    const nextStep = () => {
      if (!run || compiled) return;
      const t0 = performance.now();
      try {
        while (steps.length) { steps.shift()(); if (performance.now() - t0 > SLICE_MS) { setTimeout(nextStep, 0); return; } } // quick steps share a task
        compileAll();
      } catch { try { makeEnv(); } catch { /* no env */ } go(); }
    };
    setTimeout(nextStep, 0);
  }

  const api = {
    update, zoneScreen, machineScreen, kick, pick, onFrame: null, frames: 0, span: TOT, lite,
    layout: () => { if (run && api.onFrame) api.onFrame(); }, // re-place the HTML tags without drawing a WebGL frame
    onFirst: null,
    // Swap a photo's small cut-out for the full one (same aspect; new texture, old one disposed).
    setPhoto(oldPhoto, newPhoto) {
      const mats = photoMats.get(oldPhoto); if (!run || !mats || !newPhoto || !newPhoto.image) return false;
      const map = photoTexOf(newPhoto.image), old = new Set();
      for (const m of mats) { if (m.map) old.add(m.map); m.map = map; }
      for (const t of old) { t.dispose(); const i = textures.indexOf(t); if (i >= 0) textures.splice(i, 1); }
      photoMats.delete(oldPhoto); photoMats.set(newPhoto, mats); kick(); return true;
    },
    setHover: (sn) => setHover(sn ? units.get(String(sn)) || null : null),
    isZoomed: () => zoomTarget === 1,
    info: () => ({ calls: r.info.render.calls, triangles: r.info.render.triangles, geometries: r.info.memory.geometries, textures: r.info.memory.textures, dpr: r.getPixelRatio(), shadows: r.shadowMap.enabled, safe, programs: (r.info.programs || []).length, joined: lite ? 0 : merged.length, joinedFrom }),
    stop() {
      if (!run) return;
      run = false; cancelAnimationFrame(raf); raf = 0;
      r.domElement.removeEventListener("webglcontextlost", onCtxLost); // our own forceContextLoss() below (or a later shared-renderer teardown) is not a failure
      ro.disconnect(); io.disconnect(); document.removeEventListener("visibilitychange", onVis);
      r.domElement.removeEventListener("pointermove", onMove);
      r.domElement.removeEventListener("pointerleave", onLeave);
      r.domElement.removeEventListener("click", onClick);
      zone.removeEventListener("pointerenter", onEnter); zone.removeEventListener("pointerleave", onExit);
      const mats = new Set(), geos = new Set();
      sc.traverse((o) => { if (o.geometry) geos.add(o.geometry); const m = o.material; if (m) (Array.isArray(m) ? m : [m]).forEach((x) => mats.add(x)); });
      for (const g of geos) g.dispose();
      for (const m of mats) { if (m.map) m.map.dispose(); m.dispose(); }
      for (const m of [...Object.values(M), ...Object.values(lampOn), ...Object.values(lampOff), ...Object.values(haloMat), ...Object.values(arcMat), trackMat, ...shadowMats.values(), ...Object.values(glowMats)]) m.dispose();
      for (const t of textures) t.dispose();
      for (const g of [lampGeo, capGeo, poleGeo, trackGeo, ...geoCache.values()]) g.dispose();
      if (key.shadow.map) key.shadow.map.dispose();
      sc.environment = null; sc.clear();
      if (own && shared === own) {
        // Shared renderer: kept (context, compiled programs, environment texture) and detached
        // blank; the next 3D view re-attaches it. Its render lists / shadow map are released.
        pinPrograms(own);
        try { r.setRenderTarget(null); r.setClearColor(0x000000, 0); r.clear(); } catch { /* context lost */ }
        if (r.domElement.parentNode) r.domElement.parentNode.removeChild(r.domElement);
        own.busy = false;
        if (own.lost) teardownShared(); // the context was lost: never reuse it
        return;
      }
      r.dispose(); r.forceContextLoss();
      if (r.domElement.parentNode) r.domElement.parentNode.removeChild(r.domElement);
    },
  };
  return api;
}

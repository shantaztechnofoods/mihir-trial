// src/modules/machine-tracker/machine3dScene.js — renderer for the Machine
// "3D view" (owner approved 2026-12-06). Loaded ONLY by dynamic import() after
// the worker taps "View in 3D", so three.js stays out of the Machine Tracker
// chunk. Display only: it reads nothing from the ERP's data.
//
// Rules (shantaz-erp-3d): IBL (RoomEnvironment) + one key light, ACES tone
// mapping, sRGB, DPR capped, one soft contact shadow, frames drawn ONLY while
// the model moves (drag, spring-back, intro), turn clamped to ±90° with a small
// tilt (machine3dControls.js), no zoom, prefers-reduced-motion → no intro and
// no spring animation, context loss → onLost() so the sheet shows the 2D
// picture again, and stop() disposes every GPU resource.
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { buildMachineModel } from "./machine3dModel.js";
import { HOME, clampRotation, dragRotation, stepRotation, isSettled, keyRotation, cappedPixelRatio } from "./machine3dControls.js";

const HOME_YAW = -0.55; // home view = a front three-quarter look

/**
 * mountMachine3D(host, { labels, dark, reduce, lite, onReady, onLost })
 *   host   — element the canvas fills (position: relative)
 *   labels — { [partKey]: HTMLElement } pins positioned over the canvas
 * Returns { stop(), reset() } or throws if WebGL cannot start.
 */
export function mountMachine3D(host, { labels = {}, dark = false, reduce = false, lite = false, onReady, onLost } = {}) {
  const r = new THREE.WebGLRenderer({ antialias: !lite, alpha: true, powerPreference: lite ? "default" : "high-performance" });
  r.setPixelRatio(cappedPixelRatio(window.devicePixelRatio, lite));
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = dark ? 1.15 : 1.02;
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.shadowMap.enabled = !lite;
  r.shadowMap.type = THREE.PCFSoftShadowMap;
  const cv = r.domElement;
  cv.className = "m3d-canvas";
  cv.setAttribute("aria-hidden", "true");
  host.prepend(cv);

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(r);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  pmrem.dispose();
  scene.environment = envTex;

  const key = new THREE.DirectionalLight(0xffffff, dark ? 1.7 : 1.5);
  key.position.set(2.2, 3.6, 2.6);
  key.castShadow = !lite;
  key.shadow.mapSize.set(1024, 1024);
  Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 1.4, bottom: -1.4, near: 0.5, far: 8 });
  key.shadow.camera.updateProjectionMatrix();
  key.shadow.radius = 4;
  key.shadow.bias = -0.0006;
  scene.add(key, key.target);

  const model = buildMachineModel({ lite });
  const pivot = new THREE.Group();
  pivot.add(model.group);
  model.group.position.set(-model.center.x, 0, -model.center.z);
  scene.add(pivot);

  // Soft contact shadow (cheap, also on phones) + a shadow-only floor.
  const sc = document.createElement("canvas"); sc.width = sc.height = 128;
  const g = sc.getContext("2d"), rg = g.createRadialGradient(64, 64, 4, 64, 64, 64);
  rg.addColorStop(0, dark ? "rgba(0,0,0,.55)" : "rgba(15,23,42,.34)"); rg.addColorStop(1, "rgba(15,23,42,0)");
  g.fillStyle = rg; g.fillRect(0, 0, 128, 128);
  const shTex = new THREE.CanvasTexture(sc);
  const shGeo = new THREE.PlaneGeometry(2.4, 1.7), shMat = new THREE.MeshBasicMaterial({ map: shTex, transparent: true, depthWrite: false });
  const contact = new THREE.Mesh(shGeo, shMat); contact.rotation.x = -Math.PI / 2; contact.position.y = 0.001; scene.add(contact);
  const floorGeo = new THREE.PlaneGeometry(6, 6), floorMat = new THREE.ShadowMaterial({ opacity: dark ? 0.3 : 0.14 });
  const floor = new THREE.Mesh(floorGeo, floorMat); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
  if (!lite) scene.add(floor);

  const cam = new THREE.PerspectiveCamera(30, 1, 0.1, 30);
  const target = new THREE.Vector3(0, model.center.y - 0.02, 0);
  let dist = 4, W = 1, H = 1;
  const fit = () => {
    W = Math.max(1, host.clientWidth); H = Math.max(1, host.clientHeight);
    r.setSize(W, H, false);
    cam.aspect = W / H;
    const vf = THREE.MathUtils.degToRad(cam.fov) / 2, hf = Math.atan(Math.tan(vf) * cam.aspect);
    dist = (model.radius * 1.08) / Math.sin(Math.min(vf, hf)); // whole machine in view at every turn
    cam.updateProjectionMatrix();
  };

  // Rotation state: cur → target with a damped spring.
  let cur = { ...HOME }, vel = { azimuth: 0, polar: 0 }, goal = { ...HOME };
  if (!reduce) cur = clampRotation({ azimuth: 0.7, polar: HOME.polar }); // intro: a short ease into the home view
  const placeCam = () => {
    const yaw = HOME_YAW + cur.azimuth;
    cam.position.set(
      target.x + dist * Math.sin(yaw) * Math.cos(cur.polar),
      target.y + dist * Math.sin(cur.polar),
      target.z + dist * Math.cos(yaw) * Math.cos(cur.polar));
    if (settleK < 1) cam.position.sub(target).multiplyScalar(1 + 0.12 * (1 - settleK)).add(target); // intro: one dolly-in settle
    cam.lookAt(target);
  };

  // Depth pack (2026-12-15): one 1.2 s camera settle (power4.out) on open, then frames stop.
  let settleT = 0, settleK = reduce ? 1 : 0;
  const v = new THREE.Vector3();
  const pins = model.parts.map((p) => ({ ...p, el: labels[p.key] })).filter((p) => p.el);
  const placePins = () => {
    pivot.updateMatrixWorld();
    const placed = [];
    for (const p of pins) {
      v.copy(p.anchor).applyMatrix4(model.group.matrixWorld).project(cam);
      const hw = (p.el.offsetWidth || 90) / 2 + 6, hh = (p.el.offsetHeight || 28);
      let x = Math.max(hw, Math.min(W - hw, ((v.x + 1) / 2) * W));
      let y = Math.max(hh + 4, Math.min(H - 8, ((1 - v.y) / 2) * H));
      // never overlap: push down past any pin already placed in the same column
      for (const q of placed) if (Math.abs(q.x - x) < q.hw + hw && Math.abs(q.y - y) < hh + 4) y = q.y + hh + 6;
      y = Math.min(H - 8, y);
      placed.push({ x, y, hw });
      p.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    }
  };

  let raf = 0, dragging = false, dead = false, first = true, last = 0, backTimer = 0;
  const frame = (now) => {
    raf = 0; if (dead) return;
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 1 / 60; last = now; // slow device: same speed, small sub-steps
    let busy = dragging;
    if (settleK < 1) { settleT += dt; settleK = 1 - Math.pow(1 - Math.min(1, settleT / 1.2), 4); busy = true; }
    if (reduce) { cur = clampRotation(goal); vel = { azimuth: 0, polar: 0 }; }
    else {
      // drag: follows the finger closely; release / intro: soft spring
      const opt = dragging ? { stiffness: 140, damping: 22 } : { stiffness: 26, damping: 10 };
      for (let left = dt; left > 1e-6; left -= 1 / 60) ({ rotation: cur, velocity: vel } = stepRotation(cur, vel, goal, Math.min(left, 1 / 60), opt));
      if (!isSettled(cur, vel, goal)) busy = true;
    }
    placeCam(); r.render(scene, cam); placePins();
    if (first) { first = false; onReady && onReady(); }
    if (busy && !document.hidden) raf = requestAnimationFrame(frame);
    else last = 0; // idle: no frames until the next touch
  };
  const kick = () => { if (!raf && !dead && !document.hidden) raf = requestAnimationFrame(frame); };

  // ── Input: pointer (mouse + touch), keyboard. No wheel = no zoom. ──
  let px = 0, py = 0, pid = null;
  const springBack = (ms) => {
    clearTimeout(backTimer);
    if (reduce) return; // reduced motion: the model stays where the worker left it
    backTimer = setTimeout(() => { goal = { ...HOME }; kick(); }, ms);
  };
  const down = (e) => {
    if (e.button != null && e.button > 0) return;
    clearTimeout(backTimer);
    dragging = true; pid = e.pointerId; px = e.clientX; py = e.clientY;
    try { host.setPointerCapture(e.pointerId); } catch { /* ignore */ }
    host.classList.add("is-dragging"); kick();
  };
  const move = (e) => {
    if (!dragging || e.pointerId !== pid) return;
    goal = dragRotation(goal, e.clientX - px, e.clientY - py, W);
    px = e.clientX; py = e.clientY; kick();
  };
  const up = (e) => {
    if (e && pid != null && e.pointerId !== pid) return;
    dragging = false; pid = null; host.classList.remove("is-dragging");
    springBack(650); // a short look, then gently back home
    kick();
  };
  const keyd = (e) => {
    const n = keyRotation(goal, e.key); if (!n) return;
    e.preventDefault(); goal = n; springBack(1500); kick();
  };
  host.addEventListener("pointerdown", down);
  host.addEventListener("pointermove", move);
  host.addEventListener("pointerup", up);
  host.addEventListener("pointercancel", up);
  host.addEventListener("lostpointercapture", up);
  host.addEventListener("keydown", keyd);
  const onVis = () => { if (!document.hidden) kick(); };
  document.addEventListener("visibilitychange", onVis);
  const ro = new ResizeObserver(() => { fit(); kick(); });
  ro.observe(host);

  const lost = (e) => { e.preventDefault(); if (!dead) { stop(); onLost && onLost(); } };
  cv.addEventListener("webglcontextlost", lost);

  function stop() {
    if (dead) return; dead = true;
    if (raf) cancelAnimationFrame(raf); raf = 0;
    clearTimeout(backTimer);
    ro.disconnect();
    host.removeEventListener("pointerdown", down);
    host.removeEventListener("pointermove", move);
    host.removeEventListener("pointerup", up);
    host.removeEventListener("pointercancel", up);
    host.removeEventListener("lostpointercapture", up);
    host.removeEventListener("keydown", keyd);
    document.removeEventListener("visibilitychange", onVis);
    cv.removeEventListener("webglcontextlost", lost);
    model.dispose();
    [shGeo, floorGeo].forEach((x) => x.dispose());
    [shMat, floorMat].forEach((x) => x.dispose());
    shTex.dispose(); envTex.dispose();
    key.shadow.map && key.shadow.map.dispose();
    scene.clear();
    r.renderLists.dispose();
    r.dispose();
    try { r.forceContextLoss(); } catch { /* already lost */ }
    cv.remove();
  }

  fit(); placeCam();
  const go = () => { if (!dead) kick(); };
  if (r.compileAsync) r.compileAsync(scene, cam).then(go, go); else go();

  return {
    stop,
    reset() { clearTimeout(backTimer); goal = { ...HOME }; kick(); },
    info: () => ({ ...r.info.render, geometries: r.info.memory.geometries, textures: r.info.memory.textures }),
  };
}

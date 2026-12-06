// src/modules/machine-tracker/machine3dModel.js — the procedural machine shown
// in the Machine "3D view" (2026-12-06, built from the premium-3d mock).
//
// Kept on its own so a real CAD export can replace it later: any module that
// returns { group, parts, dispose } works, e.g. a GLTFLoader wrapper whose
// `parts` anchors point at named nodes of the GLB. The rest of the viewer only
// reads `group` (to show), `parts[].anchor` (label positions in group space)
// and calls `dispose()` once on close.
//
// Size: about 1.0 m tall, centred on x/z, standing on y = 0. ~6k triangles.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { MACHINE_PARTS } from "./machine3dParts.js";

export { MACHINE_PARTS };


export function buildMachineModel({ lite = false } = {}) {
  const geos = [], mats = [];
  const G = (g) => (geos.push(g), g);
  const M = (m) => (mats.push(m), m);

  const steel = M(new THREE.MeshStandardMaterial({ color: 0xdce2ea, metalness: 0.9, roughness: 0.26 }));
  const brushed = M(new THREE.MeshStandardMaterial({ color: 0xb6bfcb, metalness: 0.85, roughness: 0.42 }));
  const frame = M(new THREE.MeshStandardMaterial({ color: 0x2b3442, metalness: 0.55, roughness: 0.5 }));
  const motorPaint = M(new THREE.MeshStandardMaterial({ color: 0x1f4fd8, metalness: 0.35, roughness: 0.38 }));
  const dark = M(new THREE.MeshStandardMaterial({ color: 0x1b1f27, metalness: 0.2, roughness: 0.8 }));
  const heat = M(new THREE.MeshStandardMaterial({ color: 0xff7a1a, emissive: 0xff5a00, emissiveIntensity: 1.6, roughness: 0.5 }));
  const screen = M(new THREE.MeshStandardMaterial({ color: 0x0b1d4a, emissive: 0x2e50d6, emissiveIntensity: 0.9, roughness: 0.2 }));
  const red = M(new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.35 }));
  const green = M(new THREE.MeshStandardMaterial({ color: 0x16a34a, emissive: 0x22c55e, emissiveIntensity: 1.4 }));
  const glass = M(new THREE.MeshStandardMaterial({ color: 0x9fb4cc, metalness: 0.1, roughness: 0.08, transparent: true, opacity: 0.55 }));

  const group = new THREE.Group();
  group.name = "machine";
  const seg = lite ? 18 : 32;
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
    m.castShadow = !lite; m.receiveShadow = !lite;
    group.add(m); return m;
  };
  const box = (w, h, d, mat, x, y, z) => add(G(new THREE.BoxGeometry(w, h, d)), mat, x, y, z);
  const rbox = (w, h, d, r, mat, x, y, z) => add(G(new RoundedBoxGeometry(w, h, d, lite ? 2 : 3, r)), mat, x, y, z);
  const cyl = (rt, rb, h, mat, x, y, z, rx = 0, rz = 0, s = seg) => add(G(new THREE.CylinderGeometry(rt, rb, h, s)), mat, x, y, z, rx, 0, rz);

  // ── Frame: four legs on a skid ──
  [-0.5, 0.5].forEach((x) => [-0.3, 0.3].forEach((z) => box(0.05, 0.3, 0.05, frame, x, 0.15, z)));
  box(1.12, 0.04, 0.05, frame, 0, 0.03, -0.3); box(1.12, 0.04, 0.05, frame, 0, 0.03, 0.3);
  [-0.5, 0.5].forEach((x) => [-0.3, 0.3].forEach((z) => cyl(0.04, 0.04, 0.015, dark, x, 0.008, z, 0, 0, 12)));

  // ── Body: rounded steel cabinet with a door, window and heat strip ──
  const body = rbox(1.1, 0.48, 0.66, 0.035, steel, 0, 0.54, 0);
  rbox(0.5, 0.36, 0.02, 0.01, brushed, -0.2, 0.54, 0.335);              // door
  box(0.03, 0.14, 0.03, dark, 0.02, 0.54, 0.355);                         // handle
  rbox(0.3, 0.16, 0.012, 0.006, glass, 0.3, 0.6, 0.334);                  // window
  box(0.3, 0.02, 0.004, heat, 0.3, 0.6, 0.329);                           // glow behind window
  for (let i = 0; i < 4; i++) box(0.24, 0.012, 0.01, frame, 0.3, 0.44 - i * 0.022, 0.334); // vents
  box(1.12, 0.02, 0.68, brushed, 0, 0.79, 0);                             // top lip
  // Outlet chute at the front-left
  add(G(new THREE.BoxGeometry(0.22, 0.03, 0.3)), brushed, -0.4, 0.33, 0.44, 0.45, 0, 0);

  // ── Hopper: inverted square funnel on top ──
  const hopper = add(G(new THREE.CylinderGeometry(0.34, 0.12, 0.34, 4, 1, true)), steel, -0.12, 1.0, 0, 0, Math.PI / 4, 0);
  add(G(new THREE.CylinderGeometry(0.35, 0.35, 0.025, 4, 1)), brushed, -0.12, 1.175, 0, 0, Math.PI / 4, 0); // rim
  cyl(0.12, 0.12, 0.04, brushed, -0.12, 0.815, 0, 0, 0, 4).rotation.y = Math.PI / 4;                        // neck

  // ── Motor: blue finned cylinder on the left side with a belt guard ──
  const motor = cyl(0.11, 0.11, 0.26, motorPaint, -0.69, 0.36, -0.1, 0, Math.PI / 2);
  for (let i = 0; i < (lite ? 3 : 6); i++) cyl(0.118, 0.118, 0.012, motorPaint, -0.59 - i * 0.04, 0.36, -0.1, 0, Math.PI / 2, 24);
  cyl(0.1, 0.1, 0.03, frame, -0.835, 0.36, -0.1, 0, Math.PI / 2);         // end cap
  box(0.2, 0.025, 0.2, frame, -0.69, 0.235, -0.1);                         // mount
  box(0.06, 0.06, 0.06, dark, -0.69, 0.48, -0.1);                          // terminal box
  rbox(0.05, 0.34, 0.14, 0.015, brushed, -0.58, 0.52, -0.1);               // belt guard

  // ── Control panel: on a post at the front-right ──
  box(0.04, 0.5, 0.04, frame, 0.76, 0.5, 0.26);
  const panel = rbox(0.26, 0.32, 0.12, 0.02, steel, 0.76, 0.9, 0.26);
  const scr = add(G(new THREE.PlaneGeometry(0.16, 0.1)), screen, 0.76, 0.95, 0.321);
  scr.castShadow = false;
  cyl(0.022, 0.022, 0.03, red, 0.71, 0.83, 0.33, Math.PI / 2, 0, 16);     // emergency stop
  cyl(0.016, 0.016, 0.03, green, 0.81, 0.83, 0.33, Math.PI / 2, 0, 12);   // run lamp

  // Label anchors in group space (top/side of each part, where a pin reads well).
  const parts = [
    { key: "hopper", label: "Hopper", anchor: new THREE.Vector3(-0.12, 1.2, 0), mesh: hopper },
    { key: "body", label: "Body", anchor: new THREE.Vector3(0.05, 0.7, 0.34), mesh: body },
    { key: "motor", label: "Motor", anchor: new THREE.Vector3(-0.72, 0.5, -0.1), mesh: motor },
    { key: "panel", label: "Control panel", anchor: new THREE.Vector3(0.76, 1.07, 0.26), mesh: panel },
  ];

  return {
    group,
    parts,
    radius: 0.95, // bounding sphere for camera fit (centre ≈ y 0.6)
    center: new THREE.Vector3(0, 0.6, 0),
    dispose() {
      geos.forEach((g) => g.dispose());
      mats.forEach((m) => m.dispose());
      group.clear();
    },
  };
}

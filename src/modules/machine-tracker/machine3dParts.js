// src/modules/machine-tracker/machine3dParts.js — part names of the Machine
// "3D view" model (no three.js here, so the sheet can render labels before the
// 3D chunk loads). A CAD/GLB replacement keeps these keys for its anchors.
export const MACHINE_PARTS = Object.freeze([
  { key: "hopper", label: "Hopper" },
  { key: "body", label: "Body" },
  { key: "motor", label: "Motor" },
  { key: "panel", label: "Control panel" },
]);

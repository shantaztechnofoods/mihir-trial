// src/modules/machine-tracker/Machine3DSheet.jsx — the Machine "3D view" sheet
// (owner approved 2026-12-06). Lazy chunk, opened from Machine3DButton.
//
// * Picture first: the BOM photo (or a clean 2D drawing when there is none)
//   shows at once. On phones the worker taps "View in 3D" to load the model;
//   on a laptop the tap that opened the sheet starts it straight away.
// * three.js + the scene load by dynamic import() (machine3dScene.js), only then.
// * The model turns only ±90° left/right with a small tilt, springs back
//   gently, never zooms (rules in machine3dControls.js).
// * No WebGL, a failed load or a lost GPU context → back to the picture with
//   one plain line. Closing disposes every GPU resource.
// * Labels name the parts (Hopper, Body, Motor, Control panel). Checklist
//   answers are not tied to parts in the data, so no done/pending is claimed.
import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { MACHINE_PARTS } from "./machine3dParts.js";
import { useDialogFocus } from "../../shared/ui/useDialogFocus.js";

const loadScene = () => import("./machine3dScene.js");
const PHONE_MQ = "(max-width: 767px)";
const mq = (q) => { try { return window.matchMedia(q).matches; } catch { return false; } };
const isDark = () => document.documentElement.getAttribute("data-theme") === "dark"
  || (document.documentElement.getAttribute("data-theme") !== "light" && mq("(prefers-color-scheme: dark)"));

// Small local WebGL check (src/modules/dashboard/gpuCheck.js is not on main yet).
export function webglOk() {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (!gl) return false;
    const lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext();
    return true;
  } catch { return false; }
}

// The 2D drawing shown when a BOM has no photo (same parts, same colours).
function MachineDrawing() {
  return (
    <svg className="m3d-drawing" viewBox="0 0 320 220" role="img" aria-label="Machine drawing">
      <ellipse cx="160" cy="204" rx="130" ry="9" fill="#0f172a" opacity=".1" />
      <g fill="#2b3442"><rect x="62" y="150" width="7" height="52" /><rect x="214" y="150" width="7" height="52" /><rect x="56" y="198" width="172" height="5" rx="2" /></g>
      <rect x="52" y="96" width="180" height="58" rx="7" fill="#d6dce5" stroke="#8a96a8" />
      <rect x="62" y="104" width="78" height="42" rx="3" fill="#c3cbd6" stroke="#8a96a8" />
      <rect x="168" y="110" width="46" height="22" rx="3" fill="#9fb4cc" /><rect x="170" y="120" width="42" height="3" fill="#ff7a1a" />
      <path d="M86 46 L164 46 L140 92 L110 92 Z" fill="#dfe4eb" stroke="#8a96a8" />
      <rect x="82" y="40" width="86" height="8" rx="2" fill="#b6bfcb" />
      <rect x="12" y="120" width="42" height="30" rx="12" fill="#1f4fd8" /><rect x="6" y="124" width="8" height="22" rx="3" fill="#2b3442" />
      <rect x="248" y="70" width="6" height="64" fill="#2b3442" />
      <rect x="234" y="44" width="40" height="34" rx="5" fill="#dfe4eb" stroke="#8a96a8" />
      <rect x="240" y="50" width="28" height="14" rx="2" fill="#1d3fb8" /><circle cx="244" cy="71" r="3.5" fill="#dc2626" /><circle cx="264" cy="71" r="3" fill="#16a34a" />
    </svg>
  );
}

export default function Machine3DSheet({ machine, photoUrl, onClose }) {
  const phone = mq(PHONE_MQ);
  const [state, setState] = useState(phone ? "picture" : "loading"); // picture | loading | ready | failed
  const [note, setNote] = useState("");
  const [photoBroken, setPhotoBroken] = useState(false);
  const sheetRef = useRef(null), stageRef = useRef(null), apiRef = useRef(null), closeRef = useRef(null), pinRefs = useRef({});
  const name = machine.bomLabel || machine.bomKey || "Machine";

  // Tab / Shift+Tab stay inside the sheet; focus returns to the opener on close.
  // Declared before the effect below so it records the real opener first.
  useDialogFocus(sheetRef);
  // Focus the close button; Esc closes. (Focus goes back to the opener through
  // useDialogFocus above — one restore, so React's dev double-mount cannot leave
  // focus on the removed close button.)
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("keydown", onKey); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Start / stop the 3D scene.
  useEffect(() => {
    if (state !== "loading") return undefined;
    let cancelled = false;
    if (!webglOk()) { setNote("3D is not available on this device. Showing the picture."); setState("failed"); return undefined; }
    loadScene().then(({ mountMachine3D }) => {
      if (cancelled || !stageRef.current) return;
      try {
        apiRef.current = mountMachine3D(stageRef.current, {
          labels: pinRefs.current, dark: isDark(), reduce: mq("(prefers-reduced-motion: reduce)"), lite: phone,
          onReady: () => { if (!cancelled) setState("ready"); },
          onLost: () => { apiRef.current = null; if (!cancelled) { setNote("3D stopped on this device. Showing the picture."); setState("failed"); } },
        });
        if (typeof window !== "undefined") window.__m3d = apiRef.current; // e2e / devtools: info()
      } catch {
        setNote("3D could not start. Showing the picture."); setState("failed");
      }
    }, () => { if (!cancelled) { setNote("3D could not load. Check the internet and try again."); setState("failed"); } });
    return () => { cancelled = true; };
  }, [state === "loading"]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dispose on close (unmount).
  useEffect(() => () => { try { apiRef.current?.stop(); } catch { /* ignore */ } apiRef.current = null; if (typeof window !== "undefined") window.__m3d = null; }, []);

  const showPhoto = photoUrl && !photoBroken;
  const live = state === "ready";

  return createPortal(
    <div className="m3d-backdrop" role="presentation" data-m3d-sheet={machine.id}
         onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={sheetRef} className="m3d-sheet" role="dialog" aria-modal="true" aria-labelledby="m3d-title">
        <div className="m3d-head">
          <div className="min-w-0">
            <div id="m3d-title" className="m3d-title" title={name}>{name}</div>
            <div className="m3d-sub">S/N {machine.serialNo || "—"}{machine.currentDepartment || machine.stage ? ` · ${machine.currentDepartment || machine.stage}` : ""}</div>
          </div>
          <button ref={closeRef} type="button" className="m3d-x" aria-label="Close 3D view" onClick={onClose}>✕</button>
        </div>

        <div ref={stageRef} className={`m3d-stage${live ? " is-live" : ""}`} data-m3d-state={state}
             tabIndex={live ? 0 : -1}
             aria-label={live ? `${name} in 3D. Drag or use the left and right arrow keys to turn it.` : undefined}>
          <div className="m3d-poster" aria-hidden={live ? "true" : undefined}>
            {showPhoto
              ? <img src={photoUrl} alt={`${name} photo`} onError={() => setPhotoBroken(true)} />
              : <MachineDrawing />}
          </div>
          {MACHINE_PARTS.map((p) => (
            <div key={p.key} ref={(el) => { pinRefs.current[p.key] = el; }} className="m3d-pin" data-m3d-part={p.key} aria-hidden={live ? undefined : "true"}>
              {p.label}
            </div>
          ))}
          {state === "picture" && (
            <button type="button" className="m3d-go" data-m3d-start onClick={() => setState("loading")}>View in 3D</button>
          )}
          {state === "loading" && <div className="m3d-wait" role="status">Loading 3D…</div>}
        </div>

        <div className="m3d-foot">
          {state === "failed"
            ? <div className="m3d-note" role="status">{note}</div>
            : <div className="m3d-hint">{live ? "Drag left or right to turn. It turns back by itself." : "Photo first. 3D loads when you tap."}</div>}
          <button type="button" className="m3d-close" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

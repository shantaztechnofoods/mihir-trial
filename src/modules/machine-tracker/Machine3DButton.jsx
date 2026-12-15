// src/modules/machine-tracker/Machine3DButton.jsx — the "3D" entry point on a
// machine card (owner approved 2026-12-06). Small on purpose: it holds only the
// open state and lazy-loads Machine3DSheet.jsx on the first tap, which in turn
// loads three.js only when the 3D view really starts. Display only — it never
// changes a machine, a stage or any data.
//
//   <Machine3DButton machine={m} photoUrl={url}>{<BomPhotoThumb …/>}</Machine3DButton>
//     → the machine photo itself becomes the button, with a small "3D" badge.
//   <Machine3DButton …>{(badge) => <TimeRing …><BomPhotoThumb …/>{badge}</TimeRing>}</Machine3DButton>
//     → same, with the badge placed inside the ring's 64px photo.
//   <Machine3DButton machine={m} photoUrl={url} />
//     → a text button "3D view" for the card's button row.
import React, { Suspense, lazy, useState } from "react";
import "./machine3d.css";
import "./mtDepth.css"; // depth pack (2026-12-15): rack shelf, KPI keys, photo tilt, poster flip

const Machine3DSheet = lazy(() => import("./Machine3DSheet.jsx"));
// Depth pack (2026-12-15): warm the sheet + scene chunks on hover / first touch
// (not on cheap phones or data saver), and tilt the photo toward a mouse cursor.
let warmed = false;
const warm = () => { if (warmed) return; warmed = true; import("./Machine3DSheet.jsx").catch(() => {});
  try { if (document.documentElement.classList.contains("wu-lite") || navigator.connection?.saveData) return; } catch { /* ignore */ }
  import("./machine3dScene.js").catch(() => {}); };
const tilt = (e) => { if (e.pointerType !== "mouse") return; const el = e.currentTarget, r = el.getBoundingClientRect();
  el.style.setProperty("--m3d-ry", `${(((e.clientX - r.left) / r.width - 0.5) * 16).toFixed(1)}deg`);
  el.style.setProperty("--m3d-rx", `${((0.5 - (e.clientY - r.top) / r.height) * 16).toFixed(1)}deg`); };
const untilt = (e) => { e.currentTarget.style.removeProperty("--m3d-rx"); e.currentTarget.style.removeProperty("--m3d-ry"); };

export function Machine3DButton({ machine, photoUrl, children = null }) {
  const [open, setOpen] = useState(false);
  if (!machine) return typeof children === "function" ? children(null) : children;
  const name = machine.bomLabel || machine.bomKey || "machine";
  // children may be a function (badge) => node, so a wrapper such as the time
  // ring can put the badge INSIDE the photo (`.mt-tring-photo`) while the ring
  // stays outside it; plain children get the badge on top of the photo.
  const badge = <span className="m3d-badge" aria-hidden="true">3D</span>;
  const btn = children ? (
    <button type="button" className="m3d-photo-btn" data-m3d-open={machine.id}
            onPointerEnter={warm} onTouchStart={warm} onPointerMove={tilt} onPointerLeave={untilt}
            aria-label={`View ${name} in 3D`} title="View in 3D" onClick={() => setOpen(true)}>
      {typeof children === "function" ? children(badge) : <>{children}{badge}</>}
    </button>
  ) : (
    <button type="button" className="m3d-text-btn" data-m3d-open={machine.id}
            onPointerEnter={warm} onTouchStart={warm}
            title={`View ${name} in 3D — turn it left and right`} onClick={() => setOpen(true)}>
      3D view
    </button>
  );
  return (
    <>
      {btn}
      {open && (
        <Suspense fallback={<div className="m3d-backdrop" aria-hidden="true" />}>
          <Machine3DSheet machine={machine} photoUrl={photoUrl} onClose={() => setOpen(false)} />
        </Suspense>
      )}
    </>
  );
}

export default Machine3DButton;

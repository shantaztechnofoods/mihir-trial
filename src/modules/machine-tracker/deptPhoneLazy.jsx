// src/modules/machine-tracker/deptPhoneLazy.jsx — loads the department phone pieces (DeptPhone.jsx, owner 2026-12-31
// 11:32) in their own small chunk, so the Machine Tracker page chunk stays inside its size budget. The download starts
// the moment this file runs (when the tracker chunk loads or is warmed up), and once it is here every piece is drawn
// with the board's first paint — no blank-then-pop (2026-12-26 CLS lesson, PartsBlockingLazy.jsx). While it is still
// on its way the tiles keep their exact height (placeholder) and the card pieces wait; a failed download shows the
// shared "Something went wrong — Reload" box for that piece only (SafeBoundary); the tracker keeps working.
import React, { Suspense, lazy, useState } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";

const load = () => import("./DeptPhone.jsx");
let Mod = null;
const pending = load().then((m) => { Mod = m; return m; }).catch(() => null);
const lazyOf = (name) => lazy(() => (Mod ? Promise.resolve(Mod) : importWithReload(load)).then((m) => ({ default: m[name] })));
const LAZY = { DeptTiles: lazyOf("DeptTiles"), DeptCardHead: lazyOf("DeptCardHead"), DeptRemarks: lazyOf("DeptRemarks") };
// 2026-12-31 (owner 14:16 / 16:53): the Assembly staff rack cards + badges (SonuStaff.jsx), same early download
const loadS = () => import("./SonuStaff.jsx");
let ModS = null;
loadS().then((m) => { ModS = m; }).catch(() => null);
for (const n of ["RackJump", "CrateStart", "RackBadge"]) LAZY[n] = lazy(() => (ModS ? Promise.resolve(ModS) : importWithReload(loadS)).then((m) => ({ default: m[n] })));

// 2027-01-02 (owner 14:42): the work card's More row + the Pending jobs drawer (DeptPhoneMore.jsx), own chunk, same early download
const loadM = () => import("./DeptPhoneMore.jsx");
let ModM = null;
loadM().then((m) => { ModM = m; }).catch(() => null);
for (const n of ["DeptCardMore", "DeptJobsDrawer"]) LAZY[n] = lazy(() => (ModM ? Promise.resolve(ModM) : importWithReload(loadM)).then((m) => ({ default: m[n] })));

function piece(name, fallback = null) {
  return function DeptPiece(props) {
    const [C] = useState(() => (Mod && Mod[name]) || (ModS && ModS[name]) || (ModM && ModM[name]) || LAZY[name]);   // chosen once per mount: never remounts mid-visit
    return <SafeBoundary name={`dept-phone-${name}`} label="this part"><Suspense fallback={fallback}><C {...props} /></Suspense></SafeBoundary>;
  };
}
// phone-only placeholder with the tiles' height (the real tiles replace it in place); hidden on a laptop like them
const TilesHold = <div className="dpx-hold" aria-hidden="true"><style>{"@media(max-width:767px){.dpx-hold{height:68px;order:1}}"}</style></div>;
export const DeptTilesLazy = piece("DeptTiles", TilesHold);
const CardHeadOnly = piece("DeptCardHead");
const CardMore = piece("DeptCardMore");
export const DeptCardHeadLazy = (props) => <><CardHeadOnly {...props} />{props.kind === "work" && <CardMore mid={props.mid} />}</>;   // 2027-01-02 (owner 14:42): + the compact work card's More row
export const DeptRemarksLazy = piece("DeptRemarks");
export const DeptJobsDrawerLazy = piece("DeptJobsDrawer");   // Pending jobs → left menu entry + drawer on a department phone
export const deptPhoneReady = () => pending;
export const RackJumpLazy = piece("RackJump");   // 2027-01-01 (owner 11:05): the first-screen Start assembly cards are gone — a Go to rack line instead
export const CrateStartLazy = piece("CrateStart");   // Start assembly ON the rack crate
export const RackBadgeLazy = piece("RackBadge");

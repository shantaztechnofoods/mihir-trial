// src/modules/machine-tracker/NavDispatched.jsx — "Dispatched (N)" at the end of the Machine Tracker summary line (MtNavSummary.jsx),
// on every tab, for Admin / Super Admin (owner 2027-01-01 18:54: "dispatched k button ki placement upar rakhho jisme me dekh saku ki
// kitne machine dispatched hua he"; 18:41 "dispatch hue machine kaha show honge"). A tap opens the Dispatched list in a pop-up
// (DispatchedDialog in MtDesk.jsx, on demand): search by customer / serial / vehicle / gate pass; "Open the full Dispatched list"
// switches to the Production tab and opens the existing Dispatched section (gate pass print, photo, undo) — unchanged.
// DISPLAY ONLY. The count is the same rule as everywhere (isDispatched, utils/readyRule.js via dispatch.js).
import React, { lazy, Suspense, useState } from "react";
import { isDispatched } from "./dispatch.js";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";

const LazyDialog = lazy(() => importWithReload(() => import("./MtDesk.jsx")).then((m) => ({ default: m.DispatchedDialog })));

/** Production tab → open the bottom Dispatched section (DispatchControls.jsx listens) → scroll to it. */
function openFullList(nav) {
  nav.tap({ key: "completed", tab: "production", on: false });
  setTimeout(() => {
    try { window.dispatchEvent(new CustomEvent("mt-open-dispatched")); } catch { /* old browser: the section stays closed */ }
    setTimeout(() => { const el = document.querySelector("[data-dispatched-section]"); if (el) el.scrollIntoView({ block: "center" }); }, 250);
  }, 200);
}

export default function NavDispatched({ nav, Count, tapHaptic }) {
  const [open, setOpen] = useState(false);
  const n = (Array.isArray(nav && nav.all) ? nav.all : []).filter(isDispatched).length;
  return (
    <>
      <button type="button" className={`mtl-nav-i t-dispatched${n ? "" : " is-zero"}`} data-summary-card="dispatched" data-dispatched-count={n}
              aria-haspopup="dialog" title="Dispatched: machines sent out to the customer — tap to see and search them" aria-description="machines sent out to the customer"
              onClick={() => { tapHaptic(); setOpen(true); }}>
        <span className="mtl-nav-l">Dispatched</span> <b className="mtl-nav-n"><Count value={n} intro="mt" delta /></b>
      </button>
      {open && (
        <SafeBoundary name="mt-dispatched-dialog" label="the Dispatched list" render={() => (
          <Suspense fallback={null}><LazyDialog machines={nav.all} onClose={() => setOpen(false)} onFull={() => openFullList(nav)} /></Suspense>
        )} />
      )}
    </>
  );
}

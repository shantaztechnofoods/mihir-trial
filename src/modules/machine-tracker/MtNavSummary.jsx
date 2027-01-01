// src/modules/machine-tracker/MtNavSummary.jsx — the Factory line band's summary line (owner 2026-12-25 15:04 "decision aap lo" on
// "every count in ONE place"). DISPLAY ONLY: the cards, counts and tap come from MachinePage (mtNavCards / mtNavTap — the same
// lists and taps as the old summary boxes). Count / tapHaptic are handed in by MtFlow.jsx (like setUi) so no page chunk changes.
import React, { lazy, Suspense } from "react";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
// 2027-01-01 18:54 (owner: "dispatched k button ki placement upar rakhho jisme me dekh saku ki kitne machine dispatched hua he"):
// "Dispatched (N)" at the end of this line (every tab) — its own on-demand chunk (NavDispatched.jsx). nav.all = the machine log.
const NavSent = lazy(() => importWithReload(() => import("./NavDispatched.jsx")));

/* 2026-12-25 15:04 (owner "decision aap lo" on "every count in ONE place"): the six summary boxes (Pending Acceptance ·
   On HOLD · Waiting release · Active Builds · Ready · Pending Jobs) as ONE calm tappable line in the band. Same counts,
   same tap (MachinePage mtNavTap), same hooks (data-mt-nav, data-summary-card, data-ready-count); each says what it counts
   in its tooltip; the Active Builds breakdown is a visible line under it (data-active-breakdown). Only On HOLD (red) and Ready (green) carry colour, when not zero. */
export default function MtNavSummary({ nav, Count, tapHaptic, StageIcon = null }) {
  if (!nav || !nav.cards || !nav.cards.length) return null;
  return (<>
    <div className="mtl-nav" data-mt-nav data-mtf-summary role="group" aria-label="Machine Tracker summary">
      {nav.cards.map((c) => (
        <button key={c.key} type="button" className={`mtl-nav-i t-${c.key}${c.on ? " is-on" : ""}${c.value ? "" : " is-zero"}`} data-summary-card={c.key}
                data-ready-count={c.key === "completed" ? c.value : undefined}
                aria-current={c.on ? "page" : undefined} title={`${c.label}: ${c.sub}`} aria-description={c.sub}
                onClick={() => { tapHaptic(); nav.tap(c); }}>
          <span className="mtl-nav-l">{c.stage && StageIcon && <StageIcon stage={c.stage} size={14} />}{c.label}</span> <b className="mtl-nav-n"><Count value={c.value} intro="mt" delta /></b>
        </button>
      ))}
      {nav.all && <SafeBoundary name="mt-nav-dispatched" label="Dispatched" render={() => <Suspense fallback={null}><NavSent nav={nav} Count={Count} tapHaptic={tapHaptic} /></Suspense>} />}
    </div>
    {/* 2026-12-24 (owner 10:07, leftover E / MT audit N4): what is inside Active Builds, so the boxes add up — one VISIBLE
        line at every width (wraps on a phone), the same lists as the boxes. */}
    {nav.breakdown && (
      <p className="mtl-nav-bd" data-active-breakdown={nav.breakdown.total}>
        <b>Active Builds</b> {nav.breakdown.text} <span data-active-once>(each machine once — a held machine waiting release counts as on hold)</span>
      </p>
    )}
  </>);
}


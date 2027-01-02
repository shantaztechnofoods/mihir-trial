// src/modules/machine-tracker/prodHeadTidy.js — 2027-01-02 (owner 13:32): the Production Head's Machine Tracker top
// area has no duplicate "Send to Mechanical" (blue) buttons. He sends an assembled machine from the Production Rack
// View below (the crate's "→ Send to Mechanical" and the rack panel — same handler, same gate, unchanged). The old
// "Awaiting release from rack" section is kept in MachinePage behind PH_TOP_RACK_SEND (ADD and GUARD), and the
// "Assembled — send from rack" row of My work today now lands on that machine's rack crate.
// PURE + DISPLAY ONLY: no store call, no write, no permission. Tested by tests/prodHeadTidy.test.mjs and
// tests/e2e/prodhead-tidy.mjs. Other roles are not touched (the section was only ever drawn for the Production Head).

/** false = the Production Head's top area draws no "Awaiting release from rack" cards with Send buttons. */
export const PH_TOP_RACK_SEND = false;

const esc = (v) => String(v ?? "").replace(/["\\]/g, "\\$&");

/** The Production Rack View crate of machine `mid` (the crate button carries data-slot + data-mt-mid). */
export const phRackCrateTarget = (mid) => `[data-mt-rack-section] [data-slot][data-mt-mid="${esc(mid)}"]`;

/** Where "Assembled — send from rack" lands: the machine's crate, or the Rack View itself for a machine with no rack slot
 *  (old rows — the old top card's button also only scrolled to the rack there). */
export const phRackTarget = (m) => (m && m.rackSlot ? phRackCrateTarget(m.id) : "[data-mt-rack-section]");

// src/utils/readyRule.js — ONE Ready rule for every screen (owner 2026-12-23 18:22, MT audit N1 / fix 6).
// "Ready" = the machine is finished (Trial Certificate accepted: status completed or stage Ready) and it is
// NOT yet dispatched. Dashboard (KPI, stage chip, line column), the bell, Reports and Machine Tracker all
// count Ready with isReadyNow, so a tap on any Ready number opens a list of the same size.
// Kept tiny: it rides in the App chunk (the bell uses it). The Ready date format is utils/readyDate.js.
// Pure: no React, no store. Tested by tests/readyRule.test.mjs.
import { isReadyMachine, isMachineDispatched } from "./readyPopup.js";

/** A machine counts as dispatched when it carries an active dispatch record (defined in readyPopup.js beside isReadyMachine). */
export { isMachineDispatched };

/** THE Ready rule: finished and not yet dispatched. */
export const isReadyNow = (m) => isReadyMachine(m) && !isMachineDispatched(m);


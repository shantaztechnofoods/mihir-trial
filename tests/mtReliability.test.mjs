// 2026-12-15 (owner 23:27, "fix the small coding bugs without changing logic") — Machine Tracker
// reliability, screen side. Fails on main @ 1bd136b:
//   * showToast started setTimeout(() => setToast(null)) and never cancelled it, so an older
//     toast's timer wiped a newer urgent "❌ NOT SAVED" toast after a fraction of a second;
//   * Hold / Part received / Issue part / Delete / Pull back awaited the save with no catch,
//     so a thrown save left the dialog stuck on "Saving…" (its ✕ and backdrop are disabled);
//   * a second Accept / Assemble tap got the in-flight BUSY answer and re-enabled the screen
//     (or showed "Already saving") while the first save was still running.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { settleSave, isBusyResult, showOwnToast } from "../src/modules/machine-tracker/mtReliability.js";
import { BUSY_RESULT } from "../src/utils/inFlight.js";

// 2027-01-01: the Delete / Pull back / Sender Undo windows moved verbatim into MtRareSheets.jsx (MT chunk budget) — read both
const page = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8")
  + readFileSync(new URL("../src/modules/machine-tracker/MtRareSheets.jsx", import.meta.url), "utf8");

// A tiny React-like state + manual clock.
const harness = () => {
  let state = null; const timers = [];
  const setToast = (v) => { state = typeof v === "function" ? v(state) : v; };
  const later = (fn, ms) => { timers.push({ fn, at: ms }); return timers.length; };
  const run = (upTo) => { timers.filter((t) => !t.done && t.at <= upTo).sort((a, b) => a.at - b.at).forEach((t) => { t.done = true; t.fn(); }); };
  return { setToast, later, run, get: () => state, timers };
};

test("toast: an older toast's timer does not clear a newer urgent toast", () => {
  const h = harness();
  showOwnToast(h.setToast, { text: "Pending part completed", priority: "info" }, 3000, h.later);   // at t=0, ends t=3000
  // 2.5 s later a save fails: the urgent NOT SAVED toast (6 s) — model its timer as absolute t=2500+6000.
  const urgent = { text: "❌ NOT SAVED", priority: "urgent" };
  showOwnToast(h.setToast, urgent, 8500, h.later);
  h.run(3000);   // the first toast's timer fires
  assert.equal(h.get(), urgent, "the urgent toast is still on screen");
  h.run(8500);
  assert.equal(h.get(), null, "and it clears itself on its own timer");
});

test("toast: a single toast still clears after its time", () => {
  const h = harness();
  showOwnToast(h.setToast, { text: "Saved" }, 3000, h.later);
  assert.equal(h.get().text, "Saved");
  h.run(3000);
  assert.equal(h.get(), null);
});

test("MachinePage.showToast uses the own-toast timer (no bare setTimeout(() => setToast(null)))", () => {
  assert.match(page, /showOwnToast\(setToast, \{ text, sub, priority: p \}, dur\)/);
  assert.doesNotMatch(page, /setTimeout\(\(\) => setToast\(null\)/);
});

test("settleSave: a throw becomes the ordinary failure result; a value passes through", async () => {
  assert.deepEqual(await settleSave(async () => { throw new Error("Failed to fetch"); }), { success: false, error: "Failed to fetch" });
  assert.deepEqual(await settleSave(() => { throw null; }, "Could not delete."), { success: false, error: "Could not delete." });
  assert.deepEqual(await settleSave(async () => ({ success: true, x: 1 })), { success: true, x: 1 });
  assert.equal(await settleSave(() => undefined), undefined);
});

test("Hold / Part received / Issue part / Delete / Pull back: every save goes through settleSave", () => {
  for (const call of [
    "settleSave(() => onSetMachineHold(",
    "settleSave(() => onDeleteMachine(",
    "settleSave(() => onPullBackHandover(",
    "settleSave(() => onIssuePendingPart(",
  ]) assert.ok(page.includes(call), `missing: ${call}`);
  // Part received / Work completed: both saves run inside settleSave.
  assert.match(page, /const r = await settleSave\(async \(\) => \(isReceive[^\n]*\n\s*\? await onReceivePendingItem\(p\.id, [^\n]*\n\s*: await onResolvePendingItem\(p\.id, /);
  // No bare awaited call is left for the other saves.
  for (const bare of ["await onSetMachineHold(", "await onDeleteMachine(", "await onPullBackHandover(", "await onIssuePendingPart("]) {
    assert.ok(!page.includes(bare), `still awaited without settleSave: ${bare}`);
  }
});

test("isBusyResult recognises the in-flight guard's answer only", () => {
  assert.equal(isBusyResult(BUSY_RESULT), true);
  assert.equal(isBusyResult({ success: false, error: "x" }), false);
  assert.equal(isBusyResult(null), false);
});

test("Accept and both Assemble buttons ignore a BUSY answer (keep the first save's screen)", () => {
  // 2026-12-21 (owner 17:53, sweep fix 2): Accept's BUSY answer no longer leaves the sheet on "Saving…" — busy goes off with the message (acceptBusyAnswer)
  assert.match(page, /if \(isBusyResult\(res\)\) \{ setAcceptModal\(\(prev\) => acceptBusyAnswer\(prev, res\)\); return; \}[\s\S]{0,300}Remember the receiving crew/);
  const assembleGuards = page.match(/startWithChecklist\(\[?[^\n]*\(res\) => \{\n\s*if \(isBusyResult\(res\)\) return;/g) || [];
  assert.equal(assembleGuards.length, 2, "rack Assemble and the Start Production dialog both ignore BUSY");
});

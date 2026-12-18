// 2026-12-18 (owner 11:04 IST) — quick reason chips + 🎤 on Release ON HOLD, late Finish (delay reason),
// Work completed and Report Issue. Workers tap a chip instead of typing English. A chip only writes text
// into the existing box (same pattern as the Hold chips); required-reason rules are unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { RELEASE_REASON_CHIPS, FINISH_LATE_REASON_CHIPS, WORK_DONE_CHIPS, ISSUE_REASON_CHIPS, REASON_CHIP_LISTS, activeReasonChip, applyReasonChip } from "../src/modules/machine-tracker/reasonChips.js";
import { HOLD_REASON_CHIPS } from "../src/modules/machine-tracker/mtUx.js";
import { DELAY_QUICK_REASONS, DELAY_TOOK_LONGER, classifyDelayText } from "../src/utils/delayReasons.js";
import { releaseReasonError } from "../src/utils/holdRule.js";
import { readSrc } from "./helpers/source.mjs";

const ALL = { release: RELEASE_REASON_CHIPS, finishLate: FINISH_LATE_REASON_CHIPS, workDone: WORK_DONE_CHIPS, issue: ISSUE_REASON_CHIPS };

test("the exact chip lists (owner 2026-12-18)", () => {
  assert.deepEqual([...RELEASE_REASON_CHIPS], ["Material arrived", "Part replaced", "Power back", "Worker back", "QC done"]);
  assert.deepEqual([...FINISH_LATE_REASON_CHIPS], ["Parts missing", "Worker on leave", "Other machine first", "Took longer than planned", "Part defective", "No power"]);
  assert.deepEqual([...WORK_DONE_CHIPS], ["Fitted and tested", "Part replaced", "Wiring fixed", "Adjusted and tested", "Welding done"]);
  assert.deepEqual([...ISSUE_REASON_CHIPS], ["Part missing", "Part defective", "Wrong fitting", "Noise or vibration", "Wiring fault", "Leak"]);
  assert.deepEqual(Object.keys(REASON_CHIP_LISTS).sort(), ["finishLate", "issue", "release", "workDone"]);
});

test("every list has 4-6 short, unique, English chips; lists are frozen", () => {
  for (const [k, list] of Object.entries(ALL)) {
    assert.ok(list.length >= 4 && list.length <= 6, `${k}: ${list.length}`);
    assert.equal(new Set(list).size, list.length, `${k} has duplicates`);
    assert.ok(Object.isFrozen(list), `${k} not frozen`);
    for (const c of list) {
      assert.ok(/^[A-Za-z][A-Za-z ]*$/.test(c), `${k}: "${c}" is not plain English`);
      assert.ok(c.length <= 24, `${k}: "${c}" too long for a chip`);
      assert.ok(!c.includes(" — "), `${k}: "${c}" contains the separator`);
    }
  }
  // no chip is a prefix of another chip in the same list (would confuse activeReasonChip)
  for (const list of Object.values(ALL)) for (const a of list) for (const b of list) if (a !== b) assert.ok(!b.startsWith(a + " — "));
});

test("late Finish chips reuse the delay-report labels, so the report counts them (not 'Other')", () => {
  for (const r of DELAY_QUICK_REASONS) assert.ok(FINISH_LATE_REASON_CHIPS.includes(r), r);
  assert.ok(FINISH_LATE_REASON_CHIPS.includes(DELAY_TOOK_LONGER));
  for (const r of DELAY_QUICK_REASONS) assert.equal(classifyDelayText(r), r);
});

test("release chips answer the Hold chips one to one; every release chip passes the 3-letter rule", () => {
  assert.equal(RELEASE_REASON_CHIPS.length, HOLD_REASON_CHIPS.filter((c) => c !== "Other").length);
  for (const c of RELEASE_REASON_CHIPS) assert.equal(releaseReasonError(c), "", c);
  assert.notEqual(releaseReasonError(""), "", "an empty release is still refused");
});

test("applyReasonChip: empty box → the chip; written text → chip in front; swap; tap again → off", () => {
  const L = ISSUE_REASON_CHIPS;
  assert.equal(applyReasonChip("", "Leak", L), "Leak");
  assert.equal(applyReasonChip(null, "Leak", L), "Leak");
  assert.equal(applyReasonChip("   ", "Leak", L), "Leak");
  assert.equal(applyReasonChip("near the valve", "Leak", L), "Leak — near the valve");
  assert.equal(applyReasonChip("Leak — near the valve", "Wiring fault", L), "Wiring fault — near the valve");
  assert.equal(applyReasonChip("Leak", "Wiring fault", L), "Wiring fault");
  assert.equal(applyReasonChip("Leak — near the valve", "Leak", L), "near the valve");
  assert.equal(applyReasonChip("Leak", "Leak", L), "");
  assert.equal(applyReasonChip("Leakage at pump", "Leak", L), "Leak — Leakage at pump", "a word that only starts like a chip is not the chip");
  assert.equal(applyReasonChip("abc", "Not a chip", L), "abc", "unknown chip changes nothing");
});

test("activeReasonChip reads the chip in front of the text", () => {
  assert.equal(activeReasonChip("Power back", RELEASE_REASON_CHIPS), "Power back");
  assert.equal(activeReasonChip("Power back — mains restored", RELEASE_REASON_CHIPS), "Power back");
  assert.equal(activeReasonChip("Power backup came", RELEASE_REASON_CHIPS), "");
  assert.equal(activeReasonChip("", RELEASE_REASON_CHIPS), "");
  assert.equal(activeReasonChip(undefined, RELEASE_REASON_CHIPS), "");
});

test("the four boxes wire the chips + mic; the free-text boxes and their rules stay", () => {
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  const ri = readSrc("src/modules/machine-tracker/RaiseIssueModal.jsx");
  assert.match(mp, /<ReasonChips kind="release"/);
  assert.match(mp, /<VoiceNoteRecorder place="Release reason"/);
  assert.match(mp, /<ReasonChips kind="finishLate"/);
  assert.match(mp, /<VoiceNoteRecorder place="Delay reason"/);
  assert.match(mp, /<ReasonChips kind="workDone"/);
  assert.match(mp, /<VoiceNoteRecorder place="Work completed"/);
  assert.match(ri, /<ReasonChips kind="issue"/);
  assert.match(ri, /<VoiceNoteRecorder place="Report Issue"/);
  // unchanged required-reason rules
  assert.match(mp, /releaseReasonError\(holdModal\.reason\)/);
  assert.match(mp, /if \(isOverrun && !narration\.trim\(\)\) \{/);
  assert.match(mp, /const remarkMissing = !isReceive && !String\(jobAction\.notes \|\| ""\)\.trim\(\);/);
  assert.match(ri, /if \(!desc\)\s+\{ setRaiseErr\("Describe the issue\."\); return; \}/);
  assert.match(mp, /<textarea data-hold-reason /);
  assert.match(ri, /<textarea id="raise-desc" /);
});

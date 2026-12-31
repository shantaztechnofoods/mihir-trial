// BOM issue phone steppers (2026-12-31, owner 09:46 mobile-friendly): - / + never go below 0 or above the stock.
import test from "node:test";
import assert from "node:assert/strict";
import { stepIssueQty, canStepIssueQty } from "../src/modules/bom/issueQtyStep.js";

test("stepper: + adds 1, - takes 1", () => {
  assert.equal(stepIssueQty(8, 1, 100), 9);
  assert.equal(stepIssueQty(8, -1, 100), 7);
});
test("stepper: never below 0", () => {
  assert.equal(stepIssueQty(0, -1, 5), 0);
  assert.equal(stepIssueQty(0.5, -1, 5), 0);
  assert.equal(stepIssueQty("", -1, 5), 0);
});
test("stepper: never above the stock on hand", () => {
  assert.equal(stepIssueQty(5, 1, 5), 5);
  assert.equal(stepIssueQty(4, 1, 4.5), 4.5);
  assert.equal(stepIssueQty(2, 1, 2.5), 2.5);
  assert.equal(stepIssueQty(3, 1, 0), 0);
});
test("stepper: decimals stay clean", () => {
  assert.equal(stepIssueQty(2.5, 1, 10), 3.5);
  assert.equal(stepIssueQty(0.1, 1, 10), 1.1);
});
test("stepper: buttons disabled at the limits or when the line is unticked", () => {
  assert.equal(canStepIssueQty(0, -1, 5), false);
  assert.equal(canStepIssueQty(5, 1, 5), false);
  assert.equal(canStepIssueQty(4.5, 1, 4.5), false);
  assert.equal(canStepIssueQty(4, 1, 4.5), true);
  assert.equal(canStepIssueQty(2, -1, 5), true);
  assert.equal(canStepIssueQty(2, 1, 5, false), false);
});
test("stepper: a whole-number unit (Nos) steps to whole numbers only, capped at the floored stock", () => {
  assert.equal(stepIssueQty(4, 1, 4.5, "Nos"), 4);
  assert.equal(stepIssueQty(3, 1, 4.5, "Nos"), 4);
  assert.equal(stepIssueQty(2.5, 1, 10, "Nos"), 3);
  assert.equal(stepIssueQty(2.5, -1, 10, "Nos"), 2);
  assert.equal(stepIssueQty(0.4, -1, 10, "nos"), 0);
  assert.equal(canStepIssueQty(4, 1, 4.5, true, "Nos"), false);
  assert.equal(canStepIssueQty(3, 1, 4.5, true, "Nos"), true);
  assert.equal(stepIssueQty(2, 1, 2.5, "Meter"), 2.5, "decimal units keep the exact cap");
});

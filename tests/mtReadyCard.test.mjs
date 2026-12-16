// tests/mtReadyCard.test.mjs — owner 2026-12-16 10:26: accepting a machine into
// the FINAL stage Ready shows ONE "Machine Ready" card instead of two
// overlapping toasts. Facts are read-only (readyCardFacts.js); the app-shell
// toast skips a machine Machine Tracker claimed (shared/readyCardClaim.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readyCardFacts, buildStartOf, READY_CARD_AUTO_MS } from "../src/modules/machine-tracker/readyCardFacts.js";
import { claimReadyCard, isReadyCardClaimed } from "../src/shared/readyCardClaim.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const START = "2026-12-14T08:00:00Z", READY = "2026-12-16T10:30:00Z";
const machine = (x = {}) => ({ id: 10, bomKey: "M-10", bomLabel: "Fryer 10", serialNo: "S-77", stage: "Ready", status: "completed",
  history: [{ stage: "Mechanical", at: START }, { stage: "Ready", at: READY }], ...x });

test("facts: model, S/N, total time and ready time from the machine history", () => {
  const f = readyCardFacts({ machine: machine() });
  assert.equal(f.model, "Fryer 10");
  assert.equal(f.serialNo, "S-77");
  assert.equal(f.totalText, "2 days 2 h");
  assert.equal(f.readyAt, Date.parse(READY));
  assert.equal(f.trialBy, "");
  assert.equal(f.deptOnTime, null, "no planned times → the fact is omitted");
});

test("facts: Trial signed by only when the certificate names someone", () => {
  assert.equal(readyCardFacts({ machine: machine({ trialCertificate: { trialByName: "Ravi" } }) }).trialBy, "Ravi");
});

test("facts: departments on time X of Y — only this machine, planned hops, no rack release", () => {
  const hs = [
    { machineId: 10, fromDepartment: "Mechanical", toDepartment: "Electrical", expectedDurationMinutes: 60, actualDurationMinutes: 50 },
    { machineId: "10", fromDepartment: "Electrical", toDepartment: "Trial", expectedDurationMinutes: 60, actualDurationMinutes: 90 },
    { machineId: 10, fromDepartment: "Trial", toDepartment: "Ready", expectedDurationMinutes: 0, actualDurationMinutes: 30 },
    { machineId: 11, fromDepartment: "Mechanical", toDepartment: "Electrical", expectedDurationMinutes: 60, actualDurationMinutes: 10 },
  ];
  assert.deepEqual(readyCardFacts({ machine: machine(), handovers: hs }).deptOnTime, { onTime: 1, total: 2 });
});

test("facts: unknown start → no total time; build start falls back to the created day", () => {
  assert.equal(readyCardFacts({ machine: machine({ history: [], completedDate: "" }), readyAt: Date.parse(READY) }).totalText, "");
  assert.equal(buildStartOf({ history: [], createdDate: "2026-12-14" }), Date.parse("2026-12-14"));
});

test("claim: the shell toast skips only a claimed machine", () => {
  assert.equal(isReadyCardClaimed("990"), false);
  claimReadyCard(990);
  assert.equal(isReadyCardClaimed("990"), true);
  assert.equal(isReadyCardClaimed(991), false);
});

test("wiring: final stage only, one card, toasts elsewhere untouched, 8 s auto-close", () => {
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /if \(handover\.toDepartment === "Ready"\) \{ setReadyCard\(/);
  assert.match(mp, /if \(handover\.toDepartment === "Ready"\) claimReadyCard\(handover\.machineId\)/);
  assert.match(mp, /sonnerToast\.success\(`\$\{handover\.bomKey\} accepted`/, "other stages keep the accepted toast");
  assert.match(mp, /onCustomerReport=\{canOpenRep\("customer"\) \? \(\) => openReport\("customer", readyCard\.machineId\) : null\}/);
  const app = read("src/app/App.jsx");
  assert.match(app, /if \(isReadyCardClaimed\(key\)\) continue;/);
  assert.match(app, /🎉 Machine Ready: /, "the shell toast still exists for other users' Ready machines");
  assert.equal(READY_CARD_AUTO_MS, 8000);
  const card = read("src/modules/machine-tracker/ReadyCard.jsx");
  for (const s of ["Machine Ready", "Trial signed by", "Total time", "Departments on time", "Ready at", "Customer report", "Escape"]) assert.ok(card.includes(s), s);
  const css = read("src/modules/machine-tracker/readyCard.css");
  assert.match(css, /prefers-reduced-motion: reduce\)[\s\S]*animation: none/);
});

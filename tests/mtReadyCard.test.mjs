// tests/mtReadyCard.test.mjs — owner 2026-12-16 10:26: accepting a machine into
// the FINAL stage Ready shows ONE "Machine Ready" card instead of two
// overlapping toasts. Facts are read-only (readyCardFacts.js); the app-shell
// toast skips a machine Machine Tracker claimed (shared/readyCardClaim.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readyCardFacts, buildStartOf, READY_CARD_AUTO_MS, whenAppreciationGone, APPRECIATION_SELECTOR } from "../src/modules/machine-tracker/readyCardFacts.js";
import { claimReadyCard, isReadyCardClaimed, releaseReadyCard } from "../src/shared/readyCardClaim.js";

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
  assert.match(mp, /if \(handover\.toDepartment === "Ready"\) \{ const readyAt = Date\.now\(\); whenAppreciationGone\(document, \(\) => setReadyCard\(/);
  assert.match(mp, /if \(isBusyResult\(res\)\) \{ setAcceptModal\(\(prev\) => acceptBusyAnswer\(prev, res\)\); return; \}\n    if \(\(!res \|\| res\.success === false\) && handover\.toDepartment === "Ready"\) releaseReadyCard\(handover\.machineId\);/, "a failed accept into Ready releases the claim");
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

// Guardian on #685: the appreciation overlay drew ON TOP of the card for ~1.5 s.
const fakeDoc = () => { let on = true; return { gone() { on = false; }, querySelector: (sel) => (on && sel === APPRECIATION_SELECTOR ? {} : null) }; };
const manualTimers = () => { const q = []; return { setTimer: (fn) => q.push(fn), run() { const fn = q.shift(); fn && fn(); }, get size() { return q.length; } }; };

test("card waits until the appreciation overlay has left the page", () => {
  const doc = fakeDoc(), t = manualTimers(); let opened = 0;
  whenAppreciationGone(doc, () => opened++, { setTimer: t.setTimer });
  assert.equal(opened, 0, "not opened while the appreciation is on screen");
  t.run(); t.run();
  assert.equal(opened, 0);
  doc.gone(); t.run();
  assert.equal(opened, 1, "opened once the appreciation is gone");
  assert.equal(t.size, 0);
});

test("no appreciation on the page (not shown) -> card opens at once; safety cap always opens it", () => {
  let opened = 0;
  whenAppreciationGone({ querySelector: () => null }, () => opened++);
  assert.equal(opened, 1);
  const t = manualTimers(); let capped = 0;
  whenAppreciationGone({ querySelector: () => ({}) }, () => capped++, { poll: 100, max: 300, setTimer: t.setTimer });
  t.run(); t.run(); assert.equal(capped, 0); t.run();
  assert.equal(capped, 1, "opens after max even if the overlay never leaves");
  assert.equal(whenAppreciationGone(null, () => opened++), undefined); assert.equal(opened, 2, "no DOM -> at once");
});

test("selector matches the real appreciation overlay", () => {
  const ap = read("src/shared/motion/appreciation.js");
  assert.match(ap, /setAttribute\("data-appreciation", opts\.kind/);
  assert.match(read("src/modules/machine-tracker/MachinePage.jsx"), /appreciate\(res, \{ kind: handover\.toDepartment === "Ready" \? "ready"/);
});

test("failed accept: releasing the claim lets the shell Ready toast show again", () => {
  claimReadyCard("880");
  assert.equal(isReadyCardClaimed(880), true);
  releaseReadyCard(880);
  assert.equal(isReadyCardClaimed("880"), false);
});

// fix/mt-bugs-a-1224 (owner chat 2026-12-24 ~15:40: "जो गलती है वो ठीक भी करते जाओ बैक में").
// Five confirmed Machine Tracker bugs from the MT-25 audit. Every test here fails on main f92b360
// (the helper modules do not exist there, and the wiring asserted below is absent).
//   1. Finish → Ready opened a NEW blank certificate, ignoring the one saved on the machine.
//   2. Pending job "📦 Part received" booked a part into stock a second time when it was already there.
//   3. BOM issue with a serial: the Units stepper sent several machines' stock to one machine.
//   4. The card timer kept counting the sending department and went red after Finish & Transfer /
//      on the rack, while the page's Late list did not count the machine.
//   5. Pull-back / Undo left the jobs the cancelled send created; a re-send duplicated them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { finishCertSeed, certModalSeed, cardTimerAt, cardTimerLate } from "../src/modules/machine-tracker/mtBugsA1224.js";
import { pullBackJobsToClose, PULLBACK_JOB_NOTE } from "../src/modules/machine-tracker/pullBackRule.js";
import { partReceiveRoute, stockOfCode, partInStoreText } from "../src/modules/pending-jobs/partFromStore.js";
import { issueUnits, ONE_SERIAL_ONE_MACHINE } from "../src/modules/bom/issueUnits.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const MH = read("src/modules/machine-tracker/handlers.js");

// ── 1 ─────────────────────────────────────────────────────────────────────────────────────────
test("1 — Finish → Ready opens the certificate already saved on the machine (same record as Certificate)", () => {
  const cert = { customerName: "ACME", trialBy: "Ravi", signedAt: "2026-12-23T10:00:00Z" };
  const m = { id: 7, trialCertificate: cert };
  assert.equal(certModalSeed({ machine: m }), cert, "a send pre-fills the saved certificate");
  assert.equal(certModalSeed({ machine: m, editOnly: true }), cert, "a correction is unchanged");
  assert.equal(certModalSeed({ machine: { id: 8 } }), null, "no saved certificate → a new fill");
  assert.equal(certModalSeed({ machine: { id: 8 }, editOnly: true }), null);
  assert.equal(certModalSeed(null), null);
});

test("1 — a joined machine left in Trial uses its group partner's shared certificate; its own wins", () => {
  const shared = { customerName: "Group cert" };
  const own = { customerName: "Own" };
  const me = { id: 1, trialGroupId: "g" };
  assert.equal(finishCertSeed(me, [me, { id: 2, trialGroupId: "g", trialCertificate: shared }]), shared);
  assert.equal(finishCertSeed({ ...me, trialCertificate: own }, [me, { id: 2, trialCertificate: shared }]), own);
  assert.equal(finishCertSeed(me, [me]), null);
  // editOnly still decides the template rule: a send keeps editOnly=false (video gate + new-fill template unchanged)
  assert.equal(certModalSeed({ machine: me, editOnly: true }, [me, { id: 2, trialCertificate: shared }]), null, "a correction never borrows a partner's");
});

test("1 — the modal is fed by certModalSeed (no more `: null` for a send); editOnly prop unchanged", () => {
  assert.match(MP, /initialCert=\{certModalSeed\(trialCertModal, trialGroupMembers\(machineLog, trialCertModal\.machine\)\)\}/);
  assert.doesNotMatch(MP, /initialCert=\{trialCertModal\.editOnly \? \(trialCertModal\.machine\.trialCertificate \|\| null\) : null\}/);
  assert.match(MP, /editOnly=\{!!trialCertModal\.editOnly\}/);
  assert.match(MP, /onSubmit=\{trialCertModal\.editOnly \? saveTrialCertificate : submitTrialCertificate\}/);
});

// ── 2 ─────────────────────────────────────────────────────────────────────────────────────────
test("2 — Part received when the part is already in stock: issue from stock, never a second inward", () => {
  const job = { id: 5, itemCode: "GB-1", qty: 2, status: "open" };
  assert.equal(partReceiveRoute({ job, stock: 2, canIssue: true }), "issue");
  assert.equal(partReceiveRoute({ job, stock: 9, canIssue: false }), "stores", "cannot issue → refused, not received again");
  assert.equal(partReceiveRoute({ job, stock: 1, canIssue: true }), "receive", "not enough in stock → a real arrival");
  assert.equal(partReceiveRoute({ job, stock: null, canIssue: true }), "receive", "not in the Item Master");
  assert.equal(partReceiveRoute({ job, stock: 5, canIssue: true, fromSupplier: true }), "receive", "a new delivery from the supplier");
  assert.equal(partReceiveRoute({ job: { ...job, receivedQty: 1 }, stock: 5, canIssue: true }), "receive", "partly received → Issue now refuses it");
  assert.equal(partReceiveRoute({ job: { ...job, itemCode: "" }, stock: 5, canIssue: true }), "receive");
  assert.equal(stockOfCode({ A: [{ code: "GB-1", stock: 3 }] }, "GB-1"), 3);
  assert.equal(stockOfCode({ A: [{ code: "X", stock: 3 }] }, "GB-1"), null);
  assert.match(partInStoreText(2, 5, "Gearbox"), /already in the store \(5 in stock\).*Issue now/);
});

test("2 — the Part received dialog routes to the existing Issue now handler; the button is never hidden", () => {
  assert.match(MP, /const recvRouteOf = \(p, fromSupplier\) => partReceiveRoute\(\{ job: p, stock: stockOfCode\(items, p\.itemCode\), canIssue: !!onIssuePendingPart && canDo\("outward", "bom"\), fromSupplier: !!fromSupplier \}\);/);
  assert.match(MP, /const ri = await settleSave\(\(\) => onIssuePendingPart\(p\.id\), "Could not issue\."\);/);
  assert.match(MP, /if \(route === "stores"\) \{ setJobAction\(\(prev\) => prev \? \{ \.\.\.prev, error: partInStoreText\(/);
  // the route is decided before anything is received, at the very top of submit
  assert.match(MP, /if \(jobAction\.busy\) return;\n\s*if \(recvRoute !== "receive"\) \{ await issueFromStore\(p, m, partName, recvRoute\); return; \}/);
  assert.match(MP, /const recvRoute = isReceive && !p\.receivedAt \? recvRouteOf\(p, jobAction\.fromSupplier\) : "receive";/);
  assert.match(MP, /data-receive-from-supplier/);
  assert.match(MP, /Came straight from the supplier/);
  // the Part received buttons keep their gates (nothing hidden for any role)
  assert.equal((MP.match(/<LeadLabel text="📦 Part received" \/>/g) || []).length, 3);
});

// ── 3 ─────────────────────────────────────────────────────────────────────────────────────────
test("3 — a serial (one machine) fixes the units at 1; planning without a serial keeps the stepper", () => {
  assert.equal(issueUnits({ units: 3, serialNo: "SN-7" }), 1);
  assert.equal(issueUnits({ units: 3, serialNo: "  " }), 3);
  assert.equal(issueUnits({ units: 3, rackSet: { mode: "set" } }), 1);
  assert.equal(issueUnits({ units: 0 }), 1);
  assert.equal(ONE_SERIAL_ONE_MACHINE, "1 serial = 1 machine");
  const out = read("src/modules/outward/OutwardPage.jsx");
  assert.match(out, /units=\{issueUnits\(\{ units: bomUnits\[openBOM\] \|\| 1, serialNo: activeSerial, rackSet \}\)\}/);
  assert.doesNotMatch(out, /units=\{rackSet \? 1 : \(bomUnits\[openBOM\] \|\| 1\)\}/);
  const dr = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(dr, /const units = issueUnits\(\{ units: unitsIn, serialNo, rackSet \}\);/, "the drawer guards it too (required = qty × units)");
  assert.match(dr, /\{serialUnitsFixed && <BomUnitsFixed \/>\}\{!rackSet && !serialUnitsFixed && \(/);
  assert.match(read("src/modules/bom/BomUnitsFixed.jsx"), /data-bom-units-fixed/);
});

// ── 4 ─────────────────────────────────────────────────────────────────────────────────────────
test("4 — card timer: frozen at the send, red only by the Late list rule (todayLate)", () => {
  const now = Date.parse("2026-12-24T12:00:00Z");
  assert.equal(cardTimerAt({ sentAt: "2026-12-22T09:00:00Z" }, now), Date.parse("2026-12-22T09:00:00Z"));
  assert.equal(cardTimerAt(null, now), now);
  assert.equal(cardTimerAt({ sentAt: "bad" }, now), now);
  // sent / on the rack: the department overrun no longer makes it red
  assert.equal(cardTimerLate({ handover: { id: 1 }, awaitingRelease: true, acceptLate: true, isOverrun: true }), false, "waiting rack release is normal, not late");
  assert.equal(cardTimerLate({ handover: { id: 1 }, awaitingRelease: false, acceptLate: false, isOverrun: true }), false, "sent, accept clock still running");
  assert.equal(cardTimerLate({ handover: { id: 1 }, awaitingRelease: false, acceptLate: true, isOverrun: false }), true, "accept overdue = late (same as the Late list)");
  assert.equal(cardTimerLate({ isOverrun: true }), true, "in the department and over target");
  assert.equal(cardTimerLate({ isOverrun: false }), false);
  // same branches as todayLate on the page
  assert.match(MP, /const todayLate = \(m\) => \{\n\s*const h = machineHandover\(m\);\n\s*if \(h\) return !isAwaitingRelease\(h\) && acceptLateNow\(h\);/);
  assert.match(MP, /const tDept = machineDeptTimer\(machine, target, cardTimerAt\(cardH, nowTick\)\);/);
  assert.match(MP, /cardTimerLate\(\{ handover: cardH, awaitingRelease: isAwaitingRelease\(cardH\), acceptLate: !!cardH && acceptLateNow\(cardH\), isOverrun: tDept\.isOverrun \}\)/);
  assert.match(MP, /const t = \{ \.\.\.tDept, isOverrun: cardLate && tDept\.isOverrun \};/);
});

// ── 5 ─────────────────────────────────────────────────────────────────────────────────────────
test("5 — pull-back / Undo closes (never deletes) the untouched jobs the cancelled send created", () => {
  const items = [
    { id: 1, raisedInHandoverId: 50, status: "open", kind: "owed", description: "Fit guard" },
    { id: 2, raisedInHandoverId: 50, status: "open", kind: "owed", description: "Before Transfer: Belt ✗" },
    { id: 3, raisedInHandoverId: 50, status: "resolved" },
    { id: 4, raisedInHandoverId: 50, status: "open", receivedQty: 1 },
    { id: 5, raisedInHandoverId: 50, status: "open", receivedAt: "2026-12-24T10:00:00Z" },
    { id: 6, raisedInHandoverId: 51, status: "open" },
    { id: 7, raisedInHandoverId: null, status: "open" },
    { id: 8, raisedInHandoverId: "50", status: "open" },
  ];
  assert.deepEqual(pullBackJobsToClose(items, 50).map((x) => x.id), [1, 2, 8]);
  assert.deepEqual(pullBackJobsToClose(items, null), []);
  assert.match(PULLBACK_JOB_NOTE, /pulled back/);
});

test("5 — handlePullBackHandover closes them with resolvePendingItem + audit, after the cancel succeeded", () => {
  const body = MH.slice(MH.indexOf("const handlePullBackHandover"), MH.indexOf("const repairCancelledHandoverLink"));
  assert.match(body, /const res = await adminCancelHandover\(handoverId, why\);\n\s*if \(!res\.success\) return res; const closedJobs = await import\("\.\/pullBackJobs\.js"\)\.then\(\(x\) => x\.closePullBackJobs\(\{ handoverId, h, machine, shell \}\)\)/);
  const pj = read("src/modules/machine-tracker/pullBackJobs.js");
  assert.match(pj, /for \(const job of pullBackJobsToClose\(list, handoverId\)\)/);
  assert.match(pj, /resolvePendingItem\(job\.id, \{ resolvedBy: currentUser\.id, resolvedInDepartment, notes: PULLBACK_JOB_NOTE \}\)/);
  assert.match(pj, /type: "pending_item_closed_by_pullback"/);
  assert.doesNotMatch(pj, /deletePendingItem|\.delete\(\)/, "never a hard delete");
});

// ── watcher follow-ups (PR #737) ──────────────────────────────────────────────────────────────
test("2b — issuing from store hides the receipt form (qty box, verification, signature) and shows 'Issues N from stock'", () => {
  for (const sel of ["<div data-receive-qty-box ", "<div data-receive-verify="]) {
    const i = MP.indexOf(sel); const head = MP.lastIndexOf("{isReceive && !p.receivedAt", i);
    assert.match(MP.slice(head, i), /^\{isReceive && !p\.receivedAt && recvRoute === "receive" && \(/, `${sel} only for a real receipt`);
  }
  assert.match(MP, /\{isReceive && !p\.receivedAt && recvRoute === "receive" && <ReceiveSignBlock receiverName=\{receiverName\} sigSvg=\{sigSvg\}/);
  assert.match(MP, /\{recvRoute === "issue" && <div data-receive-issue-line[^>]*>Issues \{p\.qty\} from stock<\/div>\}/);
  // the hidden form never blocks Confirm: no missing-field or serial problem on the store routes
  assert.match(MP, /const recvMissing = !isReceive \|\| p\.receivedAt \|\| recvRoute !== "receive" \? "" :/);
  assert.match(MP, /const serialProblem = \(\(\) => \{\n\s*if \(recvRoute !== "receive"\) return "";/);
  // supplier wording: Part received only adds the received quantity to stock
  assert.match(MP, /Recorded as a new delivery from the supplier with Part received below \(the received quantity is added to stock\)\./);
  assert.doesNotMatch(MP, /it is added to stock and issued to this machine/);
});

test("4b — an accept-overdue machine under its target is red on the card too (same as the Late list)", () => {
  assert.equal(cardTimerLate({ handover: { id: 1 }, acceptLate: true, isOverrun: false }), true);
  assert.match(MP, /style=\{cardLate \? \{ background: "rgba\(239,68,68,0\.1\)"/);
  assert.match(MP, /\{cardLate && !t\.isOverrun \? " · accept late" : ""\}/);
  assert.match(MP, /data-card-timer-late=\{cardLate \? "" : undefined\}/);
});

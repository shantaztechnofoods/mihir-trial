// 2026-12-06 — Machine Tracker Hold / Change-stage guards (fix/mt-hold-stage-guards).
// Static checks on src/modules/machine-tracker/{handlers.js,MachinePage.jsx}
// plus the shared inFlight lock behaviour they rely on.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";
import { makeInFlight, BUSY_RESULT } from "../src/utils/inFlight.js";

const H = readSrc("src/modules/machine-tracker/handlers.js");
const P = readSrc("src/modules/machine-tracker/MachinePage.jsx");
const slice = (src, a, b) => { const i = src.indexOf(a); const j = src.indexOf(b, i + 1); assert.ok(i > 0 && j > i, a); return src.slice(i, j); };

test("Change stage re-reads the machine from the DB and refuses a waiting transfer before any write", () => {
  const body = slice(H, "const handleUpdateMachineStage = async (machineId, newStage) => {", "// SERIAL-BASED start production.");
  const read = body.indexOf("await fetchMachineLockState(machineId)");
  const refuse = body.indexOf("A transfer is waiting — accept or pull it back first.");
  const optimistic = body.indexOf("setMachineLog((prev)");
  const write = body.indexOf("await machineAppendHistory(machineId");
  assert.ok(read > 0, "fresh DB read");
  assert.ok(refuse > read && optimistic > refuse && write > optimistic, "read → refuse → optimistic → write");
  assert.match(body, /if \(lock && lock\.pendingHandoverId\) \{/);
});

test("Hold and Change stage run under the shared in-flight lock (own mt- keys, so App's outer guard never blocks them)", () => {
  assert.match(H, /const mtHoldStageLocks = shell\.inFlightRef\?\.current \|\| \{ run: \(_key, fn\) => fn\(\) \};/);
  assert.match(H, /mtHoldStageLocks\.run\(`mt-stage:\$\{machineId\}`, \(\) => updateMachineStageOnce\(machineId, newStage\)\)/);
  assert.match(H, /const handleSetMachineHold = async \(args\) => mtHoldStageLocks\.run\(`mt-hold:\$\{args\?\.machineId\}`, \(\) => setMachineHoldOnce\(args \|\| \{\}\)\);/);
});

test("Hold handler refuses PUTTING ON HOLD a machine outside the user's departments (admins and unassigned users unscoped)", () => {
  const body = slice(H, "const handleSetMachineHold = async", "const handleDeleteMachine = async");
  // 2026-12-07 (fix/mt-regressions, 03 #1) — the database rule (holdAllowedByDb): the receiving
  // department of a waiting hand-over may NOT Resume (the database refused it). Behaviour: tests/mtRegressions.test.mjs.
  // 2026-12-09 (owner, PR feat/mt-hold-release-only) — the department rule now applies to putting ON HOLD
  // only; Release is open to every logged-in user (tests/mtHoldReleaseOnly.test.mjs).
  assert.match(body, /if \(hold && !holdAllowedByDb\(\{ isAdmin, canDo: authCanDo, departments: currentUser\?\.departments, machine: m \}\)\) return \{ success: false, error: "This machine is not in your department\." \};/);
  assert.ok(body.indexOf("holdAllowedByDb(") < body.indexOf("setMachineLog((prev)"), "checked before the optimistic write");
});

test("Hold button is shown only for a machine in the user's department; Release for every logged-in user", () => {
  assert.match(P, /const canHoldMachine = \(m\) => canHoldAny && holdAllowedByDb\(\{ isAdmin: isAdminUser, canDo, departments: assignedDepartments, machine: m \}\);/, "same rule as the database (2026-12-07)");
  // 2026-12-09 (owner) — Release: canReleaseMachine (any logged-in user); Put on hold: canHoldMachine.
  assert.match(P, /const canReleaseMachine = \(m\) => !!onSetMachineHold && mayReleaseHold\(currentUser, m\);/);
  // admin card: the same gate, split so each button sits where it is seen (owner 2026-12-17 11:15, DOM order = visual order)
  assert.match(P, /\{!isComplete && machine\.holdActive && canReleaseMachine\(machine\) && \(/, "admin card: Release hold");
  assert.match(P, /\{!isComplete && !machine\.holdActive && canHoldMachine\(machine\) && \(/, "admin card: Put on hold");
  assert.match(P, /const holdBtn = \(m\) => \(m && m\.holdActive \? canReleaseMachine\(m\) : \(canHoldM && canHoldMachine\(m\)\)\) \?/, "staff card");
  assert.match(P, /held: !!m\.holdActive, canResume: canReleaseMachine\(m\),/, "next-step Resume");
  assert.ok(!/onSetMachineHold && \(isAdminUser \|\| canFinishTransfer\(canDo\) \|\| canDo\("machines", "updateStage"\)\) && \(/.test(P), "old ungated card check is gone");
});

test("inFlight lock: a double tap on the same machine is refused while the first save runs", async () => {
  const L = makeInFlight();
  let release; let writes = 0;
  const slow = () => new Promise((r) => { release = r; }).then(() => { writes += 1; return { success: true }; });
  const first = L.run("hold:7", slow);
  const second = await L.run("hold:7", slow);
  assert.deepEqual(second, BUSY_RESULT);
  const other = L.run("hold:8", async () => ({ success: true }));
  assert.deepEqual(await other, { success: true }, "other machines are not blocked");
  release();
  assert.deepEqual(await first, { success: true });
  assert.equal(writes, 1);
  assert.equal(L.has("hold:7"), false, "key freed after settle");
});

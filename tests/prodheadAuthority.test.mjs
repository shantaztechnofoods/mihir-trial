// tests/prodheadAuthority.test.mjs — the Production Head's full Machine Tracker authority (owner 2027-01-01 18:39 "प्रोडक्शन हेड के
// पास सारी अथॉरिटी रहनी चाहिए मशीन ट्रैकर की", migration 124). Review B1: the client must call fit_pending_part for the head
// (Finish & Transfer + unscoped + no department) — otherwise his Part received booked the part INTO stock and never issued it
// to the machine. Review L1: a departmented login keeps its department rule. Review L3: no department chips for the head.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitAllowedByDb } from "../src/modules/pending-jobs/pendingJobs.js";
import { DEFAULT_ROLES } from "../src/auth/authStore.js";

const job = { id: 1, assignedDepartment: "Assembly", itemCode: "X" };
const machine = { id: 7, currentDepartment: "Electrical" };

test("B1: the Production Head (Finish & Transfer, unscoped, no department) may fit — mirrors fit_pending_part 124", () => {
  assert.equal(fitAllowedByDb({ job, machine, myDepartments: [], canFinish: true, unscoped: true }), true);
});
test("B1: without Finish & Transfer, or not unscoped, still no fit", () => {
  assert.equal(fitAllowedByDb({ job, machine, myDepartments: [], canFinish: false, unscoped: true }), false);
  assert.equal(fitAllowedByDb({ job, machine, myDepartments: [], canFinish: true, unscoped: false }), false);
});
test("L1: a departmented login with release + Finish & Transfer keeps its department rule", () => {
  assert.equal(fitAllowedByDb({ job, machine, myDepartments: ["Mechanical"], canFinish: true, unscoped: true }), false);
  assert.equal(fitAllowedByDb({ job, machine, myDepartments: ["Assembly"], canFinish: true, unscoped: true }), true);
});
test("the receive handler passes unscoped (dbUnscopedBy) to fitAllowedByDb", () => {
  const h = readFileSync(new URL("../src/modules/pending-jobs/handlers.js", import.meta.url), "utf8");
  assert.match(h, /fitAllowedByDb\(\{[^}]*unscoped: dbUnscopedBy\(authCanDo\) \}\)/);
});
test("role: Production Head accept + finish + rack BOM; NOT pending.fulfill / updateStage / configDept / acceptReady", () => {
  const a = DEFAULT_ROLES["Production Head"].actions;
  assert.equal(a.machines.accept && a.machines.finishTransfer && a.machines.release && a.machines.dispatch && a.outward.bom, true);
  assert.equal(!!a.pending.fulfill || !!a.machines.updateStage || !!a.machines.configDept || !!a.machines.acceptReady, false);
  const mig = readFileSync(new URL("../supabase/migrations/124_prodhead_full_mt.sql", import.meta.url), "utf8");
  assert.ok(!/'\{pending,fulfill\}'/.test(mig), "124 does not grant pending.fulfill");
  assert.match(mig, /public\.dept_unscoped\(\) AND cardinality\(v_depts\) = 0\)/, "124 fit branch only for a login with no department");
});
test("L3: no department chips for the Production Head in User Management", () => {
  const u = readFileSync(new URL("../src/modules/users-roles/UserManagementPage.jsx", import.meta.url), "utf8");
  assert.match(u, /if \(form\.role === "Production Head"\) return false;/);
});

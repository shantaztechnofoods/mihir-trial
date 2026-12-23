// 2026-12-23 (MT audit m11) — who sees "Part received" on a pending part.
//
// Audit: a Mechanical login sees "Part received" on "Gearbox × 1 · Stores".
// Checked against the server: the database rule pending_can_act (migration 058,
// used by the receive policy, 074 / 069) lets act on a job
//   (1) the job's ASSIGNED department,
//   (2) the department that HOLDS the machine now ("BOM Issued" counts as Assembly),
//   (3) on a Stores job, anyone with the stock-inward permission.
// The owner restored (2) on 2026-12-07 ("restore 950a982": "Assembly can again
// mark Part received on a Stores job of its machine"). So a Mechanical worker
// holding the machine CAN receive the Stores part, and the button is right.
// What must never happen: the button shown to someone the server refuses
// (another department's machine), or hidden from someone it allows.
// This test pins the client gate to the server rule, case by case.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { canActOnPendingJob } from "../src/modules/pending-jobs/pendingJobs.js";

const mig058 = fs.readFileSync(new URL("../supabase/migrations/058_department_rls.sql", import.meta.url), "utf8");

// The server rule, as a JS model of pending_can_act (058) for a scoped user.
const effDept = (d) => (d === "BOM Issued" ? "Assembly" : d);
const serverCanAct = ({ myDepartments, assigned, machineDept, canInward }) =>
  (!!assigned && myDepartments.includes(effDept(assigned)))
  || (!!machineDept && myDepartments.includes(effDept(machineDept)))
  || ((assigned || "") === "Stores" && canInward);

const client = ({ myDepartments, assigned, machineDept, canInward, canFinish = true }) => canActOnPendingJob({
  job: { assignedDepartment: assigned, itemName: "Gearbox", qty: 1, status: "open" },
  machine: { currentDepartment: machineDept, stage: machineDept },
  isAdmin: false, myDepartments, canFinish, canInward, unscoped: false, action: "receive", dbScoped: true,
});

test("m11: the server rule pending_can_act still has its three arms (058)", () => {
  const body = mig058.match(/FUNCTION public\.pending_can_act[\s\S]*?\$\$;/)[0];
  assert.match(body, /public\.in_dept\(p_assigned\)/, "arm 1: the assigned department");
  assert.match(body, /machine_log m WHERE m\.id = p_machine_id AND public\.in_dept\(m\.current_department\)/, "arm 2: the department holding the machine");
  assert.match(body, /COALESCE\(p_assigned, ''\) = 'Stores' AND public\.has_permission\('inward', 'submit'\)/, "arm 3: Stores job + stock inward");
  assert.match(mig058, /eff_dept\(d text\)[\s\S]*?WHEN d = 'BOM Issued' THEN 'Assembly'/, "BOM Issued counts as Assembly");
});

test("m11: the audit case — Mechanical holds the machine, Stores part → Part received shown (server allows)", () => {
  const c = { myDepartments: ["Mechanical"], assigned: "Stores", machineDept: "Mechanical", canInward: false };
  assert.equal(serverCanAct(c), true);
  assert.equal(client(c), true);
});

test("m11: Mechanical login, Stores part on a machine in Electrical → hidden (server refuses)", () => {
  const c = { myDepartments: ["Mechanical"], assigned: "Stores", machineDept: "Electrical", canInward: false };
  assert.equal(serverCanAct(c), false);
  assert.equal(client(c), false);
});

test("m11: a store keeper (stock inward, no Finish) receives a Stores part anywhere; not a Mechanical part", () => {
  assert.equal(client({ myDepartments: ["Stores"], assigned: "Stores", machineDept: "Electrical", canInward: true, canFinish: false }), true);
  assert.equal(client({ myDepartments: ["Stores"], assigned: "Mechanical", machineDept: "Electrical", canInward: true, canFinish: false }), false);
});

test("m11: client gate == server rule for every department / owner / machine combination", () => {
  const depts = ["Assembly", "Mechanical", "Electrical", "Trial"];
  const owners = ["Stores", "", ...depts];
  const holders = ["BOM Issued", ...depts];
  let n = 0;
  for (const me of depts) for (const assigned of owners) for (const machineDept of holders) for (const canInward of [false, true]) {
    const c = { myDepartments: [me], assigned, machineDept, canInward };
    assert.equal(client(c), serverCanAct(c), `${me} · job ${assigned || "(none)"} · machine in ${machineDept} · inward=${canInward}`);
    n++;
  }
  assert.equal(n, 4 * 6 * 5 * 2);
});

test("m11: without Finish & Transfer a department worker never sees it on a non-Stores job (no false button)", () => {
  assert.equal(client({ myDepartments: ["Mechanical"], assigned: "Mechanical", machineDept: "Mechanical", canInward: false, canFinish: false }), false);
});

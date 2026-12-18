// 2026-12-18 — the Machine Tracker "Called" items must also show on that machine's card sheet
// (View pending). Owner, 2026-12-18 10:59: "पर्टिकुलर वही मशीन के पेंडिंग जॉब्स होंगे ना, वो ऊपर जो
// कॉल वाला है वो, तो वो अच्छे से काम कर लो".
// Pinned here: one shared selector (calledJobsForMachine + calledScopeDepartments) gives, machine by
// machine, exactly the items the Called button counts — same open rule, same department scope,
// with id types mixed (bigint / string / number) — and the card sheet is wired to it.
process.env.TZ = "Asia/Kolkata";
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });

const { calledJobsFor } = await import("../src/modules/pending-jobs/calledJobs.js");
const { calledJobsForMachine, calledScopeDepartments } = await import("../src/modules/pending-jobs/calledForMachine.js");

const job = (o = {}) => ({ id: 1, machineId: 7, status: "open", kind: "fault", description: "Gearbox noise", assignedDepartment: "Electrical", raisedInDepartment: "Mechanical", ...o });
// Machine ids as they really arrive: 7 (local number), "7" (data attribute / URL), 7n-like big ids as strings.
const ITEMS = [
  job({ id: 1, machineId: 7, assignedDepartment: "Electrical", description: "Wiring loose" }),
  job({ id: 2, machineId: "7", assignedDepartment: "Mechanical", description: "Belt guard rattles" }),
  job({ id: 3, machineId: 8, assignedDepartment: "Trial" }),
  job({ id: 4, machineId: "9007199254740993", assignedDepartment: "Stores", kind: "owed", description: "Part not issued at BOM Outward: Gearbox", itemName: "Gearbox", qty: 1 }),
  job({ id: 5, machineId: 7, assignedDepartment: "Electrical", status: "resolved" }),                 // closed: never shown
  job({ id: 6, machineId: 7, assignedDepartment: "Stores", itemName: "Relay", qty: 1, receivedAt: "2026-12-18T05:00:00Z" }), // received part: done
  job({ id: 7, machineId: null, assignedDepartment: "Electrical" }),                                   // no machine: never on a card
  job({ id: 8, machineId: 8, kind: "owed", assignedDepartment: "Mechanical", description: "Comment: paint touch-up" }),
];
const MACHINES = [7, "8", "9007199254740993", 10];
const SUPER = { id: "u-sa", role: "super_admin" };
const MECH_HEAD = { id: "u-mh", role: "Department Head", departments: ["Mechanical"] };

test("the pending-jobs public index exports the shared selector", () => {
  assert.match(readSrc("src/modules/pending-jobs/index.js"), /export \{ calledJobsForMachine, calledScopeDepartments \} from "\.\/calledForMachine\.js";/);
  assert.equal(typeof calledJobsForMachine, "function");
});

test("scope: admin = the Called button's (scopeMine ? myDepartments : null); staff = assigned + headed", () => {
  assert.equal(calledScopeDepartments({ staffMode: false, scopeMine: false, myDepartments: ["Mechanical"] }), null);
  assert.deepEqual(calledScopeDepartments({ staffMode: false, scopeMine: true, myDepartments: ["Mechanical"] }), ["Mechanical"]);
  assert.deepEqual(calledScopeDepartments({ staffMode: true, scopeMine: true, myDepartments: ["Mechanical"], headDepartments: ["Trial"] }), ["Mechanical", "Trial"]);
  assert.deepEqual(calledScopeDepartments({}), null);
});

for (const [who, user, scopeArgs] of [
  ["Super Admin, all machines", SUPER, { staffMode: false, scopeMine: false, myDepartments: [] }],
  ["Super Admin, My departments view", SUPER, { staffMode: false, scopeMine: true, myDepartments: ["Mechanical"] }],
  ["Mechanical head (staff)", MECH_HEAD, { staffMode: true, scopeMine: true, myDepartments: ["Mechanical"], headDepartments: [] }],
]) {
  test(`${who}: per machine = exactly the Called button's items, nothing lost, nothing extra`, () => {
    const departments = calledScopeDepartments(scopeArgs);
    // What the Called button counts (MachinePage) / what the staff "Pending jobs for your department" lists.
    const button = calledJobsFor({ items: ITEMS, user, departments: scopeArgs.staffMode ? departments : (scopeArgs.scopeMine ? scopeArgs.myDepartments : null) });
    const perMachine = MACHINES.flatMap((mid) => calledJobsForMachine({ items: ITEMS, user, departments, machineId: mid }));
    const onSomeMachine = button.filter((p) => p.machineId != null);
    assert.deepEqual(perMachine.map((p) => p.id).sort(), onSomeMachine.map((p) => p.id).sort());
  });
}

test("Super Admin: machine 7 (number) gets the string-id call too; other machines' calls are not shown", () => {
  const ids = (mid) => calledJobsForMachine({ items: ITEMS, user: SUPER, departments: null, machineId: mid }).map((p) => p.id).sort();
  assert.deepEqual(ids(7), [1, 2]);
  assert.deepEqual(ids("7"), [1, 2]);
  assert.deepEqual(ids(8), [3, 8]);
  assert.deepEqual(ids("9007199254740993"), [4]);
  assert.deepEqual(ids(10), []);
  assert.deepEqual(ids(null), []);
  assert.deepEqual(ids(undefined), []);
});

test("Mechanical head: only the calls to Mechanical on that machine", () => {
  const departments = calledScopeDepartments({ staffMode: true, myDepartments: ["Mechanical"] });
  assert.deepEqual(calledJobsForMachine({ items: ITEMS, user: MECH_HEAD, departments, machineId: "7" }).map((p) => p.id), [2]);
  assert.deepEqual(calledJobsForMachine({ items: ITEMS, user: MECH_HEAD, departments, machineId: 8 }).map((p) => p.id), [8]);
  assert.deepEqual(calledJobsForMachine({ items: ITEMS, user: null, departments, machineId: 7 }), []);
});

test("the card's View pending sheet is wired to the shared selector with the Called button's scope", () => {
  const page = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  const sheet = page.slice(page.indexOf("<MachineJobsSheet "), page.indexOf("<MachineJobsSheet ") + 1200);
  assert.match(sheet, /called=\{calledJobsForMachine\(\{ items: pendingHandoverItems, user: currentUser, departments: calledScopeDepartments\(\{ staffMode, scopeMine, myDepartments, headDepartments \}\), machineId: m\.id \}\)\}/);
  // the Called button still counts with the same rule (unchanged line)
  assert.match(page, /const calledN = calledJobsFor\(\{ items: pendingHandoverItems, user: currentUser, departments: scopeMine \? myDepartments : null \}\)\.length;/);
  const comp = readSrc("src/modules/machine-tracker/MachineJobsSheet.jsx");
  assert.match(comp, /\{called && <CalledInSheet called=\{called\}/);
  const row = readSrc("src/modules/machine-tracker/CalledInSheet.jsx");
  assert.match(row, /Called: \{p\.assignedDepartment \|\| "Unassigned"\}/);
  assert.match(row, /data-sheet-called-item=\{p\.id\}/);
});

// Owner 2027-01-01 12:15 / 12:18 — a Department worker with 2+ departments (Vicky Gamit: Electrical + Trial;
// Jayesh: Mechanical + Assembly) picks ONE department in the left menu and every page sees him as a worker of
// that department only, never a merged screen. Everyone else is untouched. src/app/workDepartment.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { workDeptView, workDeptMemory } from "../src/app/workDepartment.js";
const workDepartmentChoices = (u) => workDeptView(u)[1];
const viewAsDepartment = (u, d) => workDeptView(u, d)[0];
import { incomingCounts } from "../src/app/layout/workDeptCounts.js";

const vicky = { id: "u_vicky", role: "dept_staff", departments: ["Trial", "Electrical"] };
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), _m: m }; };

test("choices: only a Department worker with 2+ line departments, in line order", () => {
  assert.deepEqual(workDepartmentChoices(vicky), ["Electrical", "Trial"]);
  assert.deepEqual(workDepartmentChoices({ role: "dept_staff", departments: ["Mechanical"] }), [], "one department: no switch");
  assert.deepEqual(workDepartmentChoices({ role: "Production", departments: ["Assembly", "Mechanical"] }), [], "a head keeps his own view");
  assert.deepEqual(workDepartmentChoices({ role: "super_admin", departments: [] }), []);
  assert.deepEqual(workDepartmentChoices({ role: "dept_staff", departments: ["Stores", "Trial"] }), [], "only production departments count");
  assert.deepEqual(workDepartmentChoices(null), []);
});

test("view: the picked department only; unknown / missing pick → first in line order", () => {
  assert.deepEqual(viewAsDepartment(vicky, "Trial").departments, ["Trial"]);
  assert.deepEqual(viewAsDepartment(vicky, null).departments, ["Electrical"]);
  assert.deepEqual(viewAsDepartment(vicky, "Assembly").departments, ["Electrical"], "a department he does not have is never shown");
  assert.equal(viewAsDepartment(vicky, "Trial").id, "u_vicky");
  assert.deepEqual(vicky.departments, ["Trial", "Electrical"], "the login itself is never changed");
});

test("everyone else gets the very same user object back (no change for single-department users, heads, admins)", () => {
  for (const u of [{ role: "dept_staff", departments: ["Assembly"] }, { role: "Production", departments: ["Assembly", "Trial"] }, { role: "Admin", departments: [] }]) {
    assert.equal(viewAsDepartment(u, "Trial"), u);
  }
  assert.equal(viewAsDepartment(null, "Trial"), null);
});

test("incoming counts: pending hand-overs waiting for each of his departments", () => {
  const hs = [{ status: "pending", toDepartment: "Trial" }, { status: "accepted", toDepartment: "Trial" }, { status: "pending", toDepartment: "Mechanical" }];
  assert.deepEqual(incomingCounts(hs, ["Electrical", "Trial"]), { Electrical: 0, Trial: 1 });
  assert.deepEqual(incomingCounts(null, ["Trial"]), { Trial: 0 });
});

test("the pick is remembered per user for this tab (sessionStorage); blocked storage never throws", () => {
  const s = memStore();
  assert.equal(workDeptMemory("u_vicky", "Trial", s), "Trial");
  assert.equal(workDeptMemory("u_vicky", undefined, s), "Trial");
  assert.equal(workDeptMemory("u_other", undefined, s), null, "another login on the same tab starts fresh");
  const boom = { getItem() { throw new Error("blocked"); }, setItem() { throw new Error("blocked"); } };
  assert.equal(workDeptMemory("u_vicky", undefined, boom), null);
  assert.equal(workDeptMemory("u_vicky", "Trial", boom), "Trial", "a pick still works when storage is blocked");
  // CI e2e self-heal-dialog "blocked storage: signs in": reading window.sessionStorage itself throws there,
  // so it must be read INSIDE the try (it was a default parameter, evaluated before the try).
  const had = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", { configurable: true, get() { return { get sessionStorage() { throw new Error("SecurityError"); } }; } });
  try {
    assert.doesNotThrow(() => workDeptMemory("u_vicky"));
    assert.equal(workDeptMemory("u_vicky"), null);
    assert.equal(workDeptMemory("u_vicky", "Trial"), "Trial");
  } finally { if (had) Object.defineProperty(globalThis, "window", had); else delete globalThis.window; }
  const src = readFileSync(new URL("../src/app/workDepartment.js", import.meta.url), "utf8");
  assert.ok(src.includes("window.sessionStorage") && !src.includes("localStorage"), "session only, never localStorage");
});

test("App gives every page the department view; the Sidebar shows the switch; the server allows 2+ departments", () => {
  const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /const \{ currentUser: authUser, canDo: authCanDo/);
  assert.match(app, /const \[currentUser, workDepts\] = useMemo\(\(\) => workDeptView\(authUser, workDeptWanted\)/);
  assert.match(app, /workDeptSwitch=\{workDept && \{ depts: workDepts, value: workDept/);
  const sb = readFileSync(new URL("../src/app/layout/WorkDeptSwitch.jsx", import.meta.url), "utf8");
  assert.match(readFileSync(new URL("../src/app/layout/Sidebar.jsx", import.meta.url), "utf8"), /React\.lazy\(\(\) => import\("\.\/WorkDeptSwitch\.jsx"\)\)/);
  assert.match(sb, /data-work-dept-switch/);
  assert.match(sb, /role="radio" aria-checked=\{on\}/);
  const srv = readFileSync(new URL("../supabase/functions/admin-create-user/userAdmin.js", import.meta.url), "utf8");
  assert.match(srv, /DEPT_STAFF_ROLE && list\.length < 1\)/);
  assert.ok(!/list\.length !== 1/.test(srv), "the exactly-one rule is gone on the server");
});

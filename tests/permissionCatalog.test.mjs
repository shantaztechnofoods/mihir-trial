// feat/roles-organize (owner 2026-12-15 16:03): "organise the whole role permissions,
// fix any gap". Pins the gaps found by the audit so they cannot come back:
//   1. machines.accept / finishTransfer / release / configDept and outward.delete were
//      checked by the screens AND the database but never shown in Role Management, so
//      no role (above all a NEW role) could be given or refused them there.
//   2. Showing them changes nobody's access (missing key == false everywhere).
//   3. Every switch has a plain-English label + help, every page sits in one section,
//      the fixed (role-only) rules are listed, and Compare roles reads roles exactly
//      the way canDo / canView do.
// On origin/main 4970e99 test 1 fails (the keys are missing from ROLE_MODULE_ACTIONS)
// and the catalog file does not exist.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { ROLE_PAGE_ROWS, ROLE_MODULE_ACTIONS, ROLE_EXTRA_ACTIONS, normalizeRoleForm, setPage, setAction } from "../src/utils/roleEditor.js";
import { DEFAULT_ROLES, resolveCanDo, resolveCanView } from "../src/auth/authStore.js";
import {
  PERMISSION_SECTIONS, ACTION_INFO, FIXED_RULES, PAGE_HELP, orderedActions, actionLabel, actionHelp,
  sectionedRows, searchRows, compareMatrix, fixedRulesFor,
} from "../src/auth/permissionCatalog.js";

const ROOT = new URL("..", import.meta.url).pathname;
function walk(dir, out = []) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}
const srcFiles = walk(join(ROOT, "src")).filter((f) => /\.(jsx?|mjs)$/.test(f));
const usedKeys = new Set();
for (const f of srcFiles) {
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/[cC]anDo\??\.?\(\s*["'](\w+)["']\s*,\s*["'](\w+)["']/g)) usedKeys.add(`${m[1]}.${m[2]}`);
}
const dbKeys = new Set();
for (const f of walk(join(ROOT, "supabase/migrations")).filter((x) => x.endsWith(".sql") && !x.endsWith("_rollback.sql"))) {
  const t = readFileSync(f, "utf8");
  for (const m of t.matchAll(/has_permission\(\s*'(\w+)'\s*,\s*'(\w+)'/g)) if (m[1] !== "m") dbKeys.add(`${m[1]}.${m[2]}`);
}
const shown = (key) => { const [m, a] = key.split("."); return (ROLE_MODULE_ACTIONS[m] || []).includes(a); };

test("every canDo(module, action) key used in src/ is a switch in Role Management", () => {
  assert.ok(usedKeys.size >= 25, `scan found ${usedKeys.size} keys`);
  const missing = [...usedKeys].filter((k) => !shown(k));
  assert.deepEqual(missing, [], `checked in code but not assignable: ${missing.join(", ")}`);
  for (const k of ["machines.accept", "machines.finishTransfer", "machines.release", "machines.configDept", "outward.delete"]) assert.ok(shown(k), k);
});

test("every has_permission(module, action) key in the migrations is a switch in Role Management", () => {
  assert.ok(dbKeys.size >= 25, `scan found ${dbKeys.size} keys`);
  const missing = [...dbKeys].filter((k) => !shown(k));
  assert.deepEqual(missing, [], `checked by the database but not assignable: ${missing.join(", ")}`);
});

test("nothing was removed from the editor: the old keys are all still there", () => {
  const before = {
    inventory: ["add", "edit", "delete", "adjust"], pipeline: ["create", "approve", "reject", "ordered", "receive", "delete"],
    outward: ["bom", "manual", "editBOM"], machines: ["updateStage"], vendors: ["add", "edit", "delete"], inward: ["submit"],
    pending: ["fulfill", "clear"], users: ["view", "create", "edit", "delete"], roles: ["view", "create", "edit", "delete"],
  };
  for (const [m, acts] of Object.entries(before)) for (const a of acts) assert.ok(ROLE_MODULE_ACTIONS[m].includes(a), `${m}.${a}`);
  for (const [m, acts] of Object.entries(ROLE_EXTRA_ACTIONS)) for (const a of acts) assert.equal(ROLE_MODULE_ACTIONS[m].filter((x) => x === a).length, 1, `${m}.${a} once`);
});

test("showing the new switches changes nobody's access (default roles, open + save round trip)", () => {
  for (const [key, role] of Object.entries(DEFAULT_ROLES)) {
    const saved = normalizeRoleForm(role, key);   // what Save writes after opening the editor
    const user = { role: key };
    for (const [m, acts] of Object.entries(ROLE_MODULE_ACTIONS)) for (const a of acts) {
      assert.equal(resolveCanDo(user, { [key]: saved }, m, a), resolveCanDo(user, { [key]: role }, m, a), `${key} ${m}.${a}`);
    }
    for (const r of ROLE_PAGE_ROWS) assert.equal(resolveCanView(user, { [key]: saved }, r.page), resolveCanView(user, { [key]: role }, r.page));
  }
});

test("a NEW role can now be given Accept / Finish & Transfer / Send off rack in the editor", () => {
  let f = normalizeRoleForm({ label: "Floor", pages: [], actions: {} });
  assert.equal(f.actions.machines.accept, false);
  f = setPage(f, "machines", true);
  for (const a of ["accept", "finishTransfer", "release"]) f = setAction(f, "machines", a, true);
  const roles = { floor: f }; const u = { role: "floor" };
  assert.equal(resolveCanDo(u, roles, "machines", "accept"), true);
  assert.equal(resolveCanDo(u, roles, "machines", "finishTransfer"), true);
  assert.equal(resolveCanDo(u, roles, "machines", "release"), true);
  assert.equal(resolveCanDo(u, roles, "machines", "updateStage"), false);
});

test("every switch has a plain-English label; every key known today also has help", () => {
  for (const [m, acts] of Object.entries(ROLE_MODULE_ACTIONS)) for (const a of acts) {
    const label = actionLabel(m, a);
    assert.ok(label && label !== a, `${m}.${a} label`);
  }
  for (const k of Object.keys(ACTION_INFO)) {
    assert.ok(shown(k), `ACTION_INFO ${k} is a real switch`);
    assert.ok(ACTION_INFO[k].help.length > 10, `${k} help`);
    assert.ok(!/[ऀ-ॿ]/.test(ACTION_INFO[k].label + ACTION_INFO[k].help), "English only");
  }
  for (const k of usedKeys) assert.ok(actionHelp(...k.split(".")), `${k} has help`);
});

test("orderedActions shows every key of a module exactly once (a key added later still shows)", () => {
  for (const [m, acts] of Object.entries(ROLE_MODULE_ACTIONS)) {
    const o = orderedActions(m);
    assert.deepEqual([...o].sort(), [...acts].sort(), m);
  }
  assert.deepEqual(orderedActions("machines").slice(0, 2), ["accept", "finishTransfer"]);
});

test("every page sits in exactly one section; sections follow departments", () => {
  const pages = sectionedRows().flatMap((s) => s.rows.map((r) => r.page));
  assert.deepEqual([...pages].sort(), ROLE_PAGE_ROWS.map((r) => r.page).sort());
  assert.equal(new Set(pages).size, pages.length);
  assert.deepEqual(PERMISSION_SECTIONS.map((s) => s.id), ["stores", "production", "insights", "admin"]);
  assert.ok(sectionedRows().every((s) => s.id !== "other"), "no page falls into Other");
  for (const r of ROLE_PAGE_ROWS) assert.ok(PAGE_HELP[r.page], `page help ${r.page}`);
});

test("fixed rules point at real pages and include the new role-only features", () => {
  const pages = new Set(ROLE_PAGE_ROWS.map((r) => r.page));
  for (const f of FIXED_RULES) assert.ok(pages.has(f.page), f.text);
  const mt = fixedRulesFor("machines").map((f) => f.text).join(" | ");
  for (const s of ["Delete a machine", "serial number", "trial video", "Pull back", "Call department", "pending job"]) assert.ok(mt.includes(s), s);
  assert.ok(fixedRulesFor("users").some((f) => /Super Admin only/.test(f.who)), "owner rule 43");
});

test("search finds a switch by what it does, not only by page name", () => {
  const pagesFor = (q) => searchRows(q).map((r) => r.page);
  assert.ok(pagesFor("trial video").includes("machines"));
  assert.ok(pagesFor("serial").includes("machines"));
  assert.ok(pagesFor("Reverse Receive").includes("pipeline"));
  assert.ok(pagesFor("Fill Rack").includes("outward"));
  assert.ok(pagesFor("whatsapp").includes("users"), "Edit login also opens WhatsApp settings");
  assert.deepEqual(searchRows(""), ROLE_PAGE_ROWS);
  assert.deepEqual(searchRows("zzzz-no-such"), []);
});

test("Compare roles reads every role exactly like canView / canDo", () => {
  const roles = { ...DEFAULT_ROLES, super_admin: { label: "SA", pages: [], actions: {} } };
  const cmp = compareMatrix(roles);
  assert.ok(!cmp.roleKeys.includes("super_admin"), "Super Admin has its own always-yes column");
  for (const sec of cmp.sections) for (const line of sec.lines) {
    cmp.roleKeys.forEach((k, i) => {
      const u = { role: k };
      const want = line.kind === "page" ? resolveCanView(u, roles, line.page) : resolveCanDo(u, roles, ...line.id.split("."));
      assert.equal(line.cells[i], !!want, `${k} ${line.id}`);
    });
  }
  const lines = cmp.sections.flatMap((s) => s.lines).map((l) => l.id);
  assert.ok(lines.includes("machines.accept") && lines.includes("page.machines"));
});

test("Role Management screen uses the catalog (sections, all keys, help, Compare roles)", () => {
  const src = readFileSync(join(ROOT, "src/modules/users-roles/RoleManagementPage.jsx"), "utf8");
  for (const s of ["sectionedRows(searchRows(pageQuery))", "orderedActions(row.module)", "actionHelp(row.module, a)", "fixedRulesFor(row.page)",
    "compareMatrix(roles)", "data-compare-roles", "Compare roles", "Copy from role", "Reset to Defaults", "Search pages or permissions"]) {
    assert.ok(src.includes(s), s);
  }
  assert.ok(!src.includes("ROLE_MODULE_ACTIONS[row.module]"), "the grid no longer reads the short list directly");
});

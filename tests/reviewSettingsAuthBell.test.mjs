// Combined review 2026-12-06 fixes:
//   #1  a Settings save never wipes a working day set from the bell / another device
//   #3  an admin's edit (departments / role) reaches the edited user's open tab
//   more: a bell dismissal of a low-stock alert expires when the stock or the day changes
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";
import { withLiveWorkCalendar, setWorkingDay, keepWorkCalendar } from "../src/utils/workDays.js";
import { profileRefresh, decideAccountCheck } from "../src/auth/sessionDecisions.js";
import { stockAlertId, activeNotifications } from "../src/app/layout/notifAccess.js";

// ── #1 ─────────────────────────────────────────────────────────────────────
test("#1 a stale form save keeps the live working-day list", () => {
  const formOpened = { company: "A", departmentHeads: { Assembly: "u1" } };
  // While the form is dirty, the bell marks Tue 9 Dec a working day.
  const live = { ...formOpened, departmentHeads: setWorkingDay(formOpened, "2026-12-09", true) };
  // The form saves its old copy, with its own unrelated edit.
  const form = { ...formOpened, company: "B" };
  const out = withLiveWorkCalendar(form, live);
  assert.deepEqual(out.departmentHeads.workCalendar.working_days, ["2026-12-09"]);
  assert.equal(out.company, "B");
  assert.equal(out.departmentHeads.Assembly, "u1");
});

test("#1 the form's own department-head edits are kept, the calendar comes from live", () => {
  const live = { departmentHeads: { Assembly: "u1", workCalendar: { working_days: ["2026-12-09", "2026-12-16"] } } };
  const form = { departmentHeads: { Assembly: "u2", Mechanical: "u3", workCalendar: { working_days: ["2026-12-09"] } } };
  const out = withLiveWorkCalendar(form, live);
  assert.equal(out.departmentHeads.Assembly, "u2");
  assert.equal(out.departmentHeads.Mechanical, "u3");
  assert.deepEqual(out.departmentHeads.workCalendar.working_days, ["2026-12-09", "2026-12-16"]);
  // An off day switched back by another device is not resurrected either.
  const live2 = { departmentHeads: { workCalendar: { working_days: [] } } };
  assert.deepEqual(withLiveWorkCalendar(form, live2).departmentHeads.workCalendar.working_days, []);
});

test("#1 no live calendar: the form value is left untouched", () => {
  const form = { departmentHeads: { Assembly: "u1" } };
  assert.equal(withLiveWorkCalendar(form, { departmentHeads: {} }), form);
  assert.equal(withLiveWorkCalendar(form, null), form);
  assert.equal(withLiveWorkCalendar(null, {}), null);
  assert.deepEqual(keepWorkCalendar({ A: 1 }, {}), { A: 1 });
});

test("#1 wiring: handleSaveSettings merges with the LIVE settings; heads save uses the live prop", () => {
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /const before = settingsLiveRef\.current \|\| settings \|\| \{\};/);
  assert.match(app, /const newSettings = withLiveWorkCalendar\(formSettings, before\);/);
  assert.match(app, /settingsLiveRef\.current = settings;/);
  const page = readSrc("src/modules/settings/SettingsPage.jsx");
  assert.match(page, /keepWorkCalendar\(heads, initialSettings\)/);
});

// ── #3 ─────────────────────────────────────────────────────────────────────
const worker = { id: "w1", username: "ravi", fullName: "Ravi", mobile: "", role: "operator", status: "active", overrides: null, lastLogin: "2026-12-06T08:00:00Z", departments: ["Assembly"] };

test("#3 a department move is detected; role unchanged", () => {
  const r = profileRefresh(worker, { ...worker, departments: ["Mechanical"] });
  assert.deepEqual(r, { changed: true, roleChanged: false });
});

test("#3 a role change is detected (roles map refreshed too)", () => {
  assert.deepEqual(profileRefresh(worker, { ...worker, role: "dept_head" }), { changed: true, roleChanged: true });
});

test("#3 nothing changed (lastLogin and department order ignored) → no refresh", () => {
  assert.deepEqual(profileRefresh(worker, { ...worker, lastLogin: "2026-12-07T08:00:00Z" }), { changed: false, roleChanged: false });
  const two = { ...worker, departments: ["Assembly", "Trial"] };
  assert.deepEqual(profileRefresh(two, { ...two, departments: ["Trial", "Assembly"] }), { changed: false, roleChanged: false });
});

test("#3 never applies a different user's row or a missing row", () => {
  assert.equal(profileRefresh(worker, { ...worker, id: "x" }).changed, false);
  assert.equal(profileRefresh(worker, null).changed, false);
  assert.equal(profileRefresh(null, worker).changed, false);
});

test("#3 the refresh only runs on an 'ok' re-check — network errors never sign out", () => {
  const next = { ...worker, departments: ["Mechanical"] };
  assert.equal(decideAccountCheck({ loadedUserId: "w1", authUserId: "w1", profile: next }).action, "ok");
  assert.equal(decideAccountCheck({ loadedUserId: "w1", failed: true }).action, "stay");
});

test("#3 wiring: checkAccount applies the fresh profile on 'ok' without signing out", () => {
  const src = readSrc("src/auth/AuthContext.jsx");
  const i = src.indexOf('if (decision.action === "ok") {');
  assert.ok(i > 0, "ok branch present");
  const block = src.slice(i, src.indexOf('if (decision.action !== "signout") return;', i));
  assert.match(block, /profileRefresh\(supaUserRef\.current, profile\)/);
  assert.match(block, /setSupaUser\(profile\)/);
  assert.match(block, /fetchRoles: fetchAllRoles/);   // roles re-read on every ok re-check (regression-hunt 13 #1)
  assert.doesNotMatch(block, /signOut|setSupaUser\(null\)/);
  assert.match(src, /supaUserRef\.current = supaUser;/);
});

// ── bell: low-stock dismissals expire ───────────────────────────────────────
const DAY1 = Date.parse("2026-12-06T10:00:00+05:30");
const DAY1_LATE = Date.parse("2026-12-06T23:50:00+05:30");
const DAY2 = Date.parse("2026-12-07T00:10:00+05:30");
const bearing = { code: "BR-6204", stock: 2 };

test("bell: same stock, same IST day → same id (dismissal holds)", () => {
  assert.equal(stockAlertId("critical", bearing, DAY1), stockAlertId("critical", bearing, DAY1_LATE));
  assert.equal(stockAlertId("critical", bearing, DAY1), "critical-BR-6204@2@2026-12-06");
});

test("bell: stock change or the next IST day → new id (alert comes back)", () => {
  const id = stockAlertId("critical", bearing, DAY1);
  assert.notEqual(stockAlertId("critical", { ...bearing, stock: 1 }, DAY1), id);
  assert.notEqual(stockAlertId("critical", bearing, DAY2), id);
  assert.notEqual(stockAlertId("warning", bearing, DAY1), id);
  assert.equal(stockAlertId("warning", { code: "X" }, DAY1), "warning-X@?@2026-12-06");
});

test("bell: a dismissed alert is hidden, then shows again after the stock moves", () => {
  const dismissed = new Set([stockAlertId("critical", bearing, DAY1)]);
  const list1 = [{ id: stockAlertId("critical", bearing, DAY1), type: "critical" }];
  assert.equal(activeNotifications(list1, () => true, dismissed).length, 0);
  const list2 = [{ id: stockAlertId("critical", { ...bearing, stock: 0 }, DAY1), type: "critical" }];
  assert.equal(activeNotifications(list2, () => true, dismissed).length, 1);
});

test("bell wiring: App builds low-stock ids with stockAlertId", () => {
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /id: stockAlertId\("critical", i, bellNowMs\)/);
  assert.match(app, /id: stockAlertId\("warning", i, bellNowMs\)/);
  assert.doesNotMatch(app, /id: `critical-\$\{i\.code\}`/);
});

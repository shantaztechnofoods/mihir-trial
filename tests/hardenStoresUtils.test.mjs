// 2026-12-07 — harden/stores-utils: one test per weakness fixed in
// src/stores + src/utils. Each test fails on origin/main 52b4b23 and passes
// with the fix. Mock-based like tests/hardenStores.test.mjs
// (run with --experimental-test-module-mocks; scripts/run-tests.mjs does that).
import { test, mock } from "node:test";
import assert from "node:assert/strict";

let CLIENT = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => true, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co",
    SUPABASE_ANON_KEY: "stub-anon-key", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});

globalThis.localStorage = { _m: new Map(), getItem(k) { return this._m.has(k) ? this._m.get(k) : null; }, setItem(k, v) { this._m.set(k, String(v)); }, removeItem(k) { this._m.delete(k); } };

const settings  = await import("../src/stores/settingsStore.js");
const roles     = await import("../src/stores/rolesStore.js");
const adminApi  = await import("../src/stores/adminApi.js");
const followups = await import("../src/stores/followupsStore.js");
const archive   = await import("../src/utils/archive.js");
const { preferredVendorName } = await import("../src/utils/preferredVendor.js");

// A PostgREST-like builder: every chained call is recorded; the awaited result
// is `answer(table, ops)`.
function fakeClient(answer) {
  const calls = [];
  return {
    __calls: calls,
    from(table) {
      const ops = []; const b = {};
      for (const m of ["select", "eq", "update", "delete", "insert", "upsert", "single", "maybeSingle"]) b[m] = (...a) => { ops.push({ op: m, args: a }); return b; };
      b.then = (ok, err) => { calls.push({ table, ops }); return Promise.resolve(answer(table, ops)).then(ok, err); };
      return b;
    },
  };
}
async function quiet(fn) {
  const real = { info: console.info, warn: console.warn, error: console.error, log: console.log };
  console.info = () => {}; console.warn = () => {}; console.error = () => {}; console.log = () => {};
  try { return await fn(); } finally { Object.assign(console, real); }
}
const hasSelect = (ops) => ops.some((o) => o.op === "select");

// ── F1 settingsStore.getSettingsLocal ───────────────────────────────────────
test("F1 getSettingsLocal: a corrupt non-object cache is not handed to App as settings", () => {
  for (const raw of ['"abc"', "[1,2]", "42", "true"]) {
    localStorage.setItem("erp_settings", raw);
    assert.equal(settings.getSettingsLocal(), null, `cache ${raw} must read as null`);
  }
  localStorage.setItem("erp_settings", JSON.stringify({ po: { companies: [] } }));
  assert.deepEqual(settings.getSettingsLocal(), { po: { companies: [] } });
  localStorage.removeItem("erp_settings");
});

// ── F2 / F3 rolesStore zero-row ─────────────────────────────────────────────
test("F2 updateRole: an update that matched zero rows (RLS) is a failure, not success", async () => {
  CLIENT = fakeClient((_t, ops) => (hasSelect(ops) ? { data: [], error: null } : { data: null, error: null }));
  const r = await quiet(() => roles.updateRole("store", { label: "Store" }));
  assert.equal(r.success, false);
  assert.equal(r.noRows, true);
  CLIENT = fakeClient(() => ({ data: [{ key: "store" }], error: null }));
  assert.equal((await quiet(() => roles.updateRole("store", { label: "Store" }))).success, true);
});

test("F3 deleteRole: a delete refused by RLS (system role) is a failure, not success", async () => {
  CLIENT = fakeClient((_t, ops) => (hasSelect(ops) ? { data: [], error: null } : { data: null, error: null }));
  const r = await quiet(() => roles.deleteRole("super_admin"));
  assert.equal(r.success, false);
  assert.equal(r.noRows, true);
  CLIENT = fakeClient(() => ({ data: [{ key: "old_role" }], error: null }));
  assert.equal((await quiet(() => roles.deleteRole("old_role"))).success, true);
});

// ── F4 adminApi: password never printed in the failure log ──────────────────
test("F4 admin Edge Function failure log masks the password", async () => {
  const printed = [];
  CLIENT = { functions: { invoke: async () => ({ data: null, error: { message: "boom", context: { status: 400, text: async () => '{"error":"bad"}' } } }) } };
  const real = { info: console.info, error: console.error };
  console.info = () => {};
  console.error = (...a) => printed.push(JSON.stringify(a));
  try {
    const r = await adminApi.adminResetPassword({ userId: "u1", newPassword: "S3cret-Pass!" });
    assert.equal(r.success, false);
    assert.equal(r.error, "bad");
  } finally { Object.assign(console, real); }
  assert.ok(printed.length > 0, "the failure is still logged");
  assert.ok(!printed.join(" ").includes("S3cret-Pass!"), "password must not reach the console");
  assert.ok(printed.join(" ").includes("u1"), "non-secret fields stay in the log");
});

// ── F5 archive: corrupt local item groups ───────────────────────────────────
test("F5 withoutArchivedItems / archivedItemsFromGrouped survive a non-list category", () => {
  const grouped = { Bearings: [{ code: "B1" }, { code: "B2", archived: true }], Broken: {}, Junk: "x" };
  assert.deepEqual(archive.withoutArchivedItems(grouped), { Bearings: [{ code: "B1" }], Broken: [], Junk: [] });
  assert.deepEqual(archive.archivedItemsFromGrouped({ ...grouped, Obj: { a: 1 } }), [{ category: "Bearings", item: { code: "B2", archived: true } }]);
});

// ── F6 preferredVendorName ──────────────────────────────────────────────────
test("F6 preferredVendorName: non-list vendorLinks and null vendors do not crash", () => {
  assert.equal(preferredVendorName({ vendorLinks: {}, vendor: "Acme" }, []), "Acme");
  assert.equal(preferredVendorName({ vendorLinks: "x" }, []), "");
  const list = [null, { id: 7, name: "Bharat Steel" }];
  assert.equal(preferredVendorName({ vendorLinks: [{ role: "Preferred", vendorId: 7 }] }, list), "Bharat Steel");
  assert.equal(preferredVendorName({ vendorId: 7 }, list), "Bharat Steel");
});

// ── F7 followupsStore.updateFollowUp ────────────────────────────────────────
test("F7 updateFollowUp: an unreadable date / NaN frequency is refused, never written as NULL", async () => {
  CLIENT = fakeClient(() => ({ data: [{ id: 1 }], error: null }));
  const r = await quiet(() => followups.updateFollowUp(1, { nextFollowUp: "not a date", frequency: "abc" }));
  assert.equal(r.success, false);
  assert.equal(CLIENT.__calls.length, 0, "no write reaches the database");
});

test("F7 updateFollowUp: a 'custom' follow-up (picked date) still saves, frequency NULL as before", async () => {
  CLIENT = fakeClient(() => ({ data: [{ id: 1 }], error: null }));
  const r = await quiet(() => followups.updateFollowUp(1, { lastFollowUp: "07 Dec 2026", nextFollowUp: "20 Dec 2026", frequency: "custom" }));
  assert.equal(r.success, true);
  const upd = CLIENT.__calls[0].ops.find((o) => o.op === "update").args[0];
  assert.deepEqual(upd, { last_follow_up: "2026-12-07", next_follow_up: "2026-12-20", frequency: null });
});

test("F7 updateFollowUp: the app's own '05 Sept 2026' date is saved as 2026-09-05", async () => {
  CLIENT = fakeClient(() => ({ data: [{ id: 1 }], error: null }));
  const r = await quiet(() => followups.updateFollowUp(1, { lastFollowUp: "07 Dec 2026", nextFollowUp: "05 Sept 2026", frequency: 3 }));
  assert.equal(r.success, true);
  const upd = CLIENT.__calls[0].ops.find((o) => o.op === "update").args[0];
  assert.deepEqual(upd, { last_follow_up: "2026-12-07", next_follow_up: "2026-09-05", frequency: 3 });
});

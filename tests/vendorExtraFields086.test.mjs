// Migration 086 + vendorsStore: the Vendor form fields Location, Payment Terms,
// Status, Vendor Priority, Lead Days and On-time Delivery % must survive a save,
// an edit and a Vendor import (owner 2026-12-11 10:19: "वेंडर की डिटेल हाँ सेव होनी चाहिए").
// Before the fix vendorsStore wrote only the old columns and read the DB row back,
// so these fields vanished on every save. A fake table keeps only real columns.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mem = {};
globalThis.localStorage = { getItem: (k) => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: (k) => { delete mem[k]; } };
let ENABLED = true;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: { isSupabaseEnabled: () => ENABLED, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "k", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test" },
});

// Columns of public.vendors after migrations 002 + 086 (parsed from the SQL, so
// the test also fails if 086 stops adding a column).
const sql002 = readFileSync(new URL("../supabase/migrations/002_master.sql", import.meta.url), "utf8");
const sql086 = readFileSync(new URL("../supabase/migrations/086_vendor_extra_fields.sql", import.meta.url), "utf8");
const base = sql002.match(/CREATE TABLE public\.vendors \(([\s\S]*?)\n\);/)[1]
  .split("\n").map((l) => l.trim().split(/\s+/)[0]).filter((c) => /^[a-z_]+$/.test(c));
const added = [...sql086.matchAll(/ADD COLUMN IF NOT EXISTS\s+([a-z_]+)/g)].map((m) => m[1]);
const COLUMNS = new Set([...base, ...added]);

const table = new Map();
let seq = 0;
const keepColumns = (row) => {
  for (const k of Object.keys(row)) if (!COLUMNS.has(k)) throw new Error(`column "${k}" of relation "vendors" does not exist`);
  return row;
};
const CLIENT = {
  from: (t) => {
    assert.equal(t, "vendors");
    return {
      // 2026-12-17 (hunt #11): the vendor import reads a FRESH list first (listVendors → fetchAllRows).
      select: () => { const q = { order: () => q, range: async (a, b) => ({ data: [...table.values()].slice(a, b + 1), error: null }) }; return q; },
      insert: (rowOrRows) => {
        const rows = (Array.isArray(rowOrRows) ? rowOrRows : [rowOrRows]).map((r) => {
          const full = { id: `uuid-${++seq}`, ...keepColumns({ ...r }) };
          table.set(full.id, full); return full;
        });
        const res = { data: Array.isArray(rowOrRows) ? rows : rows[0], error: null };
        return { select: () => ({ single: async () => res, then: (ok) => ok(res) }) };
      },
      update: (patch) => ({
        eq: (_c, id) => ({
          select: () => ({
            single: async () => {
              const next = { ...table.get(id), ...keepColumns({ ...patch }) };
              table.set(id, next); return { data: next, error: null };
            },
          }),
        }),
      }),
    };
  },
};
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: { getSupabase: () => CLIENT, probeSupabase: async () => ({ ok: true }) },
});

const { createVendor, updateVendor, archiveVendor, listVendors } = await import("../src/stores/vendorsStore.js");
const { createVendorsHandlers } = await import("../src/modules/vendors/handlers.js");

const FORM = {
  name: "Bharat Lubricants", contactPerson: "Ramesh", phone: "9876543210", email: "", gst: "", address: "",
  category: "Oils", notes: "",
  location: "Vapi, Gujarat", paymentTerms: "45 days", status: "preferred", priority: "Preferred", leadDays: 5, performance: 92,
};
const pick = (v) => ({ location: v.location, paymentTerms: v.paymentTerms, status: v.status, priority: v.priority, leadDays: v.leadDays, performance: v.performance });

test("migration 086 adds the six columns, additive only, no policy change", () => {
  assert.deepEqual(added.sort(), ["lead_days", "location", "payment_terms", "performance", "priority", "status"]);
  const code = sql086.replace(/--.*$/gm, "");
  assert.doesNotMatch(code, /\b(DROP|POLICY|DELETE|TRUNCATE|UPDATE\s+public)\b/i);
  assert.doesNotMatch(code, /NOT NULL/i, "new columns stay nullable so old rows read as before");
});

test("Add Vendor: every form field comes back from the database row", async () => {
  const r = await createVendor(FORM);
  assert.equal(r.success, true, r.error);
  assert.deepEqual(pick(r.vendor), pick(FORM));
  const row = table.get(r.vendor.id);
  assert.equal(row.payment_terms, "45 days");
  assert.equal(row.lead_days, 5);
});

test("Edit Vendor: changed fields are saved and returned", async () => {
  const { vendor } = await createVendor({ ...FORM, name: "Edit Me" });
  const edited = { ...vendor, location: "Rajkot", paymentTerms: "Immediate", status: "review", priority: "Backup", leadDays: 0, performance: 70 };
  const r = await updateVendor(edited);
  assert.equal(r.success, true, r.error);
  assert.deepEqual(pick(r.vendor), pick(edited));
});

test("Archive keeps the vendor's details", async () => {
  const { vendor } = await createVendor({ ...FORM, name: "Archive Me" });
  const r = await archiveVendor(vendor);
  assert.equal(r.vendor.archived, true);
  assert.deepEqual(pick(r.vendor), pick(FORM));
});

test("blank Lead Days / On-time % are stored as null, never NaN", async () => {
  const r = await createVendor({ ...FORM, name: "Blank Nums", leadDays: "", performance: "abc" });
  const row = table.get(r.vendor.id);
  assert.equal(row.lead_days, null);
  assert.equal(row.performance, null);
  assert.equal(r.vendor.leadDays, null);
});

test("Vendor import keeps Location and Payment Terms (new vendor and fill-blank update)", async () => {
  let list = [];
  const shell = {
    canDo: () => true, inFlightRef: null, items: {}, pos: [], logAudit: () => {}, notSaved: () => {}, saveFailed: () => {},
    get vendorList() { return list; }, setVendorList: (fn) => { list = typeof fn === "function" ? fn(list) : fn; },
  };
  const { handleBulkAddVendors } = createVendorsHandlers(shell);
  const res = await handleBulkAddVendors([{ name: "Imported Co", phone: "1", location: "Vapi", paymentTerms: "60 days", _status: "ready" }]);
  assert.equal(res.imported, 1, JSON.stringify(res.failures));
  const saved = list.find((v) => v.name === "Imported Co");
  assert.equal(saved.location, "Vapi");
  assert.equal(saved.paymentTerms, "60 days");

  const { vendor: bare } = await createVendor({ name: "Bare Co", phone: "2" });
  list = [...list, bare];
  const shell2 = createVendorsHandlers({ ...shell, vendorList: list });
  const res2 = await shell2.handleBulkAddVendors([{ name: "Bare Co", location: "Surat", paymentTerms: "15 days", _status: "update", _existingId: bare.id }]);
  assert.equal(res2.updated, 1, JSON.stringify(res2.failures));
  const after = list.find((v) => v.id === bare.id);
  assert.equal(after.location, "Surat");
  assert.equal(after.paymentTerms, "15 days");
});

test("local mode still works (no Supabase): fields kept as typed", async () => {
  ENABLED = false;
  const r = await createVendor({ ...FORM, name: "Local Co" });
  assert.equal(r.success, true);
  assert.deepEqual(pick(r.vendor), pick(FORM));
  ENABLED = true;
});

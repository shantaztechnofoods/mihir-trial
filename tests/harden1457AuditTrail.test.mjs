// Hardening 2026-12-14 (owner 14:57 "make the code strong where it is weak") — Audit Trail.
// "Load older" set loadingOlder=true, awaited fetchAuditFromSupabase and only then set it back.
// A THROWN read (network drop inside supabase-js) skipped the reset: the button stayed on
// loading forever with no message (and the newest-page pull was an unhandled rejection).
// fetchAuditPageSafe() turns a throw into null — the page's existing "Could not load older
// entries. Try again." path. Fails on main (no fetchAuditPageSafe; the page awaits the raw read).
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

let client = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, { namedExports: {
  isSupabaseEnabled: () => true, IS_PROD: false, SUPABASE_URL: "", SUPABASE_ANON_KEY: "", USE_SUPABASE: true,
  ALLOW_DEMO: false, APP_NAME: "t", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "",
} });
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => client, probeSupabase: async () => ({ ok: true }) } });
const F = await import("../src/modules/audit-trail/auditFetch.js");

// A query builder whose final .range() resolves to `reply` or throws `boom`.
const fakeClient = ({ reply, boom }) => {
  const q = { select: () => q, order: () => q, range: async () => { if (boom) throw boom; return reply; } };
  return { from: () => q };
};
const quiet = async (fn) => { const w = console.warn; console.warn = () => {}; try { return await fn(); } finally { console.warn = w; } };

test("fetchAuditPageSafe: a thrown read is null (like an error reply), never a rejection", async () => {
  assert.equal(typeof F.fetchAuditPageSafe, "function");
  client = fakeClient({ boom: new TypeError("Failed to fetch") });
  await assert.rejects(quiet(() => F.fetchAuditFromSupabase({ offset: 1000 })), /Failed to fetch/, "the raw read does throw");
  assert.equal(await quiet(() => F.fetchAuditPageSafe({ offset: 1000 })), null);
  client = fakeClient({ reply: { data: null, error: { message: "denied" } } });
  assert.equal(await quiet(() => F.fetchAuditPageSafe({ offset: 0 })), null, "error reply: null as before");
});

test("fetchAuditPageSafe: a good page comes back exactly as fetchAuditFromSupabase returns it", async () => {
  client = fakeClient({ reply: { data: [{ id: 9, ts: "2026-12-14T09:00:00Z", type: "po_created", module: "Purchase", action: "PO 1", user_name: "amit" }], error: null } });
  const raw = await F.fetchAuditFromSupabase({ offset: 0 });
  const safe = await F.fetchAuditPageSafe({ offset: 0 });
  assert.deepEqual(safe, raw);
  assert.equal(safe[0].user, "amit");
});

test("AuditHistoryPage reads both pages through fetchAuditPageSafe", () => {
  const page = read("src/modules/audit-trail/AuditHistoryPage.jsx");
  assert.match(page, /const newest = await fetchAuditPageSafe\(\{ limit: AUDIT_PAGE_SIZE, offset: 0 \}\);/);
  assert.match(page, /const chunk = await fetchAuditPageSafe\(\{ limit: AUDIT_PAGE_SIZE, offset: have\.length \}\);\s*setLoadingOlder\(false\);/);
  assert.doesNotMatch(page, /await fetchAuditFromSupabase\(/, "no raw (throwing) read left on the page");
});

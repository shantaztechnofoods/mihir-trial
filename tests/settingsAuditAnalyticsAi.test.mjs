// 2026-12-06 — fix/settings-audit-analytics-ai: Settings backup reads fresh DB data,
// Audit Trail dedupe + paging + IST dates, Analytics PO maths, AI error messages.
process.env.TZ = "Asia/Kolkata";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

import { mergeAuditRows, isSameAction, combinePages, auditRowDate } from "../src/modules/audit-trail/auditMerge.js";
import { countedPOs, monthlyPOValue, poAmount, poYearMonth } from "../src/modules/analytics/poAnalytics.js";
import { aiErrorMessage, AI_NOT_SET_UP, AI_NETWORK_PROBLEM } from "../src/modules/ai-assistant/aiErrors.js";
import { collectSupabaseBackup, readActiveItems, readTable, itemRowsToCsvRows, failureText, canBackupData, BACKUP_TABLES, BACKUP_EXCLUDED_TABLES } from "../src/modules/settings/backupData.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── Audit Trail ────────────────────────────────────────────────────────────
test("audit merge: local copy of a DB row is not shown twice (different ts and user)", () => {
  const remote = [{ id: 1, ts: "2026-12-06T10:00:30.000Z", type: "po_created", ref: "PO-1", action: "Created PO-1", user: "Ravi Kumar" }];
  const local  = [{ ts: "2026-12-06T10:00:01.000Z", type: "po_created", ref: "PO-1", action: "Created PO-1", user: "ravi" }];
  const out = mergeAuditRows(remote, local);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 1);
});

test("audit merge: a local row not in the DB (syncing or failed) stays visible, newer or older", () => {
  const remote = [{ id: 1, ts: "2026-12-06T10:00:00.000Z", type: "po_created", ref: "PO-1", action: "Created PO-1" }];
  const local  = [
    { ts: "2026-12-06T10:05:00.000Z", type: "po_approved", ref: "PO-1", action: "Approved PO-1" },
    { ts: "2026-12-06T09:00:00.000Z", type: "login", ref: "", action: "Login" },  // older, but not in the DB → kept (2026-12-07)
  ];
  const out = mergeAuditRows(remote, local);
  assert.deepEqual(out.map((r) => r.type), ["po_approved", "po_created", "login"]);
});

test("audit merge: same type+ref+action more than 2 minutes apart are different actions", () => {
  const a = { ts: "2026-12-06T10:00:00Z", type: "login", ref: "", action: "Login" };
  assert.equal(isSameAction(a, { ...a, ts: "2026-12-06T10:01:59Z" }), true);
  assert.equal(isSameAction(a, { ...a, ts: "2026-12-06T10:02:01Z" }), false);
  assert.equal(isSameAction(a, { ...a, ref: "X" }), false);
});

test("audit paging: newest page + older pages join by id, newest first", () => {
  const out = combinePages([{ id: 3, ts: "2026-12-06T03:00:00Z" }, { id: 2, ts: "2026-12-06T02:00:00Z" }],
                           [{ id: 2, ts: "2026-12-06T02:00:00Z" }, { id: 1, ts: "2026-12-06T01:00:00Z" }]);
  assert.deepEqual(out.map((r) => r.id), [3, 2, 1]);
});

test("audit date filter uses the IST date, not the UTC date", () => {
  // 2026-12-05T20:30Z is 6 Dec 02:00 IST.
  assert.equal(auditRowDate("2026-12-05T20:30:00.000Z"), "2026-12-06");
  assert.equal(auditRowDate(""), "");
  const page = read("src/modules/audit-trail/AuditHistoryPage.jsx");
  assert.doesNotMatch(page, /l\.ts\.slice\(0, 10\)/);
});

test("audit fetch: server-side range paging and a visible 'Load older'", () => {
  const f = read("src/modules/audit-trail/auditFetch.js");
  assert.match(f, /\.range\(from, from \+ limit - 1\)/);
  assert.doesNotMatch(f, /\.limit\(limit\)/);
  const page = read("src/modules/audit-trail/AuditHistoryPage.jsx");
  assert.match(page, /Showing newest/);
  assert.match(page, /Load older/);
});

// ── Analytics ──────────────────────────────────────────────────────────────
const POS = [
  { id: "a", status: "approved", amount: 1499, date: "5 Nov 2025" },
  { id: "b", status: "received", amount: 1499, date: "2026-11-10" },
  { id: "c", status: "rejected", amount: 99999, date: "2026-11-11" },
  { id: "d", status: "cancelled", amount: 50000, date: "2026-01-02" },
  { id: "e", status: "ordered", subtotal: 1499, date: "12 Nov 2026" },
  { id: "f", status: "pending", amount: 2000, date: "3 Jan 2026" },
];

test("analytics: rejected and cancelled POs are left out of spend and counts", () => {
  assert.deepEqual(countedPOs(POS).map((p) => p.id), ["a", "b", "e", "f"]);
  assert.equal(countedPOs(POS).reduce((s, p) => s + poAmount(p), 0), 1499 * 3 + 2000);
  assert.equal(poAmount({ amount: "1200.50" }), 1200.5);   // text amounts coerce
  const page = read("src/modules/analytics/AnalyticsPage.jsx");
  assert.match(page, /const totalSpend = activePOs\.reduce/);
  assert.doesNotMatch(page, /\bpos\.(reduce|forEach|length)/);
});

test("analytics: PO value by month groups by year-month, oldest first, rounds once", () => {
  const m = monthlyPOValue(POS);
  assert.deepEqual(m.map((r) => r.key), ["2025-11", "2026-01", "2026-11"]);
  assert.deepEqual(m.map((r) => r.month), ["Nov 2025", "Jan 2026", "Nov 2026"]);
  const nov26 = m[2];
  assert.equal(nov26.orders, 2);
  assert.equal(nov26.amount, 2998);
  assert.equal(nov26.value, 3);   // 2998 → 3K (rounding each PO first gave 1 + 1 = 2)
  assert.equal(poYearMonth("not a date"), null);
});

// ── AI Assistant ───────────────────────────────────────────────────────────
test("AI: missing function and network failure give plain messages", () => {
  assert.equal(aiErrorMessage({ name: "FunctionsHttpError", message: "x" }, 404), AI_NOT_SET_UP);
  assert.equal(aiErrorMessage({ name: "FunctionsFetchError", message: "Failed to send a request to the Edge Function" }), AI_NETWORK_PROBLEM);
  assert.equal(aiErrorMessage(new TypeError("Failed to fetch")), AI_NETWORK_PROBLEM);
  assert.equal(aiErrorMessage(new Error("Gemini quota exceeded")), "AI Assistant error: Gemini quota exceeded");
  assert.equal(AI_NOT_SET_UP, "AI Assistant is not set up on this site yet.");
  assert.equal(AI_NETWORK_PROBLEM, "Network problem — try again.");
});

test("AI page: null client handled; fake confidence card and dead buttons hidden", () => {
  const src = read("src/modules/ai-assistant/AIPage.jsx");
  assert.match(src, /if \(!client\) \{\s*setMessages/);
  assert.doesNotMatch(src, /<SectionHeader>.*AI Confidence Scores/);
  assert.doesNotMatch(src, /const aiStats/);
  for (const label of ["Reset", "Generate Report", "WA alert to vendors", "Email daily report", "Generate analytics PDF"]) {
    assert.doesNotMatch(src, new RegExp(`<Btn[^>]*>(?:(?!</Btn>).)*${label}`, "s"), label);
  }
});

// ── Settings: Drive backup note ────────────────────────────────────────────
test("Drive backup: not-deployed shows a calm note and disables Connect", () => {
  const src = read("src/modules/settings/DriveBackupPanel.jsx");
  assert.match(src, /Google Drive backup is not set up on this site yet\. Ask the developer\./);
  assert.match(src, /disabled=\{!!busy \|\| notDeployed/);
  assert.doesNotMatch(src, /not installed on the server yet/);
});

// ── Settings: Backup Now / Export Excel read fresh DB data ─────────────────
// Fake Supabase client: records calls, refuses any write.
function fakeClient(tables, { failTable = null, rpc = { org: "x" } } = {}) {
  const calls = [];
  const client = {
    calls,
    rpc: async (name) => { calls.push(["rpc", name]); return { data: rpc, error: null }; },
    from(table) {
      const q = { table, range: null };
      const b = {
        select: () => b,
        order: () => b,
        range: (a, z) => { q.range = [a, z]; calls.push(["range", table, a, z]); return Promise.resolve(
          table === failTable ? { data: null, error: { message: "permission denied", code: "42501" } }
                              : { data: (tables[table] || []).slice(a, z + 1), error: null }); },
        insert: () => { throw new Error("write attempted"); },
        update: () => { throw new Error("write attempted"); },
        delete: () => { throw new Error("write attempted"); },
        upsert: () => { throw new Error("write attempted"); },
      };
      return b;
    },
  };
  return client;
}

test("backup: reads every table paged and builds the file only when all succeed", async () => {
  const items = Array.from({ length: 2500 }, (_, i) => ({ id: `i${i}`, code: `C${i}`, stock: 1, min_stock: 0, is_active: true }));
  const c = fakeClient({ items, vendors: [{ id: "v1" }] });
  const progress = [];
  const res = await collectSupabaseBackup(c, { onProgress: (p) => progress.push(p), fetchOpts: { pageSize: 1000 } });
  assert.equal(res.ok, true);
  assert.equal(res.backup.source, "supabase");
  assert.equal(res.backup.data.erp_items.length, 2500);
  assert.equal(res.backup.counts.erp_vendors, 1);
  assert.deepEqual(res.backup.data.erp_settings, { org: "x" });
  assert.equal(c.calls.filter((x) => x[0] === "range" && x[1] === "items").length, 3);   // 3 pages
  assert.equal(progress.length, BACKUP_TABLES.length + 2);
});

test("backup: one failed table → no file, the failure is named", async () => {
  const c = fakeClient({}, { failTable: "machine_log" });
  const res = await collectSupabaseBackup(c, { fetchOpts: { retries: 0 } });
  assert.equal(res.ok, false);
  assert.equal(res.backup, undefined);
  assert.deepEqual(res.failed.map((f) => f.label), ["Machines"]);
  assert.match(failureText(res.failed), /Could not read: Machines\. Nothing was downloaded/);
});

test("excel export: fresh active items mapped to the CSV columns", async () => {
  const c = fakeClient({ items: [
    { id: "1", category: "Electrical", code: "E1", name: "Wire", stock: 2, min_stock: 5, unit: "m", last_purchase_rate: 10, location: "R1", is_active: true },
    { id: "2", category: "Electrical", code: "E2", name: "Old", stock: 9, min_stock: 1, is_active: false },
  ] });
  const r = await readActiveItems(c);
  assert.equal(r.rows.length, 1);
  assert.deepEqual(itemRowsToCsvRows(r.rows)[0].slice(0, 5), ["Electrical", "E1", "Wire", 2, 5]);
  const failed = await readActiveItems(fakeClient({}, { failTable: "items" }), { retries: 0 });
  assert.ok(failed.error);
});

test("Settings page: Supabase mode uses the fresh read, never a green message over a failure", () => {
  const src = read("src/modules/settings/SettingsPage.jsx");
  assert.match(src, /collectSupabaseBackup\(getSupabase\(\)/);
  const fail = src.indexOf("if (!res.ok) {");
  assert.ok(fail > 0);
  const block = src.slice(fail, src.indexOf("downloadBlob(", fail));
  assert.match(block, /setBackupError\(failureText\(res\.failed\)\)/);
  assert.match(block, /return;\s*\}\s*$/);   // no download, no green message after a failure
  assert.match(src, /readActiveItems\(client\)/);
});

// ── PR #406 review ─────────────────────────────────────────────────────────
test("backup covers every app table in supabase/migrations except secrets", () => {
  const dir = new URL("../supabase/migrations/", import.meta.url);
  const tables = new Set();
  for (const f of readdirSync(dir).filter((n) => n.endsWith(".sql") && !/rollback/i.test(n))) {
    const sql = readFileSync(new URL(f, dir), "utf8");
    for (const m of sql.matchAll(/create table (?:if not exists )?(?:public\.)?([a-z_]+)\s*\(/gi)) tables.add(m[1].toLowerCase());
  }
  assert.ok(tables.size >= 25, `found ${tables.size} tables`);
  const covered = new Set([...BACKUP_TABLES.map((t) => t.table), ...BACKUP_EXCLUDED_TABLES]);
  const missing = [...tables].filter((t) => !covered.has(t));
  assert.deepEqual(missing, [], "tables missing from the backup");
  assert.ok(!BACKUP_TABLES.some((t) => t.table === "backup_secrets"), "secrets must never be in the file");
  for (const t of ["handover_events", "pending_handover_items", "checklist_responses", "machine_attachments", "stock_movements"]) {
    assert.ok(BACKUP_TABLES.some((x) => x.table === t), t);
  }
});

test("backup: hitting the row safety cap is a named error, not a quiet success", async () => {
  const rows = Array.from({ length: 30 }, (_, i) => ({ id: i }));
  const c = fakeClient({ machine_log: rows });
  const r = await readTable(c, { table: "machine_log", label: "Machines" }, { pageSize: 10, maxPages: 3 });
  assert.match(r.error, /more than 30 rows in Machines/);
  const ok = await readTable(c, { table: "machine_log", label: "Machines" }, { pageSize: 10, maxPages: 4 });
  assert.equal(ok.rows.length, 30);
  const res = await collectSupabaseBackup(fakeClient({ handover_events: rows }), { fetchOpts: { pageSize: 10, maxPages: 3 } });
  assert.equal(res.ok, false);
  assert.deepEqual(res.failed.map((f) => f.label), ["Machine hand-overs"]);
  assert.match(failureText(res.failed), /Backup stopped: Machine hand-overs/);
});

test("backup: Super Admin / Admin only (canDo checked) and every attempt audited", () => {
  const yes = () => true, no = () => false;
  assert.equal(canBackupData({ role: "super_admin" }, yes), true);
  assert.equal(canBackupData({ role: "Admin" }, yes), true);
  assert.equal(canBackupData({ role: "Admin" }, no), false);
  assert.equal(canBackupData({ role: "Purchase Manager" }, yes), false);
  assert.equal(canBackupData(null, yes), false);
  const src = read("src/modules/settings/SettingsPage.jsx");
  assert.match(src, /const canBackup = canBackupData\(currentUser, canDo\)/);
  assert.match(src, /if \(!canBackup\) \{/);
  assert.match(src, /\{canBackup && \(/);
  assert.match(src, /type: "data_backup_downloaded"/);
  assert.match(src, /type: "data_backup_failed"/);
});

// 2026-12-11 — fix/backup-residuals (audit 11-7, 11-8, 11-9; BACKLOG WP9).
// Each test fails on main before the fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { groupTables, SKIP_TABLES } from "../scripts/drive-backup/lib.mjs";
import { extraLocalBackupKeys, LOCAL_BACKUP_EXTRA_KEYS, BACKUP_EXCLUDED_TABLES } from "../src/modules/settings/backupData.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const BASE = ["erp_items", "erp_pos", "erp_vendors", "erp_bomdefs", "erp_outward", "erp_inward", "erp_pending", "erp_followups", "erp_machines", "erp_audit", "erp_settings"];
const fakeStorage = (keys) => ({ length: keys.length, key: (i) => keys[i] });

test("11-9 Drive backup never copies the Sheet pairing-key hashes (sheet_sync_clients)", () => {
  assert.ok(SKIP_TABLES.has("sheet_sync_clients"));
  const all = groupTables(["machine_log", "items", "sheet_sync_clients", "pending_item_fits"]).flatMap((m) => m.tables);
  assert.ok(!all.includes("sheet_sync_clients"), "not even in 09 Other");
  assert.ok(all.includes("pending_item_fits"), "other unknown tables still land in 09 Other");
  // Same promise as the app's Backup Now list.
  assert.ok(BACKUP_EXCLUDED_TABLES.includes("sheet_sync_clients"));
});

test("11-7 offline Backup Now also saves Machine Tracker history, signatures and archived items", () => {
  const extra = extraLocalBackupKeys(fakeStorage(["erp_items", "erp_signature_u7", "erp_signature_u2", "erp_session", "erp_supabase_session", "erp_users", "erp_tap_vibration"]), BASE);
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_checklist_templates", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments", "erp_items_archived"]) {
    assert.ok(extra.includes(k), `${k} is saved`);
  }
  assert.ok(extra.includes("erp_signature_u2") && extra.includes("erp_signature_u7"), "per-employee signature keys found by prefix");
  for (const k of ["erp_session", "erp_supabase_session", "erp_users", "erp_tap_vibration"]) assert.ok(!extra.includes(k), `${k} never saved`);
  for (const k of BASE) assert.ok(!extra.includes(k), `${k} not duplicated`);
  assert.equal(new Set(extra).size, extra.length, "no duplicates");
});

test("11-7 extra keys are the stores' real local keys; a blocked storage still returns the fixed list", () => {
  const stores = ["handoverStore", "pendingItemsStore", "checklistsStore", "ratingsStore", "attachmentsStore"].map((f) => read(`src/stores/${f}.js`)).join("\n");
  for (const k of ["erp_handovers", "erp_pending_handover_items", "erp_checklist_templates", "erp_checklist_responses", "erp_dept_ratings", "erp_attachments"]) {
    assert.ok(stores.includes(`"${k}"`), `${k} is a real store key`);
    assert.ok(LOCAL_BACKUP_EXTRA_KEYS.includes(k));
  }
  const blocked = { get length() { throw new Error("SecurityError"); } };
  assert.deepEqual(extraLocalBackupKeys(blocked, BASE), LOCAL_BACKUP_EXTRA_KEYS);
});

test("11-7 Settings offline backup uses the extra keys (original 11 kept)", () => {
  const src = read("src/modules/settings/SettingsPage.jsx");
  assert.match(src, /const keys = \["erp_items","erp_pos","erp_vendors","erp_bomdefs","erp_outward","erp_inward","erp_pending","erp_followups","erp_machines","erp_audit","erp_settings"\];\n\s+keys\.push\(\.\.\.extraLocalBackupKeys\(localStorage, keys\)\);/);
  assert.match(src, /import \{ extraLocalBackupKeys \} from "\.\/backupData\.js";/);
});

test("11-8 restore guide says which backup holds logins and photos/files", () => {
  const doc = read("docs/BACKUP-RESTORE.md");
  assert.match(doc, /\*\*What each backup covers \(logins, photos and files\)\*\*/);
  assert.match(doc, /No backup holds logins or passwords/);
  assert.match(doc, /admin-create-user/);
  assert.match(doc, /Photos and files come back only from backup 2 \(`-media\.zip`\) or backup 3/);
});

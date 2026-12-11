# Machine Tracker data contract (Sheet v5)

Scope: Machine Tracker (incl. Production Rack View), Pending Jobs and Trial
Certificate, plus the master data they depend on.
Source: the MIHIR TRIAL database (ref `kneklzurkwayfpawtdvf`), read-only SQL
on 2026-12-11, checked against `supabase/migrations` on `main` (`0a68073`).
Nothing was written to any real database.

Row counts on Trial (2026-12-11): machine_log 2, handover_events 7,
pending_handover_items 0, pending_item_receipts 0, pending_item_fits 0,
checklist_responses 10, checklist_templates 55, department_ratings 7,
machine_attachments 1, outward_log 30, bom_definitions 7, items 1,
stock_movements 318, users 7, roles 9, employee_signatures 1, audit_log 2913
(949 Machine, 111 Outward, 78 BOM, 4 Pending).

Columns marked `history` hold more records inside JSON. The "Dataset" column
gives the name `mt_sheet_export_recovery(p_table => …)` uses (migration 097).

## 1. Machine Tracker core

| Table (dataset) | Key | Foreign keys | What it means to the owner |
|---|---|---|---|
| `machine_log` (`machine_log`) | `id` bigint | `created_by`→users, `hold_by`→auth.users, `pending_handover_id`→handover_events | One row per machine: BOM (`bom_key`, `bom_label`), `serial_no`, `stage` (BOM Issued → Assembly → Mechanical → Electrical → Trial → Ready), `status`, `current_department`, `department_entered_at`, `rack_slot`, hold (`hold_active`, `hold_reason`, `hold_at`, `hold_by`), `dept_durations` (the targets copied when the machine started, so later BOM edits do not rewrite history), `trial_certificate` (R/Y/B readings, settings, signatures, acceptance), `history` (every stage event, the machine's timeline), `issue_id` (link to the BOM issue in `outward_log`). |
| `handover_events` (`handover_events`) | `id` | `machine_id`→machine_log (cascade), `sent_by` / `accepted_by` / `main_employee_id` / `released_by`→auth.users, `*_signature_id`→employee_signatures | Every Finish & Transfer: from/to department, sender, sent time, target vs actual minutes, overrun minutes + narration, team (`worked_by`, `worked_by_snapshot`), main employee, Accept (who, when, team, signature), pull-back (`status='cancelled'`, reason), rack release (`release_required`, `released_at`). Status pending → accepted / cancelled. Overdue ("HOLD" on screen) is computed from `sent_at + accept_timeout_minutes`, not stored. |
| `pending_handover_items` (`pending_handover_items`) | `id` | `machine_id`→machine_log, `raised_in_handover_id`→handover_events, user columns→auth.users | Pending Jobs: `kind` fault or owed part, `assigned_department`, description, item code / name / qty, `received_qty`, critical part serial (`part_serial_no`, `critical_checks`), resolution. Tracking only, never a gate. |
| `pending_item_receipts` (`pending_item_receipts`) | `id` | `pending_item_id`→pending_handover_items, `received_by`→auth.users | Each (partial) receipt of an owed part, with verification and the stock level after. Append-only (guard trigger). |
| `pending_item_fits` (`pending_item_fits`) | `id`, unique `receipt_id` | `pending_item_id`, `receipt_id`, `fitted_by` | A received part fitted onto the machine; links to the stock issue (`outward_id`, `issue_id`). |
| `pending_receipt_requests` (`pending_receipt_requests`) | `client_ref` text | `pending_item_id` | Duplicate-click protection for `receive_pending_part_once`. Technical. |
| `pending_log` (`pending_log`) | `id` | — (`issue_id` → outward_log by value) | Shortages recorded at BOM issue (legacy pending stock). 0 rows on Trial. |
| `checklist_responses` (`checklist_responses`) | `id` | `machine_id`, `handover_id`, `template_id`→checklist_templates, `submitted_by` | Each submitted checklist (start / before transfer / accept) with the answers given and the template version. |
| `checklist_templates` (`checklist_templates`) | `id` | `bom_key`→bom_definitions, `created_by` | Checklist questions per department / BOM / stage, versioned. |
| `department_ratings` (`department_ratings`) | `id` | `machine_id`, `handover_id`, `overridden_by` | Rating of each department's work per hand-over, with the calculation and any override. |
| `machine_attachments` (`machine_attachments`) | `id` | `machine_id`, `uploaded_by` | Photos and documents per machine: `storage_path` in the private bucket `machine-attachments`, file name, size, type, caption, customer-visible flag. Hard delete is allowed here (audit type `attachment_deleted`). |
| `storage.objects` bucket `machine-attachments` (`attachment_objects`) | `id` uuid | — | Which attachment files physically exist in storage. |
| `backup_files` where `src like 'machine-attachments/%'` (`attachment_files`) | `src` | — | Where each attachment file was copied on Google Drive (`drive_id`), written by the `drive-backup` Edge Function. This is the way back to the file bytes. |

## 2. BOM and stock dependencies

| Table (dataset) | Key | Foreign keys | Meaning |
|---|---|---|---|
| `outward_log` (`outward_log`) | `id` | `created_by`→users | BOM issue (rack or direct production): BOM `ref`, units, department, serial, `issue_id`, and `items` (every issued item: code, name, qty issued / required / pending, critical serial `criticalInput`, stock snapshot `inv`). The historical BOM as actually issued. |
| `bom_definitions` (`bom_definitions`) | `key` text | `updated_by`→users | BOM master: item list, rack capacity, colour, department durations (BOM-specific targets), retired / replaced_by, photo. Hard delete blocked. |
| `items` (`items`) | `id` uuid, unique `code` | — | Item master used by BOMs, issues and owed parts (name, unit, critical flag, check points, stock). |
| `stock_movements` (`stock_movements`) | `id` | — (`item_id` by value) | Stock issued for BOMs / owed parts and returned by rack removal (`movement_type in (production_issue, return_in)` or `reference_type in (BOM, Usage, Fulfill, rack_remove, Rack remove, Pending part issued)`). Append-only. Purchase / PO moves are out of scope. |

## 3. People, roles, departments, settings

| Table (dataset) | Key | Foreign keys | Meaning |
|---|---|---|---|
| `users` (`users`) | `id` uuid | `id`→auth.users (cascade), `role_key`→roles | ERP login profile: username, full name, role, `departments[]` (department scoping), status, overrides. `mobile` is NOT exported. |
| `auth.users` | `id` | — | Supabase login (email, password hash). **Never exported.** Recovery recreates logins with the same UUIDs and new passwords. |
| `roles` (`roles`) | `key` | — | Roles with page list and action permissions (`canDo`). |
| `employee_signatures` (`employee_signatures`) | `id`, unique `user_id` | `user_id`→auth.users | Saved signature SVG per user, referenced by hand-overs. |
| `settings` row `org` (`settings`) | `key` | `updated_by`→users | Exported keys only: `department_workflow` (`dept_durations`, `accept_timeout_minutes`, `require_password_at_accept`, `weekly_off_days` (default `[2]` = Tuesday), `holidays[]`), `departmentHeads` (incl. `workCalendar.working_days` overrides), `employeeMembers` (shop-floor names per department), `report`, `companyName`, `address`, `gst`, `currency`. On Trial today `department_workflow` and `departmentHeads` are not set, so the app uses the code defaults in `src/utils/handoverLogic.js` (`DEFAULT_DEPT_DURATIONS`, Tuesday off, 120 min accept timeout); BOM-specific targets come from `bom_definitions.dept_durations`. |
| Departments | — | — | There is no departments table. The four working departments (Assembly, Mechanical, Electrical, Trial) and stage order are code constants; who works where is `users.departments` and `employeeMembers`. |

## 4. History and deleted records

| Table (dataset) | Key | Meaning |
|---|---|---|
| `audit_log` (`audit_log`, modules Machine / Pending / BOM / Outward) | `id` | Append-only (update / delete triggers reject). 37 event types, e.g. `handover_sent`, `handover_accepted`, `handover_pulled_back`, `machine_hold_set`, `machine_hold_released`, `pending_item_raised`, `pending_item_received`, `machine_rack_removed`, `machine_completed`, `bom_*`, `outward_bom`. `old_value` / `new_value` / `details` hold before-and-after values. `machine_deleted` rows hold the FULL deleted machine (`old_value`) and every cascaded row (`details.linked_rows_snapshot`), written by `delete_machine_super_admin`. `ip_address` is not exported. Settings / User Mgmt / Users / Role Mgmt rows ARE exported (checklist-template and user-department history), with every credential-like, `mobile` or `phone` key removed from `old_value` / `new_value` / `details` at any depth. Auth, Inventory, Purchase, Vendor and Inward rows are not exported. |
| `cleanup_backup_20261031` (`deleted_rows_20261031`) | `src` + `row_id` | Ad-hoc table on Trial (not in migrations): rows removed by the 31 Oct cleanup. Exported only for Machine Tracker sources (and audit rows of Machine Tracker modules). |
| `demo_cleanup_backup_20261102` (`deleted_rows_20261102`) | `id` | Ad-hoc table on Trial: rows removed by the 2 Nov demo cleanup, Machine Tracker sources only. |
| Hard-delete guard | — | `forbid_hard_delete` triggers on machine_log, handover_events, pending_handover_items, checklist_*, bom_definitions, items, vendors (migration 070). Only `delete_machine_super_admin` (and `rack_remove_machine` before hand-over) remove machines, and both write an audit snapshot first. |

## 5. Rules that live in the database (exported by the `schema` part)

* Triggers: `machine_log_update_guard`, `machine_hold_guard`, `machine_log_serial_guard`, `machine_log_rack_set_guard`, `machine_log_stamp_creator`, `handover_events_update_guard`, `handover_hold_guard`, `machine_hold_block_write` (checklists, attachments, pending items), `pending_handover_items_guard`, `pending_item_receipts_guard`, `pending_item_fits_guard`, `stock_movements_increase_guard`, `items_stock_guard`, `audit_log_no_update/no_delete`, `audit_log_stamp_user`, `set_updated_at`, `forbid_hard_delete`.
* Functions (SECURITY DEFINER): `machine_append_history`, `machine_release_hold`, `rack_remove_machine`, `delete_machine_super_admin`, `receive_pending_part(_once)`, `fit_pending_part`, `correct_critical_serial`, `fulfil_pending_on_inward`, `record_stock_movement`, scope helpers (`machine_in_scope`, `my_scope_machine_ids`, `my_current_dept_machine_ids`, `machine_can_act`, `pending_can_act`, `pending_raise_machine_scope`, `in_dept`, `my_departments`, `dept_roster`, `is_production_head`, `is_super_admin`, `has_permission`, `can_view_page`, `is_active_user`), `audit_row_in_departments`.
* RLS: enabled on every table above. Policies per table (select / insert / update) live in migrations and are exported in the `schema` part with their USING / WITH CHECK text. `machine_log` has no DELETE policy by design.
* Storage: private bucket `machine-attachments` with policies `machine_attachments_auth_read/upload/delete`.
* Cron: `shantaz-db-backup-daily` (20:47 UTC) runs the `db-backup` Edge Function into the private bucket `erp-db-backups`.

## 6. What the current sheet export (085 / 085d) covers

| Part | Covers | Missing for a full recovery |
|---|---|---|
| `machines` | all columns used on screen | `history` (the whole timeline), `created_by`, trial-certificate signatures |
| `handovers` | transfer, accept, team snapshots, release | signature SVGs and signature ids, `worked_by` uuids, `main_employee_id`, `accepted_by_team` raw |
| `pending_items` | all columns | signature keys inside `critical_checks` |
| `receipts` | all columns | signature keys inside `verification` |
| `bom_issues` | id, ref, units, serial, item code/name/qty/critical serial | `note`, `created_by`, any other item key (e.g. `inv` snapshot) |
| `checklists` | answers | `template_id`, `template_version` |
| `attachments` | file name, size, caption | `storage_path`, `is_customer_visible`, the file itself |
| `activity` | newest 5000 audit rows | `old_value`, `new_value`, `user_id`; `details` over 1500 chars replaced by `{truncated:true}` (this drops every deleted-machine snapshot) |
| `recent` | newest 15 audit rows (Live Feed) | — (view only) |
| `users` | id, username, full name, role | status, departments, overrides, timestamps |
| `boms` | key, label, colour, capacity, retired, durations | the BOM item list, created/updated, replaced_by, photo |

Not exported at all before 097: `pending_item_fits`, `pending_receipt_requests`,
`pending_log`, `checklist_templates`, `department_ratings`, `employee_signatures`,
`roles`, settings (durations, Tuesday off, holidays, working-day overrides,
department heads, employee names), item master, stock movements, attachment
Drive mapping and storage objects, the two cleanup backup tables, and the
database schema / triggers / functions / policies.

## 7. What migration 097 adds

`mt_sheet_export_recovery(p_key, p_table, p_after, p_limit, p_since)` returns
all 24 datasets above as raw rows with original ids and timestamps, paged by
key, with a "changed since" filter, plus `manifest` (per-dataset row count,
max key, max change time, fingerprint) and `schema` (columns, constraints,
indexes, triggers, policies, Machine Tracker function source). Same pairing
key as the current sheet. The existing parts are untouched (proved
byte-identical in `tests/db/097_mt_sheet_export_v5_tests.sql`).

Never exported: `backup_secrets`, `sheet_sync_clients`, `backup_runs`,
`db_backup_runs`, `auth.users` (password hashes), `users.mobile`,
`audit_log.ip_address`, Auth / Inventory / Purchase / Vendor / Inward audit
rows, mobile / phone keys in exported audit rows, WhatsApp / Gemini /
Anthropic keys and every other credential-looking settings key at any depth.

## 8. Recovery dependencies that need separate secure arrangements

1. **Logins.** Passwords cannot be restored. Recreate each auth user with the
   same UUID (`users.id`) through the Admin API, then set new passwords. Old
   `sent_by` / `accepted_by` references then resolve again.
2. **Attachment files.** The sheet holds paths only. The bytes live in the
   Drive copy (`attachment_files.drive_id`) and in the PC backup folder.
3. **Secrets** (WhatsApp, Gemini, Anthropic keys, backup cron token, the
   sheet pairing secret): keep them in the owner's password manager. They are
   re-entered by hand after a rebuild.
4. **Ad-hoc cleanup tables** are not in migrations; a rebuilt database will
   not have them. Their rows are kept in the recovery files as history only.
5. **Incremental cursors.** `change_exact = false` for `handover_events`,
   `pending_handover_items`, `pending_log`, `machine_attachments`,
   `attachment_files` and `attachment_objects`: some updates there do not move a
   timestamp (for example an overrun narration or a partial `received_qty`).
   For these the sync must re-pull the whole dataset when the manifest
   fingerprint changes (they are small). `machine_attachments` rows can be
   hard-deleted: the fingerprint drop shows it, and the full re-pull removes
   them from the copy.
6. **Clock overlap.** `now()` is the transaction start, so a slow transaction
   can commit a row stamped slightly before the cursor. Always ask with
   `p_since = last max_changed_at - 5 minutes` and de-duplicate by key.

## 9. Read-only verification on Trial (2026-12-11, no writes)

The 097 function was NOT created on Trial. Its 24 dataset queries were run
as plain SELECTs (same FROM / WHERE / row expressions) on `kneklzurkwayfpawtdvf`:

| Dataset | Rows | Note |
|---|---|---|
| machine_log | 2 | 0 null change stamps, 0 duplicate keys |
| handover_events | 7 | 18.6 KB incl. signatures |
| pending_handover_items / receipts / fits / requests / pending_log | 0 each | |
| checklist_responses / checklist_templates | 10 / 55 | every response's template present |
| department_ratings | 7 | |
| machine_attachments | 1 | |
| attachment_objects | 7 | **6 files have no machine_attachments row** (left by deleted machines) |
| attachment_files | **0** | **no machine-attachment file has a Drive copy yet** |
| outward_log | 30 | 54 KB |
| bom_definitions / items | 7 / 1 | every machine's BOM and issue present |
| stock_movements (scoped) | 281 of 318 | PO / restock moves left out |
| users / roles / employee_signatures | 7 / 9 / 1 | every hand-over user and role present |
| settings (org) | 1 | kept: gst, report, address, currency, companyName, employeeMembers (department_workflow / departmentHeads not set on Trial: code defaults apply) |
| audit_log (MT + Settings / user / role) | 1285 | largest row 26 KB; 11 `machine_deleted` snapshots up to 20.7 KB each, which the current `activity` part truncates |
| deleted_rows_20261031 / 20261102 | 791 / 79 | 0 duplicate keys |

Secret check: the 11 credential values that exist on Trial (org WhatsApp /
AI keys, backup secrets, sheet key hashes) were searched for in 2266 rows of
exportable text (before scrubbing): 0 matches.

Gaps found that 097 alone does not close:
1. Attachment bytes: `backup_files` has no `machine-attachments/` entries, so
   the 7 files exist only in Supabase storage. The PC backup must copy them
   (or the drive-backup job must cover that bucket).
2. Logins (`auth.users`) and secrets: by design not exportable (section 8).
3. `department_workflow` / `departmentHeads` are absent on Trial; recovery
   depends on the code defaults in the repo for those values.

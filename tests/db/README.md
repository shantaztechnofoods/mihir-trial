# Database role tests

Runs the repo migrations (001 → N) into a throw-away local PostgreSQL 16
database with small Supabase stubs (`auth.uid()`, `auth.users`,
`storage.objects`, the `anon` / `authenticated` / `service_role` roles), then
executes SQL checks as each role to prove the RLS policies, guards and RPCs
behave as intended.

```
# needs a local postgres with a `postgres` superuser (service postgresql start)
bash tests/db/build_local_db.sh 054          # builds erp_test through migration 054 (rebuild before each test file)
su postgres -c "psql -q -d erp_test -f tests/db/053_role_tests.sql" | grep -E 'FAIL|PASSED|FAILED'
```

Each check prints `PASS`/`FAIL`; the last two lines count them. The suite
runs as: super admin, Admin, Production (Assembly), Production (Mechanical),
Production Head, Store Manager, a disabled Production user and the anonymous
key. It covers transfer, accept, rack release, pull back / cancel, duplicate
open hand-overs, machine identity protection, history append-only merge,
self-role changes, super-admin protection, stock movement caller identity,
Data Cleanup being disabled, settings secrecy, and the atomic / idempotent
`rack_remove_machine()`.

Note: migration 036 used to have a stray comment line that was not valid SQL
(the Trial database was applied from a corrected copy). Since 2026-11-04 the
line is commented in the file itself, so 001 → last replays cleanly on an
empty project (ERP LIVE); the build script's patch is now a no-op.

`054_receipt_tests.sql` covers partial receiving of pending parts
(`receive_pending_part()`): 100 pending / 50 received → 50 inwarded and 50 left,
the append-only `pending_item_receipts` rows, critical-item verification and
serial rules, no double inward, permissions. Each test file expects a freshly
built database (rebuild between files).

## 055 — manual ON HOLD + department receiving

`bash tests/db/build_local_db.sh 055` then
`su postgres -c "psql -q -d erp_test -f tests/db/055_hold_receive_tests.sql"`.
Note: the 054 suite asserts the 054-era receive rule (any Finish & Transfer
user) — run it against `build_local_db.sh 054`, not 055.

UI e2e (not part of `npm test`, needs the local-mode preview on :5183):
`tests/e2e/go-live-workflows.mjs` (incl. manual hold) and
`tests/e2e/bom-unselected.mjs` (unselected BOM lines → Pending Jobs).

## 063 — atomic machine history append

`bash tests/db/build_local_db.sh 063` then
`su postgres -c "psql -q -d erp_test -f tests/db/063_history_append_tests.sql"` (refusals for anon /
disabled / no-permission / other-department users, append, compare-and-set stale, audit row) and
`bash tests/db/063_concurrent_append.sh` (two real sessions at the same moment: Hold + stage change
both kept; two stage changes from the same stage — one wins, the other is reported stale).

## 070 — no hard delete (archive instead)

`bash tests/db/build_local_db.sh 070` then
`su postgres -c "psql -q -d erp_test -f tests/db/070_no_hard_delete_tests.sql"`: every guarded table
(bom_definitions, items, vendors, checklist_templates, item_history, machine_log, handover_events,
pending_handover_items, checklist_responses) refuses DELETE and TRUNCATE — superuser and app users alike —
with "Deleting is not allowed — archive instead"; archive / restore UPDATEs still work; BOM rename still
cascades; checklist_templates.bom_key is ON DELETE RESTRICT; the transaction-local
`app.allow_hard_delete=on` escape hatch works only inside its own transaction; the Super Admin machine
delete and Remove From Rack still work and leave a full row snapshot in audit_log.

## 072 — Admin saves Report Master + Department heads

`bash tests/db/build_local_db.sh 072` then
`su postgres -c "psql -q -d erp_test -f tests/db/072_admin_settings_tests.sql"` — `save_org_setting()`
lets an active Super Admin / Admin write only `report.master` and `departmentHeads`; the settings
table policies stay Super Admin only; Production, disabled Admin, anon and service role are refused;
the rest of the row (secret keys, company name) is never touched. Against a 071 build the save checks FAIL (the bug).

## 074 — dev-audit safety (stock permissions, receive once, PO numbers, audit author)

`bash tests/db/build_local_db.sh 074` then
`su postgres -c "psql -q -d erp_test -f tests/db/074_dev_audit_safety_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'`
(65 checks): `record_stock_movement` refuses a movement type the caller has no permission for (department user
`manual_adjustment` / `purchase_in` → 42501; Production BOM issue, Store Manager adjust, Inward, Super Admin
correction, service role still work; `receive_pending_part` by a department receiver still inwards);
`items` stock / status / trend only change through the engine; `receive_po` twice adds stock once
("already received"); `next_po_number` continues after the highest PO-n and skips numbers an old tab used;
`fulfil_pending_on_inward` is all-or-nothing; audit / item_history rows always carry the real caller;
`stock_movements` has no direct writes; `v_dept_roster` (security_invoker) still lists colleagues for workers;
the 16 rewritten policies give the same answers. The file re-runs the migration once (idempotency).
`build_local_db.sh` now finds the migrations and `supabase_stubs.sql` relative to the repo (override with `MIG=`),
and the stubs add the hosted `rls_auto_enable()` function that 073 refers to.

## 076 — purchase_orders / vendors read lock

`bash tests/db/build_local_db.sh 076` then
`su postgres -c "psql -q -d erp_test -f tests/db/076_lock_po_vendor_read_tests.sql"`
(run from the repo root: the file `\i`s the 076 migration and its rollback).
Proves department staff, Production, disabled users and anon read 0 POs and
0 vendors; super admin, Admin, Purchase Manager, Store Manager and
Production Head (dashboard/history pages) still read all; per-user page
overrides are honoured; writes and `receive_po` are unchanged; rollback
restores the old rule. Note: `074_dev_audit_safety_tests.sql` asserts the
074-era full-receive inward rows — run it against `build_local_db.sh 074`
(one check differs on 075+, by design of 075).

## 077 — pending job raise limited to the caller's departments

`bash tests/db/build_local_db.sh 077` then
`su postgres -c "psql -q -d erp_test -f tests/db/077_pending_raise_scope_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'`
(run from the repo root: the file `\i`s the 077 migration and its rollback). `pending_handover_items_insert_outward`
no longer lets an outward.bom holder (Production) raise a pending job on any machine: the machine must be in, or
being handed into, one of the caller's departments, or the row must be the exact BOM Outward Stores job
(Stores / Stores / owed / not_issued|bom_outward, no hand-over) raised by a Stores-side user (Stores department or
Inward submit). Covers super admin, Admin, department staff of own / other departments, Production (Assembly,
Mechanical, Stores), Store Manager, Production Head, a disabled user and anon; the guard abort, re-run and rollback.
Note: re-running 074 after 077 would put this policy back in its 074 form — run 077 again afterwards.

## 078 — fit a received pending part to its machine

`bash tests/db/build_local_db.sh 078` then
`su postgres -c "psql -q -d erp_test -f tests/db/078_pending_part_fit_tests.sql"`: `fit_pending_part()` lets the
job's assigned department (Finish & Transfer only, no stock-out permission), a Stores job's inward user or an
Admin issue a received part out to the machine; other departments, disabled users and anon are refused; one
fit per receipt (retry = no-op), never more than was received into stock, all or nothing.

## 082 — release from ON HOLD by any user who can see the machine

`bash tests/db/build_local_db.sh 082` then
`su postgres -c "psql -q -d erp_test -f tests/db/082_hold_release_tests.sql"`: `machine_release_hold()` lets any
active user who can SEE the machine (`machine_in_scope`, incl. a department that only sees it through a hand-over)
release it with a reason of 3+ letters after trimming spaces, tabs and newlines; anon, no-user, disabled, out-of-scope, not-held, finished and Ready
machines are refused; only `hold_active` / `hold_reason` change, one history line and one audit row are written;
a direct UPDATE (even with the flag set by hand, even by a Production Head that RLS lets through) is still
refused by the hold trigger; putting ON HOLD keeps every 055 check; the 063 release still works for rights holders.
Run against `build_local_db.sh 080` the same file fails (23 FAIL), so it proves 082.

## 083 — held machine refuses Report Issue, checklist, file upload / delete

`bash tests/db/build_local_db.sh 083` then
`su postgres -c "psql -q -d erp_test -f tests/db/083_hold_blocks_more_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'`
(held → refused with 'Machine is on hold — release it first'; not held → allowed; hand-over rows,
BOM Outward jobs, Part received / Work completed updates, caption edits, reading, the service caller
and the 082 Release still work; after Release the blocked actions work again; a cascade delete of a
held machine still removes its attachments). Read-only check after applying:
`supabase/ops/083_hold_blocks_more_check.sql`.

## 084 — Super Admin corrects a critical serial (owner 2026-12-10 14:35 IST)

`bash tests/db/build_local_db.sh 084` then
`su postgres -c "psql -q -d erp_test -f tests/db/084_correct_critical_serial_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'`
(anon / Admin / Production / a disabled Super Admin refused with 42501; reason, empty, same, stale
and unknown-source inputs refused; a duplicate for the same part on any machine or record refused
with 23505 naming the machine; the BOM-issue serial, a pending-part receipt serial and a pending
job's part serial are each corrected in their own record with every other field kept; one
critical_serial_corrected audit row per correction; outward_log keeps no direct UPDATE and receipts
stay append-only for app users; stock, items and other machines untouched). Read-only check after
applying: `supabase/ops/084_correct_critical_serial_check.sql`.

## 087 / 088 / 089 — stock up only via Inward / PO, Production Head audit scope, Store Manager BOM issue (owner 2026-12-11 10:36 IST)

`bash tests/db/build_local_db.sh 089` then
`su postgres -c "psql -q -d erp_test -f tests/db/087_089_db_security_tests.sql" 2>&1 | grep -E 'FAIL|PASSED|FAILED'`
(087: a dept_staff / Production positive production_issue, return_in, production_output, sales_out, return_out
is refused with 42501; negatives still work; a user may put back only his own issue of the last 30 minutes
(BOM rollback, Fulfill undone, Issue-now undo) and never above the start; Inward / PO (purchase_in), Store
Manager / Admin adjust, Super Admin, the service role, receive_pending_part and rack_remove_machine still add
stock. 088: a Production Head reads his own rows and his departments' rows only, none with no departments;
Admin / Super Admin see all; dept_staff unchanged. 089: a Store Manager's INSERT … RETURNING of a new rack or
Direct Production machine works and he sees it, created_by is the real caller, he sees others' 'BOM Issued'
sets but not department machines, a duplicate BOM + serial (active or Ready) is refused with 23505 for every
role). Against a 086 build the suite fails (31 of 46).

## 100 — emergency re-import from the Google Sheet v5

`bash tests/db/build_local_db.sh 100` then
`su postgres -c "psql -q -d erp_test -f tests/db/100_mt_emergency_import_tests.sql"`: wrong / revoked key refused;
anon cannot reach `mt_emergency_who`, `mt_emergency_apply_one`, `mt_sheet_auth` or the `mt_emergency_imports`
table; a dry run (the default) changes nothing yet predicts exactly what the live run does; a live run applies
Note / Hold / Release through `machine_append_history` / `machine_release_hold` as the named user (department
rule still refuses another department's machine), records Accept / Finish & Transfer / unmapped actions as
`needs_review`, refuses a bad serial or unknown / disabled Who; a second run with the same Entry IDs changes
nothing; the record is append-only and Super Admin read only; the rollback keeps the record.

## 102 — DB guards: stock sign, Pending Stock delete, item photos, item_history

`bash tests/db/build_local_db.sh 102` then
`su postgres -c "psql -q -d erp_test -f tests/db/102_db_guards_tests.sql"` (33 checks): a negative
purchase_in / return_in or a positive sales_out / return_out is refused without inventory.adjust; a
Give Material user cannot DELETE an open Pending Stock row (only a row already at 0, the fulfil path);
only inventory.edit (or outward.editBOM for bom-photos/) may overwrite or delete item-media files;
direct item_history inserts need an Item Master permission. Inward, BOM issue / rollback, pending
fulfil / undo, Store Manager adjust and Admin photo delete still work. Against a 101 build 20 checks fail.

## 090 — a retried "Part received" adds stock once

`bash tests/db/build_local_db.sh 090` (or any later build) then
`su postgres -c "psql -q -d erp_test -f tests/db/090_pending_receipt_once_tests.sql"`: `receive_pending_part_once`
is SECURITY DEFINER with a pinned search_path, anon cannot call it, its key table is closed; a first save adds
stock and one receipt, a retry with the same key returns the first answer (`duplicate: true`) and adds NO stock,
receipt or stock movement (for Production and dept_staff); another user or another job using that key is refused
(22023); a new key is a new real receipt; no key = the old `receive_pending_part` path; anon and a disabled user
are refused. Against an 089 build every check fails (0 of 12).

## 101 — the sheet can never act as a Super Admin or an Admin

`bash tests/db/build_local_db.sh 101` then
`su postgres -c "psql -q -d erp_test -f tests/db/101_mt_emergency_who_no_admin_tests.sql"`: `mt_emergency_who`
keeps its signature, STABLE, SECURITY DEFINER, `search_path=''` and its revokes; a Super Admin (full name or
log-in) or an Admin resolves to NULL, a department / Production user still resolves; through
`mt_emergency_import` a Note, Hold or Release naming a Super Admin / Admin is refused with the existing
"is not exactly one active ERP user" message and changes nothing, a Note naming a department user is applied.
Against a 100 build the suite fails (6 of 15).

## 106 — Accept sees the sender's open jobs (RLS read widening)

`bash tests/db/build_local_db.sh 105` then
`su postgres -c "psql -q -d erp_test -f tests/db/106_accept_sees_sender_jobs_tests.sql"` (36 checks). The file proves the bug
on the 105 build (receiving department reads none of the machine's jobs during the pending hand-over), applies 106, then checks per
role: the receiving department (staff and head) reads the OPEN jobs + receipts; another department, a cancelled hand-over, a machine
without a hand-over, a disabled user, a user without department and anon read nothing; super admin / Admin / Production Head / sender
unchanged; every write (update, resolve, receive, delete, receipt edit) gives the same result as before 106; no other policy changed;
idempotent re-run, guard, rollback.

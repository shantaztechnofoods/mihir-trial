# Machine Tracker recovery files: format `shantaz-mt-recovery/1`

The Google Sheet (hidden, protected recovery tabs) and the office-PC backup
store the SAME records in the SAME shape, so one restore script can read
either. Source of every record: `mt_sheet_export_recovery` (migration 097).
Times are ISO-8601 with offset, exactly as Postgres returned them (UTC,
`+00:00`). Show IST only in the owner-facing views, never rewrite stored values.

## 1. Files in one backup set

```
MT-Recovery/
  2026-12-11T1530+0530/              one dated folder per full snapshot (never overwritten)
    manifest.json                    section 2
    schema.json                      the 'schema' part as returned (section 5)
    data/<dataset>.jsonl             one row per line, sorted by key (section 3)
    files/machine-attachments/<storage_path>   attachment bytes (section 6)
    SHA256SUMS                       sha256 of every file above
  current/                           rolling copy updated by the minute sync
    data/<dataset>.jsonl
    cursor.json                      section 4
    changes/<YYYY-MM-DD>.jsonl       every changed row as received (append-only)
```

Dated folders are written once and then made read-only; `current/` is the
only place that changes. A restore always starts from the newest dated
folder, then replays `changes/*.jsonl` newer than it.

In the Google Sheet, `data/<dataset>.jsonl` becomes one hidden tab
`R_<dataset>` with columns `key | changed_at | row_sha256 | row_json`
(one row per record; a `row_json` longer than 45 000 characters is split
over `row_json_2`, `row_json_3`, … and joined in order on restore).
`R_manifest` holds manifest.json, one dataset per row.

## 2. manifest.json (JSON Schema)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "shantaz-mt-recovery/1/manifest",
  "type": "object",
  "required": ["format", "schema_version", "server_time", "written_at", "source", "tables"],
  "properties": {
    "format":         { "const": "shantaz-mt-recovery/1" },
    "schema_version": { "type": "string", "pattern": "^[0-9]{3}[a-z]?$", "description": "last migration the export ran on, e.g. 097" },
    "server_time":    { "type": "string", "format": "date-time" },
    "written_at":     { "type": "string", "format": "date-time", "description": "when the sheet / PC wrote this set" },
    "writer":         { "enum": ["sheet", "pc-backup"] },
    "source": {
      "type": "object",
      "required": ["instance", "project_ref"],
      "properties": {
        "instance":    { "enum": ["trial", "live"] },
        "project_ref": { "type": "string", "pattern": "^[a-z0-9]{20}$" },
        "erp_commit":  { "type": "string", "description": "git commit of the ERP source this was taken with" }
      }
    },
    "tables": {
      "type": "array",
      "items": {
        "type": "object",
        "required": ["name", "present", "rows", "fingerprint"],
        "properties": {
          "name":           { "type": "string", "pattern": "^[a-z0-9_]+$" },
          "present":        { "type": "boolean" },
          "source":         { "type": "string", "description": "schema.table it came from" },
          "rows":           { "type": "integer", "minimum": 0 },
          "max_key":        { "type": ["string", "null"] },
          "max_changed_at": { "type": ["string", "null"], "format": "date-time" },
          "fingerprint":    { "type": "string", "pattern": "^[0-9]+:-?[0-9]+$", "description": "count:sum(hashtext(row)) from the server" },
          "key_type":       { "enum": ["bigint", "uuid", "text"] },
          "change_exact":   { "type": "boolean" },
          "sensitivity":    { "enum": ["business", "config", "personal", "signature", "technical"] },
          "kind":           { "enum": ["mutable", "append"] },
          "meaning":        { "type": "string" },
          "file":           { "type": "string", "description": "data/<name>.jsonl" },
          "file_rows":      { "type": "integer", "minimum": 0, "description": "lines written; must equal rows" },
          "file_sha256":    { "type": "string", "pattern": "^[0-9a-f]{64}$" }
        }
      }
    }
  }
}
```

A set is **complete** only when, for every dataset with `present: true`,
`file_rows == rows`. The writer records this check; Backup Status shows it.

## 3. data/<dataset>.jsonl: one record per line (JSON Schema)

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "shantaz-mt-recovery/1/record",
  "type": "object",
  "required": ["t", "k", "changed_at", "row"],
  "properties": {
    "t":          { "type": "string", "description": "dataset name" },
    "k":          { "type": "string", "description": "key as text (bigint, uuid or text key)" },
    "changed_at": { "type": ["string", "null"], "format": "date-time", "description": "row._changed_at from the server" },
    "op":         { "enum": ["upsert", "gone"], "default": "upsert",
                    "description": "gone = the key vanished on a full re-pull (hard-deleted attachment); the last row stays in 'row'" },
    "seen_at":    { "type": "string", "format": "date-time", "description": "when the sync received it" },
    "row_sha256": { "type": "string", "pattern": "^[0-9a-f]{64}$", "description": "sha256 of the canonical JSON of 'row'" },
    "row": {
      "type": "object",
      "description": "The original database row exactly as exported: original ids, timestamps, JSON columns. '_changed_at' removed. Restore inserts these columns unchanged."
    }
  }
}
```

Rules
* Never edit `row`. Owner-facing tabs are built FROM these records, never the
  other way round.
* De-duplicate by `(t, k)`; the newest `changed_at` (then newest `seen_at`) wins.
* `gone` records are kept for history; restore skips them, except for
  `audit_log` / cleanup datasets, which are never `gone`.
* Keys stay text so bigint ids above 2^53 are not rounded by Apps Script.

## 4. cursor.json (minute sync state)

```json
{
  "$id": "shantaz-mt-recovery/1/cursor",
  "type": "object",
  "required": ["format", "tables"],
  "properties": {
    "format": { "const": "shantaz-mt-recovery/1" },
    "last_ok_at": { "type": "string", "format": "date-time" },
    "last_error": { "type": ["string", "null"] },
    "tables": {
      "type": "object",
      "additionalProperties": {
        "type": "object",
        "required": ["fingerprint"],
        "properties": {
          "fingerprint":    { "type": "string" },
          "since":          { "type": ["string", "null"], "format": "date-time" },
          "after":          { "type": ["string", "null"] },
          "full_pull_at":   { "type": ["string", "null"], "format": "date-time" }
        }
      }
    }
  }
}
```

Sync loop (every minute):
1. `manifest` → compare each `fingerprint` with `cursor.tables[name].fingerprint`.
2. Unchanged → skip. Changed:
   * `change_exact: true` → page with `p_since = since - 5 min`, `p_after`
     from `next_after` until `has_more` is false; upsert by key; set
     `since = max(max_changed_at)`.
   * `change_exact: false` → full re-pull of that dataset (small tables);
     keys no longer returned become `op: "gone"`.
3. Store the new fingerprint only after every page landed; on any error keep
   the old one, so the next minute retries (nothing is skipped).
4. Once a day (and on the PC backup) take a full pull of every dataset into a
   new dated folder and verify `file_rows == rows`.

## 5. schema.json

Exactly the `schema` part: `tables[]` (`table`, `rls`, `columns[]` with
name / type / not_null / default, `constraints[]`, `indexes[]`, `triggers[]`,
`policies[]` with USING / WITH CHECK) and `functions[]` (name, args,
security_definer, full `CREATE FUNCTION` source). Backup / secret functions
are deliberately absent; the repo migrations remain the primary source.

## 6. Attachments

`files/machine-attachments/<storage_path>` holds the bytes, copied from the
Drive copy named in `attachment_files.row.drive_id` (or from the storage
bucket when reachable). `SHA256SUMS` covers them. The sheet stores only the
path, size and Drive id, never the file.

## 7. What is NOT in these files (by design)

Passwords / auth users, `backup_secrets`, sheet pairing keys and hashes,
WhatsApp / Gemini / Anthropic keys, any settings key that looks like a key /
token / secret / password, user mobile / phone numbers (also removed from
exported Settings / user / role audit rows), audit IP addresses and audit rows
of the Auth / Inventory / Purchase / Vendor / Inward modules. `sensitivity: "signature"` datasets
(`handover_events`, `employee_signatures`) stay on protected hidden tabs and
the PC folder only, never on owner-facing tabs.

## 8. Restore order (foreign keys)

roles → users (after recreating auth users with the same UUIDs) →
employee_signatures → settings → items → bom_definitions →
checklist_templates → outward_log → machine_log (with `pending_handover_id`
null first) → handover_events → update machine_log.pending_handover_id →
pending_handover_items → pending_item_receipts → pending_item_fits →
pending_receipt_requests → pending_log → checklist_responses →
department_ratings → machine_attachments (+ upload files) → stock_movements →
audit_log. Then `setval` every sequence to `max(id)`. Triggers that stamp
users / block writes (`machine_log_stamp_creator`, hold guards,
`stock_movements_increase_guard`, audit stamping) must be disabled for the
load session (`session_replication_role = replica`) and re-enabled after;
`audit_log` keeps its original ids, `ts` and `user_id`.

# Business logic & data integrity standards (permanent, owner 2026-12-21)

## Before building any feature, write down
- what triggers it;
- who does it (role and department);
- what data it needs;
- where the data is saved;
- which records it updates;
- which other modules it affects;
- what happens next;
- how failures, retries and duplicate taps are handled;
- who may view, edit, approve or reverse it.

## Integrity
- Money and stock writes must be atomic: one database transaction (a SECURITY DEFINER RPC), plus an
  idempotency/request key so a retry never applies twice. No half-saves.
- Use row locks or compare-and-set against races. Keep accurate timestamps, status history and the audit log
  (every mutation calls `logAudit`).
- Never weaken existing business rules or touch production data. Old logic is only ADDED to and GUARDED,
  never silently changed (CLAUDE.md rule 15, logic lock).

## Security
- Permissions are enforced on the server: database RLS plus function checks. The UI `canDo()` is only a
  convenience.
- Validate inputs. Errors must not leak internals. Never expose credentials or secrets.
- Keep backups and a recovery path for every change.

## Automation-first
- Prefill known data. Calculate automatically. Detect duplicates. Notify the right people. Connect related
  workflows.
- Keep a human approval step wherever accountability, money or critical operations need one. Do not move
  responsibilities between people without the owner's approval.

## Database changes
- Migrations are additive and numbered in order, each with a `_rollback.sql` kept as documentation only.
- Each migration gets DB tests in `tests/db/`.
- A LIVE migration runs only after the owner approves that release.

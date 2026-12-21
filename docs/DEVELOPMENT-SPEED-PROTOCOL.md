# SHANTAZ ERP — Development Speed Protocol (permanent)

Owner decision: 2026-12-21 19:00 IST. This rule binds every session and every agent.
Baseline: the development speed audit of 2026-12-21. Target: cut development lead time by 25–40%, measured
against that baseline. The target is not an artificial deadline.

## 1. Live releases — owner approval for EVERY release (overrides the 2026-12-21 18:45 auto-promote rule)
- Every LIVE deployment needs a separate, explicit owner approval for that release. Approval to develop or
  test is not approval to deploy.
- Development and testing continue in TRIAL. Finished work waits in a "ready for Live" list until the owner approves.
- Never merge to `mihirshantaz-afk/erp-live` main (which auto-deploys on Vercel) without that approval.
- Never run a production database migration or change production configuration without explicit approval.

## 2. Modes — classify every task before starting
| Mode | Typical scope | Required |
|---|---|---|
| FAST | text, styling, isolated UI fix outside risky paths | targeted tests + preflight + all release checks |
| STANDARD | new feature, workflow change, functional change | integration and regression tests + independent review |
| DEEP | database, permissions or RLS, security, stock or money logic, shared logic, locked modules (Machine Tracker, Pending Jobs, Trial Certificate), `src/app/App.jsx`, `src/shared`, `src/stores` | impact analysis + full tests + independent review + rollback plan |

Never put a risky change in FAST mode to save time. If you are unsure, pick the higher mode.

## 3. Agents and machine resources
- The workspace has 2 vCPU and little free disk. Run at most **2 heavy agents** at a time. A heavy agent runs
  builds or browser e2e locally.
- Light agents (review, research, docs) only when the load allows.
- Never run browser e2e suites from two agents at the same time.
- Do not stop running agents abruptly. Schedule new work as they finish.
- Give each agent its own branch and worktree. Before spawning an agent, check that no running agent already
  touches the same files.
- Worktree housekeeping: `scripts/worktree-housekeeping.sh` only **lists** candidates (dry run). Deleting
  anything needs the owner's yes. Never delete an active worktree, uncommitted changes, unpushed commits or
  recovery files.

## 4. CI
- Shard count: evaluate 10–12 shards, and keep within GitHub's limit on concurrent jobs.
- Refresh `tests/e2e/timings.txt` from real runs. Fix flaky tests without weakening any assertion.
- Run the preflight before every push: `npm test`, the build, the size budget, the logic lock, the health check
  and the FEATURE-MAP numbering check. It catches failures about 15 minutes earlier than CI does.
  Command: `bash scripts/preflight.sh` (after `npm ci`). It runs `npm test`, a `VITE_USE_SUPABASE=false` build
  into `/tmp`, `node scripts/size-budget.mjs --report`, `node scripts/logic-lock.mjs --base origin/main`
  (`PREFLIGHT_BASE` to change), `npm run health` on that build, the FEATURE-MAP §22 duplicate-number check and the
  migration duplicate-number check; it prints one PASS/FAIL line per gate and exits non-zero on any FAIL.
- Reuse test evidence only when the tested content, dependencies, configuration and required checks are
  byte-identical to the release candidate.
- Run the full regression before every Live release. Never bypass a CI gate. Never raise a size or speed budget
  to get a pass.

## 5. Get it right the first time
- Write the acceptance criteria and the affected modules and edge cases into the builder prompt.
- Include the known traps in the builder prompt:
  - Scoped RLS hides partner rows from department users.
  - Joined groups (a group of one counts as not joined; a member that was already sent on must not be blocked).
  - The size budget (lazy-load anything new).
  - Idempotency for stock writes.
  - FEATURE-MAP and FEATURES.json numbering conflicts.
  - Migration numbering.
- Run the preflight before handing work to review. Keep the independent review. Fix root causes.
- One person merges shared documentation and migration numbers, at merge time, in order.

## 6. Module knowledge
`docs/modules/<module>.md`, one per module. Each holds:
- responsibilities;
- files;
- database tables and functions;
- workflows and business rules;
- permissions and locks;
- tests to run;
- known edge cases and past bugs.

Read it before scanning the codebase. Update it in the same PR as any approved change.

## 7. Production connections (design only — each change needs separate owner approval)
- Keep TRIAL and LIVE strictly separate.
- Planned (not done): read-only, project-scoped database access to LIVE for checks.
- Planned (not done): migrations applied by a reviewed, owner-approved CI job, instead of the owner's
  full-admin browser session.
- Planned (not done): Vercel must not expose an unapproved release.
- Keep backups, the audit log, the smoke test, Sentry and rollback.
- Open for owner review: the TRIAL repository is public.

## 8. Measurement
Every task gets one line in `docs/perf/dev-lead-times.csv` with these columns:
- `date`
- `task`
- `mode`
- `dev_min`
- `test_min`
- `ci_min`
- `review_fix_min`
- `wait_min`
- `trial_ready_at`
- `owner_wait_min`
- `live_at`
- `first_pass_review` (y/n)
- `ci_failures`
- `flaky_reruns`
- `post_release_defects`

Mark each value as measured or estimated. Claim an improvement only when the medians over at least 10 tasks
show it.

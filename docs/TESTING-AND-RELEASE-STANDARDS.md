# Testing & release standards (permanent, owner 2026-12-21)

## Before calling any work "done"
- Check that the requested function works, and walk through real employee workflows.
- Test on mobile (390 px) and on desktop (1366 px).
- Check permissions and security.
- Test invalid input, failures and edge cases.
- Check that related modules still work.
- Check for overlaps and broken layouts.
- Check performance.
- Run every applicable regression test, and get an independent review (watcher agent).
- Never describe untested work as verified. Label static-only reviews as static.

## Gates (CI-enforced)
- `npm test`, build, size budget, speed budget, logic lock, health check, featureMap, featureInventory,
  englishOnlyUi, role-visibility, and the full e2e on main.
- A bug fix comes with a test that fails without the fix (rule 14).

## TRIAL → LIVE
- All work is done and tested in TRIAL first. TRIAL and LIVE stay strictly separate: separate code, data,
  keys, Sentry and Vercel.
- **Every LIVE deployment needs the owner's separate, explicit approval for that release.** Approval to build
  or test is not approval to deploy. This replaces the 2026-12-21 18:45 auto-promote rule.
- A production database migration, destructive operation or configuration change needs approval too.
- After a LIVE deploy: smoke test at 390 px and 1366 px, check Sentry, and if anything fails, `git revert`
  plus Vercel Instant Rollback (docs/RECOVERY-RUNBOOK.md).

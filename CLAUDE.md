# SHANTAZ ERP — Claude Code Guidance

Permanent development & safety rules for every Claude Code session on this
repo. Read this file before writing or editing anything.

Live production: **https://purchase-inventory-os.vercel.app/** (original URL, kept)
Also served at: **https://mihir-trial.vercel.app/** (same Vercel production deployment)
GitHub repo: **`shantaztechnofoods/mihir-trial`** (renamed from `purchase_inventory_os` on 2026-11-04 — use the new name in every `gh api` call)
Vercel project: **`mihir-trial`** · Supabase project display name: **MIHIR TRIAL** (ref `kneklzurkwayfpawtdvf`, unchanged)
Production branch: **`main`** (auto-deploys to Vercel)
Rollback tag: **`erp-pre-restore-32e3ffe`**

> ### ⛔ HIGHEST RULE — READ FIRST, BEFORE ANY EDIT (owner, 2026-12-07 17:10)
>
> **READ FIRST, BEFORE ANY EDIT: `docs/OWNER-RULES.md`, `docs/FEATURES.json`, `docs/FEATURE-MAP.md`.
> Never remove, hide, replace or rewrite existing logic or features without the owner's explicit
> yes, quoted with date and time in the PR body plus the `owner-approved-logic` label. Only ADD and GUARD.**
>
> Enforced by the `ci` step "Logic lock" (`scripts/logic-lock.mjs`) — see rule 15.

### Permanent standards + development speed protocol (owner 2026-12-21 19:00–19:03) — READ FIRST
Follow `docs/PRODUCT-MASTER-STANDARDS.md` (owner 2026-12-21 19:02) and its linked standards — `docs/UI-UX-DESIGN-STANDARDS.md`,
`docs/BUSINESS-LOGIC-STANDARDS.md`, `docs/TESTING-AND-RELEASE-STANDARDS.md`, `docs/OWNER-DECISIONS.md`, `docs/modules/` — and
`docs/DEVELOPMENT-SPEED-PROTOCOL.md` on every task: classify FAST / STANDARD / DEEP; max 2 heavy agents;
preflight before push; **every LIVE release needs the owner's separate explicit approval** (overrides the
2026-12-21 18:45 auto-promote rule); log each task in `docs/perf/dev-lead-times.csv`.
Use skills and plugins on every task as `docs/SKILLS-AND-PLUGINS-PROTOCOL.md` says (owner 2026-12-21 19:16):
load the applicable ones from `docs/SKILLS-REGISTRY.md` before implementation; every report ends with
`Skills/plugins used:`.

### Required tools on every task (owner 2026-12-14 14:48)

* **At start**, every session and agent loads `shantaz-erp-tool-router` and `shantaz-erp-zero-mistake-gate`.
* **Before any merge**, run the `review-council` skill and `code-review:code-review` on the diff, and
  `qa-my-app:verify` (headless, in the cloud container only).
* **After any Live deploy**, run `shantaz-erp-post-deploy-watch`.
* **The report** names every tool that ran, or says why a tool did not run.
* See also owner rule 51 in `docs/OWNER-RULES.md`: no mistake may reach Live.

## 1. What this repo is

A single-tenant purchase-and-inventory ERP for Shantaz Technofoods. One
React 18 + Vite app backed by Supabase (Postgres + Auth + Edge Functions +
Storage).

**Code layout (since 2026-11-04, PR #136 — the old single-file
`src/App.jsx` was split into module folders as a pure move):**

* `src/app/` — the app shell: `App.jsx` (all state, every `handle*`
  handler, `logAudit`, `canDo`, routing), `LoginPage.jsx`, `layout/`
  (Sidebar, GlobalSearch, NotificationPanel, navItems).
* `src/modules/<module>/` — one folder per module (dashboard, item-master, inward, pending-stock, outward,
  bom, order-pipeline, vendors, machine-tracker, pending-jobs, trial-certificate,
  reports, settings, whatsapp, analytics, ai-assistant, audit-trail,
  users-roles). Each has a `README.md` and an `index.js` that holds only
  re-exports; import another module only through its `index.js`.
* `src/shared/` — UI pieces used by several modules (`components/`, `ui/`,
  `printFormat.js`, `buildInfo.js`). `shared/` never imports `app/` or
  `modules/`; `modules/` never import `app/`.
* `src/stores/`, `src/utils/`, `src/auth/`, `src/realtime/`, `src/config/`
  — unchanged data/logic layers.
* Map + rules: `docs/ARCHITECTURE.md`, `docs/MODULE-PROMOTION.md`
  (a module folder alone is not a deploy unit: write-path changes also
  touch the named handlers in `src/app/App.jsx`), `docs/SPLIT-ACCOUNTING.md`.
* Do not re-merge folders or move code between them in a feature PR. A
  move is its own PR, proven a pure move with
  `node scripts/split-accounting.mjs <base>` (see the
  shantaz-erp-module-safety skill).

Modules (all live, all critical): Dashboard, Item Master, Inward, Outward,
Pending Stock, Order Pipeline, Machine Tracker (incl. Production Rack
View), Vendors, Analytics, AI Assistant (Gemini via Edge Function),
History & Reports, Audit Trail, Settings, User & Role Management.

Data layer: `src/stores/*.js` — each store is Supabase-aware with a
localStorage fallback. **Never** add a store call that is not gated by
`isSupabaseEnabled()`; the localStorage path must keep working for
offline dev.

## 2. Non-negotiable safety rules

1. **Inspect `git status`, the current branch, and recent history BEFORE
   any edit.** If anything is unexpected (uncommitted work, a branch
   you don't recognise, an in-progress merge), stop and ask.

2. **Understand the existing implementation before changing it.** Grep
   for the symbol you're about to touch. Read the handler. Read its
   callers. The ERP is dense but internally consistent — mimic the
   pattern already in the module (handlers live in `src/app/App.jsx`,
   screens in `src/modules/<module>/`).

3. **Make focused, minimal changes.** A bug fix fixes the bug.
   Refactors need to be their own PR.

4. **Never overwrite the whole ERP or a large component "to fix one
   bug".** If a change removes >200 lines from the screen code
   (`src/app`, `src/modules`, `src/shared` — `scripts/ship.sh` guards
   this), stop and justify every removal. See the post-mortem below.

5. **Review `git diff` before every commit.** If you see unexpected
   deletions, investigate — do not commit.

6. **Run the regression tests + production build before pushing.**
   `npm test` and `npm run build` must both be green. Any failure is a
   stop-ship, not something to "fix in a follow-up".

7. **Never commit secrets.** `.env`, `.env.local`, service-role keys,
   anon keys you yourself minted, Gemini API keys, Supabase management
   tokens — none of these go in Git. The repo's `.gitignore` already
   excludes `.env*`; keep it that way.

8. **Never reset or rewrite shared Git history without explicit
   authorization.** `git reset --hard origin/main`, `git push --force`,
   `git rebase -i` on anything already pushed — all forbidden unless
   the user explicitly asks for them in this session.

9. **Never merge or deploy a known-broken build.** If `npm test` is
   red, if `npm run build` is red, if a critical workflow is broken,
   STOP. Fix or report; do not ship.

10. **Report actual evidence, not aspiration.** Say "I ran these tests;
    these passed; this failed." Never claim a workflow passed if you
    only read its code. Static code audits must be labelled as such.

11. **ERP screens are English only.** Every label, button, toast, report and
    message inside the app is in English — never Hindi/Devanagari.
    `tests/englishOnlyUi.test.mjs` fails the build if Hindi appears in `src/`.

12. **Every new feature updates `docs/FEATURE-MAP.md` in the same PR; read it
    before proposing ideas.** `tests/featureMap.test.mjs` fails when a page
    component or `handle*` handler in `src/` is not named in the map.

13. **Changing a rule in docs/OWNER-RULES.md needs the owner's yes in chat; update the test in the same PR.**
    `tests/ownerRules.test.mjs` pins each rule (the LOGIC LOCK).

14. **Fix the root cause, and every bug fix gets a test, so the same bug can
    never come back** (owner, 2026-12-07). A PR whose title starts with `fix`
    or whose branch starts with `fix/` must add or modify a file under `tests/`
    that fails without the fix. The `ci` job enforces it on pull requests
    (`scripts/fix-needs-test.mjs`, tested by `tests/fixNeedsTest.test.mjs`).
    Escape hatch only when a test is truly impossible: the label
    `no-test-needed` or a PR-body line `No test needed: <reason>`. Fill every
    section of `.github/pull_request_template.md`.
15. **LOGIC LOCK — old logic is never removed or changed silently; only ADD and GUARD**
    (owner's yes in chat, 2026-12-07 17:08: "logic kabhi na badle uske liye kya karna chahiye vo
    bhi kar dena"; owner rule P2). `docs/FEATURES.json` lists every user-facing capability with
    evidence (UI string + handler); `tests/featureInventory.test.mjs` fails when any evidence leaves
    `src/`. On every pull request the `ci` step "Logic lock" (`scripts/logic-lock.mjs`, tested by
    `tests/logicLock.test.mjs`) fails when the PR (a) removes or weakens a FEATURES.json entry or an
    OWNER-RULES.md rule, (b) deletes a `src/` line holding a FEATURES.json evidence string without
    adding it back, (c) removes or changes a line of `src/**/*Rules.js`, `src/**/handlers.js`,
    `src/stores/*.js` or `supabase/migrations/*`, or (d) weakens the lock itself — unless the PR has
    the label `owner-approved-logic` AND a body line `Owner approval: <date> <time> "<owner's words>"`.
    Pure additions always pass. Never add that label or line without the owner's real yes in chat.
    A new feature adds its entry to `docs/FEATURES.json` in the same PR. Check locally with
    `node scripts/logic-lock.mjs --base origin/main`.
    **Machine Tracker, Pending Jobs and Trial Certificate are LOCKED in Trial (logic-lock); any change to an existing line needs the owner's approval** (owner, 2026-12-09 09:37): every file under `src/modules/{machine-tracker,pending-jobs,trial-certificate}/` is protected by rule (c).

15. **Nothing may silently disappear for any role.** `tests/e2e/role-visibility.mjs`
    records which key buttons, menus, tiles, bell alert types and form sections
    each default role can SEE at 1366 and 390, and fails when one that was visible
    is hidden or missing. **Changing `tests/snapshots/role-visibility.json` needs
    the owner's yes, quoted in the PR body.** Never hide a button or alert from a
    role, collapse a section or refresh the snapshot "to make CI green" without it.

## 3. Post-mortem: the 2b71bbc regression (why these rules exist)

On 2026-07-19, commit `2b71bbc` ("Fix critical stock/pending bugs; add
Gemini-backed AI Assistant") silently removed **4,582 lines** from
`src/App.jsx` while claiming to fix a small ReferenceError and swap the
AI backend. The deletion wiped:

* BOM lifecycle: Create / Duplicate / Rename / Safe-Delete + the
  destination popup (Rack vs Direct Production).
* Production Rack View on Machine Tracker, Edit / Delete Rack menu,
  Remove From Rack flow.
* Inventory CRUD props on InventoryPage (`onCreateItem`,
  `onUpdateItem`, `onDeleteItem`, `onBulkAddItems`).
* `POSearchCenter`, PO wizard polish, "Save as Default Rate" checkbox.
* ~20 other operational-UI features landed between `af60845` and
  `6c805a6`.

Nothing exploded. The unit tests still passed because they only cover
pure utilities. The regressed bundle shipped to production under the
same `APP_BUILD_TAG`, and the UI was broken for two months before anyone
noticed. Recovery took a full `App.jsx` restore from `6c805a6` + manual
re-application of the four legitimate fixes `2b71bbc` carried alongside
the deletion.

`tests/regression.test.mjs` was written to catch the next version of
this. It verifies every top-level handler, page component, nav id,
audit event type, user-visible string, and store export is still
present in the screen code (`src/app` + `src/modules` + `src/shared`,
read via `tests/helpers/source.mjs`) + store exports, plus per-folder
size floors. If you intentionally remove or rename one of those symbols,
update the test's inventory in the same PR. **Do not weaken the test to
make it pass.**

## 4. What the deployment pipeline guarantees

1. Push to any branch → GitHub Actions `ci` workflow runs: job `ci`
   (`npm ci → npm test → npm run build` + bundle budget + per-chunk size budget), job `health`,
   and the full browser e2e (`e2e build`, `e2e shard 1/12..12/12` + gate job `e2e`;
   job `e2e perf` runs the GATING page-speed suite — the `e2e` check needs it — and the
   frame-time / INP suites, which stay report-only).
   **Speed guard (owner 2026-12-17 16:32: "the ERP must never get slower"):** budgets live in
   `docs/perf/size-budget.json` and `docs/perf/speed-budget.json`. Never raise one to make CI green:
   raising needs the owner's yes (label `owner-approved-logic` + `Owner approval:` line; logic lock rule e).
   `scripts/ship.sh merge` requires `ci` AND `e2e` green on the PR head.
   Red build blocks merge once branch protection is enabled (see
   external action items in README/the deployment report).
2. Merge to `main` → Vercel auto-deploys to
   https://purchase-inventory-os.vercel.app/.
3. `APP_BUILD` in `src/shared/buildInfo.js` and `APP_BUILD_TAG` in
   `src/main.jsx` must match (enforced by the regression test;
   `scripts/ship.sh bump <tag>` sets both). Bump BOTH when you
   want the deployment to be observable; the string surfaces in the
   browser console banner and the Settings-page build badge.

## 5. Supabase — what to never do

* **Never** run `supabase db reset`, `supabase db push --no-verify`,
  `TRUNCATE`, or `DELETE FROM` against the production project without
  an explicit authorization token in the current session AND a
  verified backup.
* **Never** modify production RLS policies as part of a feature PR.
  Policy changes get their own PR with a human review.
* Migrations live in `supabase/migrations/*.sql`. New migrations are
  additive by default (new tables, new columns with safe defaults).
  Column drops and column type changes need a two-stage deploy (add
  new, backfill, flip, drop old) coordinated with the user.
* Edge Functions in `supabase/functions/*/index.ts` deploy via the
  Supabase CLI, NOT via Vercel. If you edit one, say so clearly —
  deployment is a separate step the user may need to run.

## 6. Common operations

```
# Install + test + build:
npm ci
npm test
npm run build

# Local dev (localStorage mode — no live DB writes):
echo "VITE_USE_SUPABASE=false" > .env.local
npm run dev

# Local dev against the real Supabase:
rm .env.local
npm run dev
```

## 7. If you ship a bug

* Vercel's dashboard shows every past deployment. One-click promote
  the previous production deployment to roll back without a code
  change.
* Alternative: `git revert <bad-commit>` then push `main`. Vercel
  rebuilds automatically.
* Rollback-tag `erp-pre-restore-32e3ffe` is the pre-restore
  snapshot — do NOT force-push over `main` to reach it; use revert.

## 8. Patterns the ERP uses

* **Functional-form setState** everywhere state updates can race.
  `setFoo((prev) => ...)`, never `setFoo(newFoo)` inside async
  callbacks or batched handlers. See `handleFulfillPending`,
  `handleFulfillGroup`, `handleReceivePO`, `handleInwardComplete`.
* **Store calls gated by `isSupabaseEnabled()`.** Local writes always
  happen first; the Supabase mirror is fire-and-forget with
  `console.warn` on failure. Keep both paths — don't remove the
  localStorage branch.
* **Audit log is append-only.** Every mutation calls `logAudit({ type,
  module, action, ref, ... })`. If you add a mutation handler, add an
  audit event — and add the new event type to `AUDIT_EVENT_TYPES` in
  `tests/regression.test.mjs`.
* **Permissions via `canDo("module", "action")`.** Every mutation
  button must be guarded; mutation handlers trust the UI not to call
  them when the gate is false, but the Supabase RLS layer is the
  authoritative enforcement.

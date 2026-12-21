# Users & Roles — `src/modules/users-roles/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- User Management: create (incl. Department Staff), edit, reset password, deactivate / delete.
- Role Management: role switches, organised catalog, Compare roles.

## Key files
8 tracked files:
`MODULE.json` (63), `README.md` (91), `RoleManagementPage.jsx` (585), `UserManagementPage.jsx` (964), `UserMgmtParts.jsx` (183), `index.js` (6), `userAudit.js` (69), `usersRoles.css` (506)

## Pages and handlers
Pages: `RoleManagementPage` (`src/modules/users-roles/RoleManagementPage.jsx:45`), `UserManagementPage` (`src/modules/users-roles/UserManagementPage.jsx:37`); nav id(s) `users`, `roles`.
`handle*` handlers: none (read-only / presentational module).
No App.jsx handlers; writes go through admin Edge Functions (`src/stores/adminApi.js`) and `src/auth/authStore.js`.

## Stores
From MODULE.json: `src/stores/adminApi.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): none; `users`, `roles`, `v_dept_roster`, `audit_log` (via `src/auth/*`).
- RPCs: none.
- MODULE.json migrations: `001_schema`, `006_rls`, `009_fix_user_trigger`, `035_role_machine_permissions`, `053_go_live_security`, `059_service_caller_and_dept_staff`.
- Edge Functions: `admin-create-user`, `admin-deactivate-user`, `admin-delete-user`, `admin-reset-password` (deploy via Supabase CLI, not Vercel).

## Workflows and business rules
- With Supabase on, only the Super Admin manages logins and saves roles (`canManageLogins`, `canWriteSuperAdminOnly`; owner rule 43).
- `src/auth/permissionCatalog.js` is display-only; `resolveCanDo` / `has_permission()` decide.
- Public signup stays off.

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `roles.create`, `roles.delete`, `roles.edit`, `users.create`, `users.delete`, `users.edit`.
- Keys taken from the folder README and `permissionCatalog.js` (checked through helpers, so the grep finds no literal `canDo(` here).
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen. RLS / auth changes need their own reviewed PR (CLAUDE.md §5).

## Unit tests that read this module
- `tests/departmentRls.test.mjs`, `tests/deptStaffCreate.test.mjs`, `tests/passwordKit.test.mjs`, `tests/permissionCatalog.test.mjs`, `tests/regression.test.mjs`, `tests/roleEditor.test.mjs`, `tests/userAdminHandlers.test.mjs`, `tests/userEditSave.test.mjs`, `tests/userMgmtClient.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: `dept-staff-create`, `user-lifecycle`.
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Buttons must match what the DB allows; 6-char password (7869d09).
- `tests/permissionCatalog.test.mjs` fails when a `canDo` key in `src/` is not a switch.

## Common mistakes
- Hiding a button from a role (role-visibility snapshot needs the owner's yes).
- Changing RLS or auth settings inside a feature PR.
- Creating or deleting real users while testing.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.

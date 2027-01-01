# Users & Roles — `src/modules/users-roles/`

> Not frozen. Changes must still not alter the frozen production flow.

## What it does
User Management (create users incl. Department Staff, reset password, deactivate / delete) and Role Management (role permissions). Account changes go through admin Edge Functions; the database (RLS) is the real enforcer.

## Screens
- User Management (nav `users`)
- Role Management (nav `roles`)

## Files
| file | lines |
|---|---|
| `RoleManagementPage.jsx` | 463 |
| `UserManagementPage.jsx` | 941 |
| `UserMgmtParts.jsx` | 164 (dialog shell, username rules, strength bar, password fields, copy button, login details card) |
| `index.js` | 7 |
| `jobPresets.js` | Guided Add user (owner 2027-01-01 09:59): job cards → existing role + departments (`JOBS`, `jobChoices`, `formForJob`, `toggleJobDepartment`, `jobFormError`) (`jobChoices` also gives one card per other saved role, custom roles included — owner 11:01). Display / form fill only |
| `GuidedJobFields.jsx` | On-demand chunk (React.lazy, warmed up when the page opens): job cards (`JobPicker`), department chips, "This login will be able to:" box (`AbilitiesSummary`); exports `api` (the jobPresets functions the page uses) |
| `loginAbilities.js` | "This login will be able to:" lines, read from the role's saved pages + actions; the catalog is passed in by the page |
| `userAudit.js` | Audit rows for every User Management write (create, edit status / password, delete, disable / enable, reset), written in BOTH modes; never a password value (`sanitizeUserAudit`, data-safety hunt #1, 2026-12-17) |
| `usersRoles.css` | User Management look (light blue / petrol dark), phone cards + bottom sheets, role editor |

`index.js` is the public surface — the app shell and other modules import only from it:
`RoleManagementPage`, `UserManagementPage`

## How it plugs into the app
The screens here are presentational: state and every write (handler) still live in the app shell
`src/app/App.jsx` and come in as props. Handlers wired into this module's components:

_No App.jsx handlers are passed in (read-only screens, or the module calls its stores / Edge Function directly)._

Depends on other modules (imported through their `index.js`): _none_
Shared code used: `src/shared/components/PageHeader.jsx`
Lower layers used: `src/auth/`, `src/config/`, `src/stores/`, `src/utils/`
Used by: `app/App.jsx (shell)`

## Data: stores, tables, functions
Store functions called (by this module directly, or by the handlers above):
- `src/auth/AuthContext.jsx` → `useAuth`
- `src/auth/auditStore.js` → `appendAuditWithUser`
- `src/auth/passwordKit.js` → `usernameChecklist`, `passwordStrength`, `generatePassword`, `loginShareText`, `copyText`, `lastLoginText`, `filterUsers` (pure, no writes)
- `src/auth/authStore.js` → `DEFAULT_ROLES`
- `src/auth/authStore.js` → `fetchAllUsers`
- `src/auth/authStore.js` → `getRoleColor`
- `src/auth/authStore.js` → `getRoleLabel`
- `src/auth/authStore.js` → `hashPassword`
- `src/auth/authStore.js` → `updateUserDepartments`
- `src/stores/adminApi.js` → `adminCreateUser`
- `src/stores/adminApi.js` → `adminDeactivateUser`
- `src/stores/adminApi.js` → `adminDeleteUser`
- `src/stores/adminApi.js` → `adminResetPassword`

Database tables touched through those stores: `audit_log`, `roles`, `users`, `v_dept_roster`
Database functions (RPC): _none_
Migrations this module relies on (by file name in `supabase/migrations/`): `001_schema`, `006_rls`, `009_fix_user_trigger`, `035_role_machine_permissions`, `053_go_live_security`, `059_service_caller_and_dept_staff`
Edge Functions / serverless: 
- `admin-create-user`, `admin-reset-password`, `admin-deactivate-user`, `admin-delete-user` (secrets `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`)

## Permissions (`canDo(module, action)` keys checked here or in its handlers)
`users.create`, `users.edit`, `users.delete` (User Management buttons, AND Super Admin with Supabase on — `canManageLogins`),
`roles.create`, `roles.edit`, `roles.delete` (Role Management buttons, AND Super Admin with Supabase on — `canWriteSuperAdminOnly`).
Page access is gated by `canView(<nav id>)` in the app shell.
The database (RLS policies, Edge Functions) is the real enforcer; the UI gates only hide buttons.

### The permission catalog (feat/roles-organize, owner 2026-12-15 16:03)
`src/auth/permissionCatalog.js` (pure, display only) groups the editor by department, gives every switch a label + help,
lists the FIXED role-only rules (owner rules 9, 20, 21, 32, 36, 37, 42, 43, 45, 49; serial edit 103; trial video replace) read-only,
powers the search (by what a switch does) and **Compare roles**. `utils/roleEditor.js` `ROLE_EXTRA_ACTIONS` adds the keys the
code and database already checked but the editor never showed: `machines.accept`, `machines.finishTransfer`, `machines.release`,
`machines.configDept`, `outward.delete`. A missing key and `false` mean the same everywhere, so nobody's access changed.
`tests/permissionCatalog.test.mjs` fails when a `canDo` key in `src/` or a `has_permission` key in a migration is not a switch.

## Audit event types (written by this module or its handlers)
`role_delete`, `role_reset`, `user_create`, `user_delete`, `user_edit`, `user_password_reset`
Every audit type is also listed in `AUDIT_EVENT_TYPES` in `tests/regression.test.mjs` when it must never disappear.

## Tests
Unit / static tests that read this module: `tests/permissionCatalog.test.mjs`, `tests/roleEditor.test.mjs`, `tests/userAdminHandlers.test.mjs`, `tests/departmentRls.test.mjs`, `tests/deptStaffCreate.test.mjs`, `tests/passwordKit.test.mjs`, `tests/userMgmtClient.test.mjs`, `tests/userEditSave.test.mjs`, `tests/userJobPresets.test.mjs`; plus `tests/regression.test.mjs` (inventory + size floor for this folder).
Browser suites (`tests/e2e/`): `dept-staff-create`, `user-lifecycle`, `user-create-guided`

## How to verify it
As Super Admin open Users: the list loads; open Add New User → Department Staff (do not create real users on production).

Automated: `npm test && npm run build`, then `E2E_ONLY=<suite> scripts/ship.sh check` for the suites above (full `scripts/ship.sh check` before any PR).

## Deploy / replace this module in the Live ERP
See `docs/MODULE-PROMOTION.md`. In short:
1. Copy this whole folder from the Trial ERP over `src/modules/users-roles/` in Live (replace, do not merge by hand).
2. Diff `index.js`: every name other modules import must still be exported (`npm run build` fails if not).
3. If the Trial change also touched the handlers listed above, copy those handler changes in `src/app/App.jsx` too (handlers are not inside the folder yet).
4. Apply any NEW migration the change needs (additive, in number order, BEFORE merging) and redeploy any Edge Function listed above that changed.
5. `npm test`, `npm run build`, the browser suites listed above, then merge; Vercel deploys `main`.

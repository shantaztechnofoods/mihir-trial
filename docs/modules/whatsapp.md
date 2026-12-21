# WhatsApp — `src/modules/whatsapp/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- WhatsApp inbox: chats, messages, templates, media, unread counts, agent.
- Helpers other modules use: `waDispatch`, `waAlertTime`, `waReadSeen`, `waUnreadCount`.

## Key files
6 tracked files:
`MODULE.json` (48), `README.md` (73), `WhatsAppPage.jsx` (1892), `index.js` (4), `waHelpers.js` (100), `whatsapp.css` (317)

## Pages and handlers
Pages: `WhatsAppPage` (`src/modules/whatsapp/WhatsAppPage.jsx:26`); nav id(s) `whatsapp`.
`handle*` handlers (defined in this module unless noted):
- `handleSaveSettings` — `src/app/App.jsx:475` — shell (App.jsx), passed as `onSave`

## Stores
From MODULE.json: `src/stores/adminApi.js`.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): none.
- RPCs: none.
- MODULE.json migrations: none.
- Edge Functions: `whatsapp-send`, `whatsapp-agent`; Vercel serverless: `api/whatsapp-agent.js`, `api/whatsapp-chats.js`, `api/whatsapp-media.js`, `api/whatsapp-messages.js`, `api/whatsapp-send.js`, `api/whatsapp-templates.js`, `api/whatsapp-webhook.js` (deploy via Supabase CLI, not Vercel).

## Workflows and business rules
- Present in code but not activated on Live (ERP LIVE CLAUDE.md §3); per-deployment ceiling via `VITE_ENABLED_MODULES` (`src/utils/modules.js`).
- Relays require sign-in (578d142).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: `users.edit`.
- `users.edit` also opens WhatsApp settings (`WhatsAppPage.jsx:31`).
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen. No `handlers.js`.

## Unit tests that read this module
- `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: none (falls back to the smoke walk-through `go-live-workflows`, `mobile-sweep`, `overlap-guard`, `visible-ui-guard`).
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Icon-only buttons need names (1352016, 40ea1c3).

## Common mistakes
- Changing Vercel serverless env or Edge secrets (configuration — needs owner approval).
- Breaking `waAlertTime` / `waDispatch`, which Machine Tracker and Pending Jobs import.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.

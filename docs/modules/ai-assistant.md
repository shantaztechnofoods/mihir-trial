# AI Assistant — `src/modules/ai-assistant/`

Knowledge file (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6). Verified against the code at `a3a1bde` (origin/main) on 2026-12-21;
line numbers drift — re-check with `scripts/code-map.sh --handlers`. Anything marked *unknown* was not verified.

## Responsibilities
- Chat assistant over ERP data through the `ai-assistant` Edge Function (Gemini; secret `GEMINI_API_KEY`).
- Greeting lists critical and warning items.

## Key files
6 tracked files:
`AIPage.jsx` (196), `MODULE.json` (37), `README.md` (66), `aiErrors.js` (35), `aiText.js` (22), `index.js` (3)

## Pages and handlers
Pages: `AIPage` (`src/modules/ai-assistant/AIPage.jsx:15`); nav id(s) `ai`.
`handle*` handlers: none (read-only / presentational module).
Read-only page; props from App.jsx.

## Stores
None listed in MODULE.json.

## Database: tables, RPCs, migrations
- Tables reached through those stores (store-level, not per call): none.
- RPCs: none.
- MODULE.json migrations: none.
- Edge Functions: `ai-assistant` (deploy via Supabase CLI, not Vercel).

## Workflows and business rules
- Raw upstream error text is never shown — plain message + `console.warn` (SEC-008, 07bcdb3).
- AI input length is capped (f11efae).

## Permissions
`canDo` keys checked in the folder or at its App.jsx wiring: none.
- RLS in the database is the real enforcer; the UI only hides buttons. Key catalog: `src/auth/permissionCatalog.js`.

## Lock status
- Not frozen. Editing the Edge Function is a separate Supabase deploy, not Vercel.

## Unit tests that read this module
- `tests/aiAssistantGreeting.test.mjs`, `tests/regression.test.mjs`
- Always: `tests/regression.test.mjs` (inventory + size floor), `tests/featureMap.test.mjs`, `tests/moduleKnowledge.test.mjs`. Run `npm test`.

## E2E suites (from `scripts/e2e-pick.py`)
- Folder rule: none (falls back to the smoke walk-through `go-live-workflows`, `mobile-sweep`, `overlap-guard`, `visible-ui-guard`).
- Always: `page-smoke` + `page-speed` (any app-code change); `visible-ui-guard`, `a11y-floor`, `role-visibility` (any .jsx/.css change).
- Run only what changed: `python3 scripts/e2e-pick.py --changed origin/main`.

## Known edge cases and past bugs
- Greeting must render **bold** correctly and survive null items/pos (6c0e5b6).

## Common mistakes
- Calling Gemini from the browser or committing a key.
- Assuming the Edge Function deploys with the app.
- Every new handler / page must be named in `docs/FEATURE-MAP.md` (`tests/featureMap.test.mjs`) and a new feature needs a `docs/FEATURES.json` entry; renumbering §22 or FEATURES.json in parallel PRs collides — take the next free number at merge time.

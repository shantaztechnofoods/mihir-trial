# Shared code — `src/shared/`

Code used by more than one module. Rule: **nothing here imports `src/app` or `src/modules`** (docs/ARCHITECTURE.md).
A change here affects every module — run the full `scripts/ship.sh check`.

| path | what |
|---|---|
| `buildInfo.js` | `APP_BUILD` (= `APP_BUILD_TAG` in `src/main.jsx`) |
| `sentry.js`, `sentrySdk.js` | Sentry error reporting (Trial production builds only; `@sentry/react` loads after first paint via `sentrySdk.js`, early errors queued; PII scrubbed in `beforeSend`). `components/AppErrorBoundary.jsx` reports root render errors |
| `format.js` | qty / date / currency / status helpers (`roundQty`, `fmtDate`, `parseDate`, …) |
| `num.js` | `safeQty(raw)` — the one reader for a typed quantity: blank stays blank, never negative, at most 4 decimals (H3, guarded by `tests/qtyInputGuard.test.mjs`) |
| `printFormat.js` | date + company-name formatting used by every printed sheet (`rptFmtD`, `rptFmtDT`, `RPT_LEGAL_NAME`) |
| `machineStages.js` | `MACHINE_STAGES`, display stages, stage colours |
| `ui/stageIcons.js` | `STAGE_ICONS` / `stageIconColor`: one lucide line icon per department (2026-12-17); kept out of `machineStages.js` so lucide stays out of its chunk; Electrical icon #a16207 light / #eab308 dark |
| `ui/StageIcon.jsx`, `ui/stageIcon.css` | the department icon drawn BESIDE its name (14-16 px, department colour, decorative) — Machine Tracker premium item 1 |
| `ui/PartThumb.jsx`, `ui/partThumb.css`, `ui/partPhoto.js` | a part's Item Master photo as a fixed 36-40 px lazy thumbnail, box-icon placeholder when none / broken; `buildPartPhotoIndex` / `partPhotoSrc` read `inv.photo` by code (the BOM pick list's source) — premium item 2 |
| `ui/inkSmooth.js` | signature pad screen ink: midpoint quadratic curves + speed-based width 1.6-3.2 px; the stored SVG is unchanged — premium item 3 |
| `settingsDefaults.js` | `SETTINGS_DEFAULTS` |
| `loadXlsx.js` | `loadXLSX()` — xlsx is loaded on demand |
| `ui/` | `primitives.jsx` (Btn, StatusBadge, MetricCard, SectionHeader, EmptyState, …), `Topbar.jsx`, `OrgLayout.jsx`, `SignaturePad.jsx`, `motion4.css` (motion tokens, tile stagger, hover lift, field shake, reduced-motion switch; imported in `main.jsx`) |
| `motion/` | UI P0: `viewTransition.js` (`startViewTransition` with reduced-motion / unsupported fallback; pass React `flushSync`), `useCountUp.js` (count-up display hook behind `<Count intro>`), `MotionProvider.jsx` (Motion `LazyMotion` + `m` only, features loaded by `import()`, `reducedMotion="user"`) — module chunks only, never the entry |
| `ui/toast.js`, `ui/AppToaster.jsx` | UI P0: one sonner toast system — `toast.success/error/promise`; sonner loads on first use; the `<Toaster/>` is mounted once after login (`ui/lazyUi.js` → `LazyAppToaster`) |
| `ui/toastLane.js`, `ui/toastLane.css` | 2026-12-16 polish 2: ONE toast lane — sonner, the App toast and the Machine Tracker toast sit top-right (laptop) / full width (phone) just below the page header (`--toast-lane-top` / `--toast-lane-next`), stacked; close × inside the toast; dark toast in dark mode. Installed by `AppToaster` |
| `ui/Count.jsx` | UI P0: rolling number (`@number-flow/react`, lazy); plain text (`ui/countFormat.js`, en-IN) until it loads |
| `ui/DataTable.jsx` | UI P0 skeleton: TanStack Table v9 + Virtual — admin pages only, via `LazyDataTable` (`ui/lazyUi.js`); not used yet |
| `voice/VoiceNote.jsx` | mic recorder / player (voice → text) |
| `components/` | BrandLogo (original logo only), LeadIcon, error boundaries, OfflineBanner, PageHeader, search selects, UserProfileMenu, AccessDeniedPage, LazyCharts, MoreRowsNote, useProgressiveCount |

`coreVersion.js` — `CORE_VERSION` / `CORE_PATHS`: the version of "core" (this folder + `src/stores` + `src/utils` + `src/app/layout` + global CSS + npm dependencies) that module folders need (`requiresCore` in their MODULE.json). Read only by scripts and tests, never imported by the app — see `docs/FOLDER-REPLACE.md`.

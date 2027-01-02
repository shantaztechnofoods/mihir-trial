# SHANTAZ ERP (MIHIR TRIAL): feature map

**Read this before you propose a new idea.** It lists what the ERP already does, module by module,
with a `file:line` for each point. If an idea is already here, it is not new.

* Snapshot: Trial `main` at `4047e47` (PR #506), 2026-12-07. Every `file:line` below was re-checked against that commit
  (a `:line` with no file name means the file named last before it on the same bullet).
* Method: a **static code read** of `src/app`, `src/modules/*`, `src/stores`, `src/utils`,
  `src/auth` and `supabase/migrations` (names and purposes only). Nothing here was clicked through in a browser.
  Line numbers are where the feature starts in the code; they move when code changes.
* Older docs: `docs/as-is-system-documentation.md` (16 Oct, stale), `docs/MODULE-MAP.md` (27 Nov, folder
  ownership), and each `src/modules/<m>/README.md` (wiring, audit types, tests).
* Kept up to date by `scripts/feature-map-check.mjs` and `tests/featureMap.test.mjs`. These fail when a page
  component or a `handle*` handler in `src/` is not named here. **Every new feature updates this file in the same PR**
  (CLAUDE.md rule 12).

Paths below are relative to `src/` unless they start with `supabase/`, `scripts/` or `tests/`.

---

## 0. Whole app (shell, login, navigation, cross-module rules)

**Purpose:** the frame around every module: login, sidebar, search, notifications, permissions, state and saving.

* **Login** (`LoginPage`, `app/LoginPage.jsx:134`): username/password sign-in (`handleSubmit` `:167`),
  Show/Hide password `:297`, Retry when the server cannot be reached `:249`, and a cinematic 3D logo intro
  (`shared/components/LoginBrand3D.jsx`, `shantazLogoScene.js`). "Sign in again" banner when the session expires `app/App.jsx:858`.
* **Festival decorations** (owner 2026-12-10 17:46 / 17:49 IST, yes 18:38): a light, decorative layer on the **Login page** (behind the logo,
  never over it: a soft hole where the 3D / flat logo sits; snow rim + greeting on the sign-in card) and in the **Dashboard header** (a small
  scene in the header's free middle; on phones only a snow rim / thin kite-colour line). **Christmas** 1–31 Dec (moon, slow snow, a gold sleigh
  crossing every 52 s on the Dashboard, gift boxes), "Happy New Year <year>" from 31 Dec 18:00 through 1 Jan; **Uttarayan** 1–31 Jan (winter sun, patang kites,
  five kites + "Happy Uttarayan" on 13–15 Jan; since 2026-12-27 the Uttarayan login is a premium motion scene in its own lazy chunk `shared/festive/kiteScene.js` — dawn sky, rising sun, kites launching with manja, clouds, birds, pointer parallax, card sunlight rim; since 2026-12-28 silky smooth: compositor-only layers, no per-frame repaint, baked shadows + golden rim, tassel flutter, soft sun rays, a cut kite drifting away, "Happy Republic Day" on 26 Jan). Dates are data (`shared/festive/festivals.js`
  `FESTIVALS` / `GREETINGS`, `activeFestival`, `pickFestival`); host `shared/festive/FestiveLayer.jsx`; artwork + CSS are a lazy chunk
  (`festiveArt.js` `paintFestive`, `festive.css`): transform / opacity only, paused when the tab is hidden, still picture under reduced motion,
  fewer particles on phones, aria-hidden, pointer-events none, zero layout shift. **Settings → Appearance → Festival decorations:
  Auto / Off** (Super Admin only; saved via `handleSaveSettings`, audit `settings_updated`; Login reads the device's cached settings).
  Test date `?festive-date=` works only in dev / local-mode builds; browser test runs get no layer unless they pass it.
  Tests: `tests/festive.test.mjs`, `tests/e2e/festive-layer.mjs`. Topbar takes an optional `decor` (used only by the Dashboard).
  **Login flight (login-fx, owner 2026-12-11 13:5x):** the login scene paints at once (`FestiveLayer eager`, before the 3D logo intro),
  Santa's sleigh flies across the sky ONCE on a smooth swoop (dives in from above, glides past the moon, climbs out; phones too;
  `flightSeconds`, `SLEIGH_MIN_BAND`), then settles (`data-fx-phase="settled"`): snow keeps falling, stars twinkle, the moon halo
  and the greeting glow breathe. If the 3D logo gives up, the flat logo returns at once in the same place (`.lg-poster.is-back`).
  Reduced motion: one still frame with the sleigh parked. Test: `tests/e2e/login-festival.mjs` (screenshots 0 s / mid-flight / settled at 390 + 1366).
* **Sidebar** `app/layout/Sidebar.jsx`: 16 pages in sections (`app/layout/navItems.js:18`), collapse/expand `Sidebar.jsx:135`,
  Search button `Sidebar.jsx:55`. On a phone, a bottom bar with "More" / "All pages" `app/App.jsx:1739`.
* **Global search** `app/layout/GlobalSearch.jsx`: search items, POs, vendors and machines (each type only for roles that
  can open its page, `app/layout/notifAccess.js`), with keyboard navigation
  (`handleKeyDown` `app/layout/GlobalSearch.jsx:161`), **voice search** (mic) `:191`, Clear `:190`, Show all `:267`.
  **Part serial** results (2026-12-10, owner 17:46 IST; Super Admin / Admin only = `canDo("machines","configDept")`, never staff):
  type a critical part serial (motor, PLC, controller, AC drive …) — case, spaces and dashes ignored, prefix match — and see
  the machine (S/N, model), item name + code, date and source (Issued with BOM / Given later from Pending Stock / Received on a
  pending job). Tap → Report Center, Machine journey of that machine (`focusMachine` on `ReportCenterPage`). Read-only, no
  new database call: `app/layout/partSerialIndex.js` (`buildPartSerialIndex`, `searchPartSerials`) over `rptCriticalItems`,
  the same rows the machine report and the rack's Critical Serials view use; loaded lazily with the Reports chunk.
* **Notification panel** `app/layout/NotificationPanel.jsx`: Dismiss one `:70`, Clear all `:44`. Shows (and the bell badge counts)
  only notifications for pages the role can open; dismissed ids are kept per user in localStorage (`app/layout/notifAccess.js`),
  and cleared from memory on logout / user change. A dismissed Pending Materials alert comes back when a pending row is added or its
  qty changes; a dismissed Follow-Up Due alert comes back when the follow-up is due again (`pendingAlertId`, 2026-12-07). Search and the panel trap focus (`useDialogFocus`, `aria-modal`).
  **Off-day reminder** (Super Admin / Admin only, 2026-12-06): 2 days before, 1 day before and on a Tuesday / holiday —
  "Tue 9 Dec is a holiday — tap to make it a working day"; after an off day with hand-over activity — "Was Tue 9 Dec a working day?".
  Tap → `WorkDaySheet` (`app/layout/WorkDaySheet.jsx`: Make working day / Keep holiday) → `handleSetWorkingDay`. Dismissed per date
  per user (localStorage, `readWorkDayDismissed`).
* **Profile menu** `shared/components/UserProfileMenu.jsx`: edit own name/details (`handleSave` `:308`),
  change own password (`handleSave` `:427`, Update Password `:552`), Light/Dark theme switch (`shared/ui/ThemeSwitch.jsx`).
* **Access denied page** (`AccessDeniedPage`, `shared/components/AccessDeniedPage.jsx:3`): "Go to Home" when a role may not open a page.
* **Crash safety**: error boundaries with Reload / "Sign out and reload" (`shared/components/AppErrorBoundary.jsx:65`),
  automatic reload when a new build's files are missing (`utils/lazyImport.js:39`).
  **Offline page open** (2026-12-07, UX audit 01): when the internet is down (`navigator.onLine` false, or the server cannot be
  reached) a page whose code is not downloaded yet is **never** reloaded; it shows an in-app "No internet — Try again" card
  (`shared/components/OfflineRetry.jsx`, `lazyWithOfflineRetry`, used by `app/lazyPages.js` and the User / Role / Audit pages in
  `app/App.jsx`) that retries the import on Try again and by itself when the connection is back. Online, a missing chunk still
  reloads once for the new build; in a tab that has been offline, the import is first retried with backoff
  (`RECOVER_DELAYS_MS`, ~5.6 s), each try only after the browser says online AND the server check answers, else the card stays
  (requests right after "online" can still fail while the Wi-Fi wakes up — that used to reload the page). A browser that
  remembers a failed import (CI Chromium, older Safari / Firefox) gets the chunk named in the error with a fresh `?erp_retry=`
  query (`chunkUrlOf`), and a stylesheet that failed offline is added again. Tests `tests/uxAuditFixes.test.mjs`, e2e `tests/e2e/offline-page-load.mjs`.
  Since 2026-12-10 no page code is requested while offline (browser offline AND server check fails → the card, no request),
  and the background page prefetch pauses offline and resumes 2 s after "online" (`runPrefetchQueue`): a shared chunk that
  failed offline stayed failed in those browsers, and the fresh-URL retry could not reach it. Tests `tests/smallBugBatch1210.test.mjs`.
  Since 2026-12-16 (fix/lazy-import-recover) a shared chunk that failed right after "online" no longer forces the reload: when the
  fresh page URL also fails, `recoverChunkDeep` fetches the page chunk once, points each failed import at a fresh copy (modules
  that already loaded keep their plain URL, one instance; a recovered copy is reused for the whole tab) and imports the rewritten
  page from a blob: URL. The browser's "offline" event also marks the tab (`noteWentOffline`), so the backoff retries run even when
  no page was opened during the outage. Only when that fails too (new build 404, cycle) does the existing reload-once run, after a
  notice "Reconnecting…" / "Loading the latest ERP…" — "The page reloads in a moment. Drafts saved on this device come back after
  it." (`showReloadNotice`); the reload-loop guard is unchanged. Tests `tests/lazyImportRecover.test.mjs`.
  **Self-healing** (2026-12-17, feat/self-healing-errors, owner 16:29 / 16:32; `utils/selfHeal.js`, `startSelfHeal` in `main.jsx`):
  the one stale-build reload now goes through `decideUpdateReload` (same 30 s guard, plus a never-cleared 5 min guard) — never while
  ANY dialog / sheet / drawer is open (`hasOpenOverlay`: a drawn signature fires no input event — watcher #698), nor while a field
  the worker typed into is still on screen and not empty (`hasUnsavedInput`, or `data-erp-unsaved="true"`): a button "New version
  ready — tap to refresh" shows instead (`showUpdateReadyPrompt`). Both notes ride the shared toast lane (`--toast-lane-next`,
  `shared/ui/toastLane.js` measures `[data-erp-heal-note]`), so they never cover a dialog's title, close, signature pad or primary
  button. Blocked sessionStorage can never stop the app from starting (`sessionStore()`, try around `startSelfHeal` in `main.jsx`); after the automatic reload a calm "Updated to the latest version" note shows once
  (`announceUpdateIfReloaded`). `vite:preloadError` (on-demand code outside `importWithReload`: charts, Excel, 3D) is handled 5 s
  later through the same guard, never offline or after the tab was offline (`installPreloadErrorHandler`). **Page error boundary**
  (`shared/components/PageErrorBoundary.jsx`): on a render crash it shows "Fixing this page…" and remounts the page once after 1 s
  (`mayAutoRetry`, once per 30 s); a second crash shows the unchanged error screen and buttons. The e2e crash probe is compiled out of a
  Supabase build (`import.meta.env.VITE_USE_SUPABASE`). **Realtime wake-up**
  (`realtime/wakeUp.js`): on top of the catch-up refetch (#705 `makeCatchUpScheduler`, unchanged), waking also reconnects a
  dropped realtime socket after > 2 min hidden or on "online" (`ensureRealtimeConnected`, same channel — no duplicate subscription).
  Every heal is reported to Sentry tagged `self_heal=true`, level info, max 3 events per kind per page load (`reportSelfHeal`;
  utils/ and realtime/ report through `utils/selfHealReport.js`, plugged in by `main.jsx`, and lazyImport asks `decideUpdateReload`
  through `setReloadDecider` — no import cycle, no utils → shared import).
  Tests `tests/selfHeal.test.mjs`, e2e `tests/e2e/self-heal.mjs` + `tests/e2e/self-heal-dialog.mjs` (open sheet, blocked storage).
  Counts read "1 BOM / 2 BOMs" through `countOf` (`shared/format.js`) in Outward, Pending Stock, BOM and History & Reports.
  Big popups (PO wizard, Receive Goods, Item import, Vendor import) sit in their own `SafeBoundary`
  (`shared/components/SafeBoundary.jsx`, `message` prop): a crash shows "Something went wrong, close and try again"
  with a Close button instead of a blank page.
* **Offline banner** (`shared/components/OfflineBanner.jsx`, `utils/online.js`): shows "no internet", and buttons
  marked `data-needs-net` refuse to save while offline (no offline queue; owner decision 3 Nov).
* **Sentry** error reporting (`shared/sentry.js`; env-driven: `VITE_SENTRY_DSN`, release = build tag, environment = `VITE_ERP_INSTANCE`; see `docs/DEPLOY.md` §7), **haptic tap** (10 ms vibration, can be switched off; `utils/haptics.js:43`),
  **motion** (count-ups, view transitions, celebrate tick; `shared/motion/*`, `utils/worldMotion.js`).
* **Motion 4** (2026-12-09, owner "logic badalna nahi … jitna accha touch de pao", visual only; `shared/ui/motion4.css`,
  imported once in `main.jsx`): named tokens `--dur-fast/base/slow`, `--ease-in-out`, `--ease-spring`, `--stagger`; stat
  tiles (`.dash-tile`, `.kpi-tile`, `.hero-tile`) fade + rise 6 px, 30 ms apart (max 6 steps) when a page mounts; clickable
  Dashboard tiles lift 2 px on mouse hover; a field the UI already marks `aria-invalid` shakes once (4 px); calmer skeleton
  sheen; one global `prefers-reduced-motion` switch (durations 0.01 ms, loops once, spinners untouched). Count-up display
  hook `useCountUp` (`shared/motion/useCountUp.js`, used by `shared/ui/Count.jsx`): the real final number is always the
  DOM text. Machine Tracker (`.mt-premium`) is skipped by every rule.
* **Ready machines popup** for Super Admin/Admin: new Ready machines since the last visit
  (`modules/machine-tracker/ReadyMachinesPopup.jsx`, mounted `app/App.jsx:1544`, rules `utils/readyPopup.js`).
* **Machine Ready card** (2026-12-16, owner): after THIS user accepts a machine into Ready, one card
  (`ReadyCard`, `modules/machine-tracker/ReadyCard.jsx`, facts `readyCardFacts.js`) replaces the "accepted" toast and the
  shell's Machine Ready toast (claim via `shared/readyCardClaim.js`). Customer report button = existing `openReport`.

**Shell write paths (shared by several modules):**

* `handleUpdateStock` `app/App.jsx:1023`: the single stock engine call (+/− qty with an event label → `itemsStore.updateStockAndHistory`
  → RPC `record_stock_movement`). Every stock change in the ERP goes through it.
  **Cross-device guard** (2026-12-07, data safety C-8 / R-F1): when the screen's stock would shrink a stock-out (or clamp it to 0),
  it re-reads the live stock first (`itemsStore.fetchItemStock`, rule `utils/stockClampGuard.js`): enough → the FULL qty moves;
  still short → refused with "only N in stock, M requested — nothing was changed". Never sends less than asked. Supabase mode only.
* `handleSaveSettings` `app/App.jsx:394`: saves org settings (Settings, WhatsApp, Department Workflow).
* `handleRegisterSignature` `app/App.jsx:1197`: saves a user's drawn signature (used at Accept and in Settings).
* `logAudit` `app/App.jsx:993`: appends to the audit log (append-only).
* `reconcileItems` `:447`, `flashStockError` `:457`, `flashSaveError` `:478`: re-read DB truth, show a clear error when a save fails.
* `notifyMachineComplete` `app/App.jsx:1115`: when the last shortfall of a BOM issue is filled, adds "All materials issued" to that machine's history.
* `guarded` `app/App.jsx:1277`: double-click guards (one save at a time; `utils/inFlight.js`, "Already saving — please wait a moment.").

**Cross-module rules:**

* **Permissions per role.** `canDo(module, action)` hides buttons (`app/App.jsx:1221`), `canView(page)` hides pages.
  Default roles in `auth/authStore.js`: `Admin` `:10` (all pages, all actions), `Purchase Manager` `:27`
  (pipeline create/approve/reject/ordered/receive, inward), `Store Manager` `:42` (stock adjust, inward, outward, pending),
  `Production` `:69`, `dept_staff` "Department Staff" `:89` (own department only). `super_admin` passes every check.
  The database (RLS, migrations 006, 035, 053, 058, 073) is the real enforcer.
* **Archive instead of delete.** Items, vendors, BOMs and checklist templates are archived and can be restored
  (`utils/archive.js`, `shared/components/ArchivedSection.jsx` Restore `:61`). The database blocks hard deletes
  (migration `070_no_hard_delete`). The only real deletes: Super Admin "Delete machine" and "Delete PO record" (test records).
* **Module on/off switch.** Whole modules can be switched off (Settings → Modules, super admin), capped per deployment
  by `VITE_ENABLED_MODULES` (`utils/modules.js:12`, `effectiveEnabledModules` `:63`). Settings/Users/Roles are always on.
* **Every mutation writes an audit event** (types listed in `tests/regression.test.mjs` `AUDIT_EVENT_TYPES`).
* **Live updates (realtime):** other users' changes appear without reload (`src/realtime/`: `useRealtimeTables` re-fetches a table
  on any change, `liveRecord`, `coalesce`; migrations 064, 067).
  **Scale to 200 users, phase 1 (owner 2026-12-17 16:45 / 18:22, client side only, same screens):**
  `realtime/scale.js` — `realtimeReconnectDelay` (socket reconnect 0.5–1.5 × 1/2/5/10/20/30 s, passed as
  `reconnectAfterMs` in `supabase/client.js`), `makeCatchUpScheduler` (catch-up on visible / online / channel back:
  0–5 s jitter, never twice within 60 s, a request inside the gap runs when it ends; `{ immediate: true }` for a user
  refresh; login hydration counts as the first run; each refetch once even when two tables share it),
  `makeHiddenTabPauser` (hidden 2 min → `removeChannel`; visible → rejoin on a new topic `erp-realtime-<n>`, catch-up
  after SUBSCRIBED; old-channel events ignored by a generation number). Events are coalesced per REFETCH (items +
  stock_movements → one reload) in a 1–2 s window with per-burst jitter (`coalesce.js` `jitter`). Local mode's
  storage-event sync follows the same hidden-tab rule (App.jsx). Test seam `window.__erpRealtimeSim = { hideAfterMs, log }`
  (e2e only). `utils/idleCache.js` — big-table cache writes (items, machines, hand-overs, jobs, inward, outward, POs,
  pending, attachments, checklist responses, BOMs, settings) in `requestIdleCallback`; reads flush first, a direct
  write wins, flushed on pagehide. `utils/settingsStamp.js` `decideSettingsReread` + `settingsStore.loadSettingsIfChanged`
  — the catch-up reads `settings.updated_at` first and the ~768 KB row only when it changed (super admin; other roles
  cannot read updated_at under RLS 053 and read the row as before — phase 2 adds a version RPC). `auth/sessionDecisions.js`
  `accountCheckDue` / `rolesUsersReloadDue` — focus / visible re-check at most once per 5 min (refused write: 30 s,
  timer: 5 min), roles + users re-read at most once per 5 min.
  **Watcher round 1 (2026-12-17):** every visible 5-min timer tick re-checks the account (never skipped after a login /
  focus check); a tick missed while hidden makes the next focus / visible check at once → a deactivated user is signed
  out within 5 minutes (scenario simulation test). Pull-to-refresh (#700 `registerRefresher`) runs the catch-up at once
  (`pullRefreshCatchUp` → `{ immediate: true }`, no jitter, no 60 s gap). Every channel join (the rejoin after the
  hidden-tab leave included) sets the Live pill to "connecting". `isExpectedRealtimeRejoin()` (`realtime/scale.js` §4) is
  true from the hidden-tab leave until the rejoin is SUBSCRIBED — #698's self-heal reporter uses it to send a breadcrumb,
  not a `realtime_reconnect` event. Settings catch-up (`settingsStamp.settingsCatchUp`): an unchanged / failed
  `updated_at` probe starts no read and does not count as the newest refresh. The first settings read of a page load is
  cached at once (later ones when idle). Tests `tests/scale200Phase1.test.mjs`,
  e2e `tests/e2e/hidden-tab-catchup.mjs` (390 / 1366 / 1920 × admin + staff). Load model `tests/load/run.mjs --client`.
* **Local mode:** every store also works on localStorage when Supabase is off (`config/env.js` `isSupabaseEnabled`).
* **Dates are IST** (`stores/localDate.js`, `utils/vendorOnTime.js:20`).
* **Keyboard access for clickable rows / cards** (2026-12-07): the Item Master row, Order Pipeline PO search row,
  old Purchase row, Outward BOM card (and its compact Machine Tracker row), Vendor card, the Item / Vendor import
  drop zones and the WhatsApp photo carry `role="button"`, `tabIndex`, and Enter / Space that re-fire the same
  `onClick` (ignored when the key comes from a button inside). Focus ring = the global `:focus-visible` outline.
  Pinned by `tests/e2e/keyboard-rows-cards.mjs`.
* **ERP screens are English only** (`tests/englishOnlyUi.test.mjs`).
* **Big readable UI + save button states** (2026-12-10, owner idea #4 approved 17:46). `shared/ui/primitives.jsx`:
  every `Btn` is at least 40 px tall on desktop and 44 px on a phone (≤768 px), text 14 px (compact `xs` 32 px desktop);
  `Btn busy` shows a spinner + "Saving…" (or `busyLabel`) and is disabled; `Btn done` (any value; each change to a new
  truthy value) shows "Saved ✓" for 1.2 s (`SAVED_MS`, `useSavedFlash`, `savedFlashStep`), then the normal label; the
  action's own words stay in the button's name. `SaveLabel` is the same label for an existing save `<button>`. They only
  read flags the screen already keeps. Wired: Item Master Save Item / Save Changes (`AddItemModal` `saving`, mirror of
  `savingRef`), Submit Inward (`submitting`; "Saved ✓" on the existing success toast), Order Pipeline Receive goods
  ("Receiving…"), Vendor Add / Save Changes (`savingVendor`), Settings Save Checklist and Employee Save; Settings
  Save Changes / Save modules (`SaveMorph`) gained the same spinner. The New / Edit PO save has no in-flight flag and is
  unchanged. The disabled primary button is solid grey with slate text (was dark red on faded blue). Text floor
  (`shared/ui/consistency.css` "BIG UI v1"): labels never under 12 px, table data and paragraphs 13 px desktop / 14 px
  phone, on every page except Machine Tracker (locked). Phone header actions wrap when there are 3+ (Item Master
  "+ Add Item" no longer cuts to "Add It" at 428–520 px). Pinned by `tests/btnStates.test.mjs`, `tests/e2e/big-ui.mjs` (§22 #84).
* **WCAG AA contrast, light + dark (2026-12-16, `feat/erp-contrast-dark`):** look-only, every page except Machine
  Tracker / Pending Jobs / Trial Certificate. Form-field edges use one token `--g-field-line` (`shared/ui/glass.css`;
  light `rgba(20,40,50,.52)`, dark `rgba(255,255,255,.36)`, ≥3:1, SC 1.4.11; was 1.3–1.6:1). Keyboard focus on a field
  now really shows the accent edge (the focus rule had lost to the resting rule on specificity). Primary capsules
  (`--g-cta` + `--g-cta-sheen`, coloured capsules `--g-cap-sheen`) keep white words ≥4.5:1 (were 3.6–4.3:1). Small
  text spots fixed in Item Master chips, User/Role Management, Dashboard Active Machines count, Pending Stock "Can
  Issue Now". Pinned by `tests/contrastTokens.test.mjs`.

---

**Speed guard** (2026-12-17, owner 16:32: "the ERP must never get slower — if a change makes it slow, it must not go to Live"; CI only, no screen): every JS chunk and CSS file of the build has a size budget (`docs/perf/size-budget.json`, size + 8%, at least + 1 KB; CI job `ci` step "Chunk size budget", `scripts/size-budget.mjs`, chunk keys from `scripts/vite-chunk-sizes.mjs`), and Login, Dashboard, Machine Tracker, Item Master and Inward have a time-to-first-usable-screen budget at 390 (4x CPU) and 1366 (`docs/perf/speed-budget.json`, median of 5 cold runs × 1.35, at least + 300 ms; `tests/e2e/page-speed.mjs` in job "e2e perf", which the `e2e` check now needs; frame-time / INP suites stay report-only). Raising a budget needs the owner's yes (logic lock rule e, `scripts/logic-lock.mjs`).

## 1. Dashboard (`modules/dashboard/`)

**Purpose:** a one-screen overview of stock, purchase and production, with links into each module.

* **Dashboard v2** (2026-12-17, owner "1000 times better, easy to read and operate, world class, not complicated"; approved
  preview `notes/dash-preview-v2/Dashboard-v2.html`; layout and look only, every capability below kept). Order: greeting header
  (+ New PO) → today's date + **one plain summary sentence** built from the same numbers ("2 machines made Ready today. 2 are late,
  most in Mechanical, and 1 is on hold. 4 items are low on stock, and 2 POs wait for approval."; late amber, on hold red; the PO
  part only for roles that can open Order Pipeline; `summaryParts` in `dashCounts.js`, `[data-dash-summary]`) → Owner Brief
  (admins; big numbers, a 7-day line for Ready and ₹ received drawn only from real history — `readySeries` / `receivedSeries`,
  never invented, left out when all zero — and today's Ready serials as chips) → Production line (Line first; a track
  Rack → Ready with one node per department in its colour above the columns, filling once on load; a subtle light runs along it,
  paused while the tab is hidden, none under reduced motion / `html.wu-lite`) → Data health → **Production Overview** card
  (Delayed machines · On Hold · Awaiting acceptance · Open pending jobs, "Machines by current stage" chips, In Production /
  Machines Ready tiles, the delayed list) → Critical Stock card (with the Total SKUs / Critical Stock / Pending Materials tiles) and
  Pending PO Approvals card (with Pending Approvals / Pending POs / Open PO Value / In Follow Up) → Materials Blocking and Active
  Machines (Update →) → Recent Movements (table on a laptop, cards on a phone). Phone 390: one stacked column, bottom nav
  untouched. One orchestrated load (sections rise 60 ms apart, numbers count, the line fills) inside 1.5 s, transform + opacity only.
  **One count selector** `modules/dashboard/dashCounts.js` (`dashboardCounts`): every number on the page reads it; fixes the
  contradictions the preview found — the stage chips' "Ready 0" next to "Machines Ready N" (chips left out completed machines),
  stage chips vs the line columns (a parked hand-over is on the Rack, an un-accepted one at the department it goes to), the
  Delayed tile / Owner Brief "Late now" vs the line's late (one late list: the line's), On Hold counting hand-overs of machines
  not on the line, Active machines counting parked / at-Ready machines (now = in production on the line), the Open PO Value tile
  counting cancelled POs and subtotal-only POs as ₹0 (now the Owner Brief's open list), the approvals card comparing status case-
  sensitively. Tests `tests/dashCounts.test.mjs`, guard `tests/e2e/dashboard-v2.mjs` (§22 #99; 390 / 1366 / 1920, admin + staff: every
  section, consistent counts, no overlap / clipped text, Line first, motion ≤ 1.5 s, glow pauses, reduced motion). Look
  `dashboard-v2.css`, sparkline `Spark.jsx`.
* Greeting header + "+ New PO" (opens Order Pipeline) `DashboardPage.jsx:170`.
  The old "WhatsApp Alert" / "Send Report" placeholder buttons (no click action) were removed on 2026-12-06.
  Every Dashboard link is role-aware: a link to a page this role can't open is hidden, and the PO tiles and
  the Pending PO Approvals card show only for roles that can open Order Pipeline. Counts come from
  `modules/dashboard/dashboardStats.js` (Delayed excludes machines on hold / waiting to accept; On Hold counts each
  machine once; Materials Blocking adds up pending qty per item code, rounded with `roundQty`).
* **Owner Brief** card (2026-12-10, owner 17:49 "do the first-priority work yourself"; **Super Admin / Admin only**, same
  gate as the Ready popup and Data health, `utils/readyPopup.js` `isReadyPopupRole`; App passes `ownerBriefUid` only to them).
  `modules/dashboard/OwnerBrief.jsx` (`OwnerBrief`), above the page body (the Production line stays first inside it). Five
  lines, each with a change and a tap target that opens its page: (1) machines made Ready today vs yesterday (exact,
  `readyAtOf`, IST day; opens Machine Tracker "completed"), (2) machines late now (= the "Delayed machines" tile,
  `productionOverview`) + the worst department (most late, tie → largest overrun; opens "active"), (3) Critical / Low stock items
  (status critical + warning; opens Item Master), (4) POs waiting for approval or receipt (not received, not rejected /
  cancelled) with their ₹ total (opens Order Pipeline), (5) ₹ received this week (Mon → today, PO `receivedDate` in IST,
  short receipts by `receivedQty`) vs the SAME days of last week, Mon → today's weekday (2026-12-11, owner 11:47; the sub-line
  says e.g. "Last week ₹10.0K (Mon–Thu)") (opens Order Pipeline). Rejected / cancelled POs are never money (Analytics
  `isCountedPO`). **POs without a price** (2026-12-11, numbers audit 10 #14, display only): lines 4 and 5 and the
  Dashboard "Open PO Value" tile add " · n without price" when some of those POs have no amount (`withoutPriceNote` in
  `shared/format.js`; counts `openPOs().unpriced`, `unpricedReceivedBetween`). Totals are unchanged.
  **One money format** (2026-12-11, PO audit 08 #11): `rupees()` in `shared/format.js` — whole rupees "₹2,879", else 2 decimals
  "₹932.20" — on History & Reports, Order Pipeline cards / receive view and PO detail. **Empty months** (10 #12): Analytics
  "PO Value by Month" (`monthlyPOValueWithGaps`) and Reports "Monthly Purchase Value" (`reportMonthlyPOChart`) show months with no
  PO as 0 (`utils/monthGaps.js`, at most 60 months). Lines 2-4 compare with the value this login last saw yesterday on this device (localStorage
  `erp_owner_brief_snap_<user>`); no such value → "—". Missing data → "—". Hide / Show remembered per login
  (`erp_owner_brief_collapsed_<user>`, try/catch). Phone: one column of 5 rows (≥ 60 px); desktop: one row of 5.
  Pure maths `utils/ownerBrief.js` (`computeOwnerBrief`), tests `tests/ownerBrief.test.mjs`, `tests/e2e/owner-brief.mjs`. Display only.
* **Nine KPI tiles**, each tile opens its page `DashboardPage.jsx:134-142`, `DashboardPage.jsx:186`: Total SKUs, Critical Stock, Pending POs, Open PO Value,
  In Production, Machines Ready, Pending Materials, Pending Approvals, In Follow Up.
  Since 2026-12-11 (owner 11:47) each PO tile counts its own statuses (`dashboardPOCounts` in `dashboardStats.js`): Pending Approvals =
  pending / review / draft ("awaiting approval"), Pending POs = approved / ordered ("approved, not received"). In Production / Machines Ready
  and the Production overview line use one rule (`machineCounts`: Ready = completed or at stage Ready, `isReadyMachine`; in progress = the rest, BOM Issued included).
* **Production overview** tiles `DashboardPage.jsx:230-233`: Delayed machines, On Hold, Awaiting acceptance, Open pending jobs.
* **Actionable lists** `DashboardPage.jsx:289`: (1) Critical stock needing purchase, (2) PO approvals pending, (3) pending materials blocking production,
  (4) machines ready for the next stage. Each has an empty state with a link.
* **Recent stock movements** (live ledger feed from `stock_movements`) `DashboardPage.jsx:516`.
* **Data health** card (show-only, never fixes or blocks; owner approved 5 Dec 2026; **Super Admin / Admin only**, same gate as the
  Ready popup `utils/readyPopup.js` `isReadyPopupRole`): "All good ✓" or "N things to check"; tap opens a sheet with each problem's
  plain-English title, count, up to 5 examples and "Open <page>" (Item Master / Order Pipeline / Machine Tracker). Card
  `shared/components/DataHealthPanel.jsx`, mounted right after the Production line panel `DashboardPage.jsx:184`; computed client-side in `app/App.jsx:805` (`useMemo`, re-runs
  when items / POs / machines / hand-overs / pending jobs / settings change). Rules `utils/dataHealth.js` (`runHealthChecks`; tests
  `tests/dataHealth.test.mjs`). Checks: negative or non-number stock; item codes that differ only in capitals/spaces; items with no
  name or unit; approved/ordered/received PO lines with qty ≤ 0 or no rate; received PO with no received date; two machines with the
  same BOM + serial; a waiting hand-over for a machine that does not exist; a Ready machine with an open pending job; a machine in one
  department for over 3× its target (working time, `handoverLogic.computeElapsedMinutes`; skips On Hold and machines waiting on a
  hand-over). Not checked on purpose: inward rows with unknown item codes (archived items load later, so it would false-alarm).
* **Ready = one number** (owner 2026-12-23 18:22, §22 #123): the "Machines Ready" KPI, the Ready stage chip and the Production line
  Ready column all count finished machines that are NOT dispatched (`utils/readyRule.js` `isReadyNow`); the Ready column's big number
  is that total (the list its tap opens in Machine Tracker), with "N ready today" and "N dispatched" as small lines; the 3D view's poster (`LinePoster.jsx`) Ready plate shows the same
  all-Ready number. "In Production" is unchanged (it already left dispatched machines out; `dashCounts.js` keeps that via `finishedTotal`).
* **Production line today** (`ProductionLinePanel.jsx:141`, only for logins that may open Machine Tracker): Rack → Assembly → Mechanical →
  Electrical → Trial → Ready with counts, On time / Near limit / Late / On hold in words + icons, "Ready today: N",
  department head name under each stage, Hide/Show, "See all in Machine Tracker" (meta row, `data-line-see-all`).
  The "Needs attention" list was removed on 2026-12-09 (owner 11:46 IST: the colours on the line already show late / on hold).
  Tapping a stage opens Machine Tracker on the matching filter. Rules: `productionLine.js`.
  Line view look (2026-12-09, owner "OK KARO DEKHTE HE"): one column per department, the stage button as the column head,
  small machine cards under it (`MachineCard`, up to 4 per column + "+N more"; same `onLine` / `readyList` entries and
  `visibleOnLine` / `tagStatus` helpers as the 3D view): Late amber, On hold red, "To accept" marked, Ready green.
  Tapping a card opens Machine Tracker on the 3D card's filter (on hold → hold, Ready → completed, else active).
  Card slide (2026-12-16, `lineSlide.js`: `stageMapOf` / `diffMoves` / `countDeltas` / `flipDelta`): when a machine moves to the
  next stage from the props (realtime or a local action, no new subscription), its card slides from the old column to the
  new one (FLIP, 420 ms, transform only) and both counts show a "+1" / "−1" chip (`dash-line-delta`, fades after 1.2 s).
  Reduced motion and `html.wu-lite`: no slide, no chip.
  Phone / narrow card (owner 2026-12-09 11:46): one list Rack → Ready of full-width department cards, machine chips
  scroll sideways inside each card. Look only — no new rule.
  Owner 2026-12-09 12:09: Late is amber everywhere in the panel (stage words, legend, folded summary), On hold red.
  Owner 2026-12-09 12:12: the Rack column shows its machines as cards too (`productionLine.js` `rackList`, one entry per
  Rack count, "Rack <slot>" via `utils/rackSlots.js` `slotLabel`); a Rack card opens Machine Tracker on "onRack".
  Dashboard v4 (owner 2026-12-09 18:12 + 18:43 "organise ... never slow", owner yes 2026-12-10 10:06; UI + speed only, same
  data, counts, words, taps, order): laptop — six aligned head tiles (photo + count, then the department name at full width
  so it never truncates, the head's name under it, then the status words; rows line up across columns via CSS subgrid),
  a thin status stripe per tile (On hold red, Late / Near amber, on time green, Rack grey), a slim "No machines" note
  (CSS only) for an empty department, flow arrows between columns, "3 ready in total" sits under Ready's words. Status /
  times never break inside (`wrapParts` / `NiceWrap` keep only a pure time tail like "2 days 4 h" on one line; joins back to
  the same text); free text — On hold reasons, long head names — always shows in full, wrapped, never clipped or clamped
  (watcher 2026-12-10; guarded by `tests/e2e/dashboard-v4-text.mjs` at 1280 / 1366 / 1440 / 390). Line / 3D switch:
  equal halves, CSS-only sliding pill (no `useTabIndicator` layout read). Speed: `LineColumns` + `MachineCard` memoised,
  stable open callback, memoised 3D element (a tap no longer re-renders the scene), the content swap runs after the
  tap's frame is painted (`useAfterPaint`), minute clock aligned to the minute and paused while the tab is hidden
  (`useMinuteNow`). Phone: tidier folded header, Line / 3D switch full width, colour stripe on each department card,
  KPI tiles three-up. KPI tiles and the Data health row right-sized (`dashboard.css` "dashboard-v4" blocks).
* **3D view** of the production line (optional tap, opens on Line by default, not remembered, hidden below 420 px):
  3D rule change (owner 2026-12-09 12:09 IST "2 नंबर वाला कर दो, 1 नंबर वाला कर दो", perf/dashboard-3d-keep-mounted):
  the shantaz-erp-3d rule "dispose everything when switching back to Line" is dropped for this panel. Once opened, the
  3D view stays mounted and Line only hides it (`hidden`, `data-3d-kept`; the render loop stops while hidden), so the
  toggle is instant; the owner accepts the extra phone memory. It is still disposed when the panel folds, the page
  changes, or 3D fails. A hidden (0 px) width never rebuilds the scene (`Line3DView.jsx` size observer).
  real BOM photo cut-outs, info tags, previous/next department `Line3DView.jsx:165-167`, "Open in Machine Tracker" `:412`.
  Device check before three.js loads (`gpuCheck.js`: WebGL, failIfMajorPerformanceCaveat, deviceMemory /
  hardwareConcurrency) → full, safe (DPR 1, no shadows / env map / blur; only for a software / blocklisted GPU,
  so 4 GB laptops and tablets keep the full scene) or Line with an English note; no first frame within 8 s
  AFTER the photos and three.js have downloaded, or WebGL context lost → back to Line with a note
  (`tests/dashboard3dSafe.test.mjs`, `tests/dashboard3dQuality.test.mjs`). Late words: Delayed list and
  Production Line say "Late by 3h", same as the Machine Tracker card (`tests/lateByWording.test.mjs`).
  3D skill note (perf/dashboard-3d-toggle, 2026-12-09): "dispose everything when switching back to Line" now means
  everything EXCEPT one reused WebGL renderer (`line3d.js` `takeRenderer`): the scene, its geometries, materials,
  textures, listeners and render loop are still disposed on every switch, but the one renderer (its WebGL context,
  compiled shader programs and PMREM environment texture) is kept and its canvas re-attached, which keeps the
  Line ↔ 3D toggle fast. It is disposed and re-created when the WebGL context was lost or the device check mode
  (safe / full) or phone budget changes. A phone width-bucket change after the scene is built only re-fits the stage.

**Data flow:** reads items, POs, follow-ups, pendingLog, machineLog, handovers and stock_movements. Writes nothing.

---

## 2. Item Master (`modules/item-master/`, page id `inventory`)

**Purpose:** the list of all items with stock, minimum, status, rates, vendor and location.

* **Item table/cards** (`InventoryPage`, `InventoryPage.jsx`) with search by code, name, vendor and **location** `:591`, category filter `:881`,
  sortable columns incl. Location `:731`, Clear filters `:897`.
* **Nickname + Admin Export sheet / Import sheet** (2027-01-01, owner 15:16–15:37 "अब Implementation शुरू करो। पहले सिर्फ TRIAL में पूरा सिस्टम बनाओ"; migration 122):
  every item may have a **Nickname** (`items.nickname`, the name the company uses; unique case / space-insensitive via index
  `items_nickname_norm_key`; `items.id` / `items.code` stay the stable ids, so a nickname rename never breaks history / BOM / PO).
  Item Master header (Super Admin / Admin only, never a store login — `isItemSheetAdmin` + `itemMasterTransferAllowed`): **Export sheet**
  (`ItemSheetExportDialog`, `ItemSheetIO.jsx`): tick any columns (Nickname always first), existing items with data or a blank template,
  all items or only the table's rows, **saved templates** (this browser). A data export carries a hidden `_erp_export` sheet (stock at
  export) for the stale-file guard. **Import sheet** (`ItemSheetImportWizard`): .xlsx / .xls / .csv, first sheet, header row auto-found
  and changeable, fuzzy auto-mapping the admin must see, change and **confirm** every time, match key Nickname (Item Name / Code shown
  "coming later"); preview **New · Update · Errors · Warnings · No change** with old → new per field, virtualized list (5000 rows),
  inline **Edit** / **Skip row** / **Mark as same** (near-duplicates like "SS Bolt 10" vs "ss bolt-10" and items with the same name but no
  nickname yet warn in yellow), duplicates in the file = every occurrence an error, **Download problem rows**; stale warning when the
  stock changed after the file was exported. Rules (`itemSheetIO.js` `buildImportPlan`): new nickname → new item (empty stock → 0, empty
  unit blank, code = the file's Code else the nickname — never invented); existing item: only mapped non-empty cells that differ change,
  an empty cell never changes anything, a Code never changes an existing item's code. Apply = `handleApplyItemImport`
  (`importHandlers.js`, created in `InventoryPage`; work in lazy `importApply.js`): Supabase `item_import_stage` (2000-row chunks, retry-safe) + `item_import_commit` (ONE transaction,
  compare-and-set on stock, item_history + stock_movements "Opening stock" / "Stock correction (import)", audit `stock_import_correction`
  + `item_import_applied`); local mode `applyPlanLocal`. **Undo import** within 24 hours (`handleUndoItemImport`, `item_import_undo`):
  restores every previous value exactly, archives (never deletes) items the import created, refuses and changes nothing when an item
  changed after the import; audit `item_import_undone`. Recent imports list: `handleListItemImports`. Since 18:11 the old **Export** and
  **Import Items** are folded into the one Export / Import (next entry). Search also matches the nickname; the item popup shows it. Tests: `tests/itemSheetIO.test.mjs`,
  `tests/db/122_item_nickname_import_tests.sql`, `tests/e2e/item-sheet-io.mjs`.
* **Import: nothing guessed — "No code yet" / "Uncategorised"** (2027-01-02, owner 16:27 / 16:36 "अरे कोड अभी कंपलसरी नहीं है, ऐसा
  कर दो यार, क्योंकि कोड मैं बाद में बना लूंगा या इंपोर्ट भी कर लूंगा मेरी मर्जी हुई तो", 16:46 audit "जहाँ पे भी इन फ्यूचर कुछ गलती हो
  सके … वो सब ठीक करो"): a new item from a file without a Code (or an empty Code cell) gets an internal placeholder code `NC-` + 10
  characters (`src/utils/itemCode.js`: `isPlaceholderCode`, `displayItemCode`, `newPlaceholderCode`; items.code stays NOT NULL UNIQUE),
  shown as **No code yet** in the Item Master list, the item popup and the item form, and written as an empty Code cell in every
  export — never the nickname. No Category → **Uncategorised** (never "Mechanical"); no Item Name → the nickname is stored as the name
  (items.name is NOT NULL); a blank unit stays blank. The preview says it plainly (`newItemDefaultsLine`: "335 new items — no Code in
  file: they will show "No code yet"; no Category: "Uncategorised""). Filling later: a later import WITH Code / Item Name / Category,
  matched by nickname, fills them (Code: No code yet → X; a placeholder is the ONLY code an import may replace — migration 126
  `item_import_commit` / `item_import_undo`, undo puts the placeholder back), or Item Master → Edit → type the code (the field starts
  empty for a placeholder and may stay empty; the same BOM / pending / open-PO code lock as any code edit). Audit fixes in the same
  flow: HSN / Type / Reorder Qty headers are never auto-mapped to Code / Category / Reorder Level; two columns that look like the same
  field are named in **Columns look right?** ("Two columns look like Stock: … is used, … is ignored", `mappingConflicts`); re-importing
  an exported file changes nothing (text compared with spaces collapsed, numbers at 3 decimals); a CSV is read as text
  (`sheetReadOptions`) so "007" keeps its zeros; a fractional stock for a Nos item is an error; the Old format import no longer makes a
  code from the name and no longer guesses Nos / Mechanical (`handleBulkAddItems`, `ITEM_IMPORT_DEFAULTS`). Tests:
  `tests/itemSheetIO.test.mjs`, `tests/itemImport.test.mjs`, `tests/db/126_item_import_no_guess_tests.sql`, `tests/e2e/item-sheet-io.mjs`
  rounds (10).
* **Import: near-duplicate choice** (2027-01-02, owner 11:46 "ha aapki vaja sahi he is se duplicate item nai banegi sahi he esa yello
  nisan or option aayega toh vo kar sakte ho aap kam"): in the import preview (`ItemSheetImportWizard`, `ItemSheetIO.jsx`) a row whose
  nickname is not in the ERP but loosely matches an existing item's nickname (same letters ignoring case, spaces, punctuation — "ss
  bolt-10" ~ "SS Bolt 10"; "Wire 2.5" ≠ "Wire 25"), or matches the name of an item that has no nickname yet, gets a **yellow mark**
  "Looks like existing item <name (code)> — add to it?" and a two-option choice on the row: **Add to existing item** (pre-selected) /
  **Create new item**. Add = the normal update of that item (only mapped non-empty cells that differ; the ERP's nickname spelling is kept
  when the item already has one, written when it has none); Create new = a new item with the typed nickname, **disabled with the reason**
  when that exact normalised nickname is taken (e.g. by an archived item). Bulk **Add all to existing** / **Create all new** above the
  list. Two file rows onto one item → the second needs fixing (choose Create new or skip). Rules: `itemSheetIO.js` `buildImportPlan`
  (`nearChoice`, `row.near`), `bulkNearChoice`, `nearDuplicateLabel`. Apply stays all-or-nothing with the 24-hour undo; no migration (the
  chosen item goes through the existing update-by-`item_id` path of `item_import_commit`). A same-name item that already has a different
  nickname keeps the old yellow warning + **Mark as same**. Trial only (the Live build keeps the sheet held, `isLiveSheetHold`). Tests:
  `tests/itemSheetIO.test.mjs` (near-duplicate choice ×3), `tests/e2e/item-sheet-io.mjs` round (9).
* **ONE Export + ONE Import in the Item Master header** (2027-01-01, owner 18:08 "complicated lag raha he thoda", 18:11 "2 imprt ke
  button or 2 export ke kam hi nai he na ek import or ek export vese hi hona chahie na"): the header shows exactly one **Export** and one
  **Import** (`InventoryPage.jsx`), same gates as before. **Export** (`itemMasterTransferAllowed`): Super Admin / Admin open the Export
  dialog (`ItemSheetExportDialog`): preset choices **Stock**, **Minimum stock**, **Full item list** (= the old Export file, unchanged:
  same columns, table rows, `item-master-<date>.xlsx`; `fullItemListRows`), **Blank template**, saved templates, and a folded
  **Choose columns** (custom columns, data or blank, Save template = the former Export sheet); one primary **Download Excel**; "Only the N
  items shown in the table" when filtered. Every other login (e.g. Purchase Manager) keeps the old one-tap Export unchanged.
  **Import** (`itemSheetAllowed` or `inventory.add` + `itemMasterTransferAllowed`): Admin opens the sheet import (`ItemSheetImportWizard`):
  choose file → header row + mapping auto-detected → ONE compact check **Columns look right?** (file column → ERP field) with **Yes,
  continue** (counts as the admin's mapping confirmation) or **Change** (full mapping editor with header row, Match by and **I have
  checked this mapping**) → **Check and save**: plain line "150 new · 20 will change · 3 need fixing", problem rows pinned on top with
  inline **Fix** / **Skip**, Show filter, one primary **Save N changes**; Undo stays. **Old format import** link in the Import dialog
  opens the old **Import Items** (`ItemImportModal`, `handleBulkAddItems`) unchanged; a non-admin login with item add opens Import
  Items directly. Helpers: `EXPORT_PRESETS`, `exportPresetsFor`, `mappingSummary`, `importSummaryLine`, `pinProblemRows`
  (`itemSheetIO.js`). Tests: `tests/itemOneImportExport.test.mjs`, `tests/storeNoItemExport.test.mjs`, `tests/e2e/item-sheet-io.mjs`,
  `tests/e2e/store-audit.mjs`, `tests/e2e/role-visibility.mjs` (`items.import` now matches "Import").
* **Metric cards** `:772-790`: Total SKUs, **Critical**, **Low Stock**, Safe, **Idle stock**.
* **Idle stock** (show-only, never blocks anything; owner approved 5 Dec 2026): an item with stock > 0 and **no inward or outward
  movement for 90+ days** (never moved → counted from its created date, `items.created_at`). Rule in `utils/idleStock.js`
  (`idleStatus`, `lastMovementByCode`, `idleSummary`; tests `tests/idleStock.test.mjs`); movement = App's `inwardLog` + `outwardLog`
  (no extra query). Grey chip **"No movement 90d+"** on the row and phone card (`InventoryPage.jsx:363`); **Idle stock** card shows
  the count and value (stock × last purchase rate, else default rate; "—" when no rate) and taps to filter (`:782`); **Idle** filter chip too (`:872`).
* **Quick Add Stock / Remove Stock** per row `:402`, `:408` (needs `inventory.adjust`); Edit `:414`; More (opens detail) `:420`.
* **Add Item** (`AddItemModal.jsx`, `handleSave` `:186`; page `handleAddItem` `InventoryPage.jsx:642`): code, name, category, unit,
  opening stock, **minimum stock**, **Storage Location** (e.g. "Rack M-2, Bin 4") `AddItemModal.jsx:335`, purchase rate, GST rate,
  vendor, **critical item flag** + how it is checked at outward (checkbox or serial numbers; migration 026), check points, photo/drawing upload `:642`.
* **Item media** (photo + drawing; migrations 016/017, bucket `item-media`): in Add/Edit item, tap **Purchase / Vendor / Media
  details ▼ Show** (`AddItemModal.jsx:440`) → **Item Media (optional)** `:645`: **Item Photo** upload
  (`onPickPhoto` `:95`, images, shrunk to ≤ 2000 px) and a separate **Design / Drawing** upload (`onPickDesign` `:106`, image or PDF),
  both via `uploadItemMedia` (`utils/storage.js`; local mode stores a data URL). Item detail shows the photo (tap opens it) and a
  **View Design** link (`ItemDetailModal.jsx:120`, `:135`). Guarded by `tests/itemMedia.test.mjs` + `tests/e2e/item-media.mjs`.
  The "Purchase / Vendor / Media details" section is **open by default** in Add and Edit (▲ Hide folds it); on a phone the
  two media cards stack so Upload / Remove stay inside them (e2e `ui-polish-phone.mjs`).
* **Vendor 1st / 2nd / 3rd preference per item** (since 8e3687c, 2026-05-28; restored to view 2026-12-07): in Add/Edit Item,
  "Linked Vendors · 1st / 2nd / 3rd Preference" links any number of Vendor Master vendors, each with a preference select
  **1st Preference (Preferred) / 2nd Preference (Approved) / 3rd Preference (Backup)** (`AddItemModal.jsx`, `addVendorLink`,
  `changeRole`; first vendor added = 1st, later ones = 2nd). Saved per item in `items.vendor_links` jsonb (migration 002) as
  `{vendorId, vendorName, role}`; the item's main vendor = the 1st preference. The picker sits in the "Purchase / Vendor /
  Media details" section (collapsed by `6053f14`, 2026-10-30, which is why the ranking looked gone; open by default again).
  Rank names + order: `utils/vendorPreference.js`. Used by: item popup "Linked Vendors" sorted 1st→3rd; Low Stock card and
  Create PO (pre-selects 1st, else 2nd, else 3rd; vendor cards 1st→3rd with rank badge); "+ New PO" vendor list for the
  picked item 1st→3rd; Create Vendor PO wizard and the PO "Low Stock for {vendor}" picker (1st preference only, Rule 1 of
  a04ecce); Inward pre-fill (1st, else 2nd, else 3rd — `inward/inwardVendor.js`; owner yes 2026-12-09 12:09 IST,
  intentionally replaces the 7 Dec "blank when no 1st" rule of 190632c);
  Item Master Vendor column, History "Preferred Vendor". Guards: `tests/vendorPreference.test.mjs`,
  `tests/e2e/vendor-preference.mjs`, regression strings/handlers. **Never hide or remove it without the owner's yes.**
* **Edit item** (`handleSaveEdit` `InventoryPage.jsx:694` → `handleUpdateItemRow` `handlers.js:44`): rename, change category, min, vendor, rates.
  Editing **never changes stock** (`stores/itemsStore.js:359`; DB trigger `items_stock_guard`, migration 074).
* **Item detail** (`ItemDetailModal.jsx`): stock bar, value, history of every movement, **price history** (`shared/components/PriceHistory.jsx`),
  Add/Remove stock with a confirm step (`handleAdjust` `ItemDetailModal.jsx:75`, Confirm `ItemDetailModal.jsx:304`), Edit `ItemDetailModal.jsx:786`, Archive `ItemDetailModal.jsx:787`.
* **Archive item** (named confirm modal "Archive item", no typing) `InventoryPage.jsx:1055`; `handleDeleteRequest` `:666`, `handleConfirmDelete` `:674`
  → `handleDeleteItemRow` `handlers.js:77` (archives, never deletes). **Restore** from the Archived section → `handleRestoreItemRow` `:94`.
* **Import Items from Excel** (`ItemImportModal.jsx`, `handleImport` `:68`) → `handleBulkAddItems` `handlers.js:158` (new + update, failures listed).
  Same item = same name after trim, case and repeated spaces are ignored (`itemImport.js` `normItemName`); a row repeated
  inside one sheet shows "Repeated — skipped" and is never imported. While an import runs both Import buttons show
  "Importing…" and are disabled, so it cannot run twice (2026-12-10).
* **Export** the table as it is filtered/sorted to Excel `InventoryPage.jsx:743`.
* **Price changes report** (purchase/admin roles: `pipeline.approve`) `:741`, `PriceChangesSheet.jsx`: the biggest rate rises/falls over a period, tap opens the item.
* **Default purchase rate**: "Save as Default Rate" in the PO wizard → `handleSetItemDefaultRate` `handlers.js:117`; the next PO line auto-fills it.
* **Clear Demo Data** (Trial and Live, Super Admin / Admin only via `canClearDemoData={isAdminUser(currentUser)}` + `inventory.delete`) `InventoryPage.jsx:759` (typed ARCHIVE confirm `:286`), `ClearDemoDataModal` `:175`: archives (restorable, never deletes) demo items and BOMs together; BOMs box starts unticked; already-archived rows are skipped.
* `handleCreateItemRow` `handlers.js:14` (create), `handleInventoryCorrection` `handlers.js:257` (Super Admin correction, see §21; wired to the **Correct stock** button in the item detail, `ItemDetailModal.jsx:793` → `handleCorrect` `ItemDetailModal.jsx:85`).

**Business rules:** status is computed from stock and minimum (`shared/format.js:21` `recomputeStatus`):
stock ≤ 0 → **critical**; stock ≤ min and below 15 % of min → **critical**; stock ≤ min → **warning ("Low")**; otherwise **safe**.
**Data flow:** items feed Outward/BOM issue, Pending Stock, Order Pipeline (Low Stock column), Dashboard, Analytics, AI Assistant, Reports.

---

## 3. Inward (`modules/inward/`)

**Purpose:** receive goods into the store by hand (goods receipt), outside a PO.

* Entry form: item, quantity, vendor, notes / invoice number (`InwardPage`, `InwardPage.jsx:29`, `handleSubmit` `:67`), Clear `:274`.
* **Remembers the vendor** (2026-12-05): after a save only item, qty and notes clear; the vendor stays for the next line until changed
  (Clear still clears all). Choosing an item while the vendor is empty pre-fills its vendor by preference (`inward/inwardVendor.js`:
  `vendorLinks` 1st Preferred → 2nd Approved → 3rd Backup → `vendorId` → legacy `item.vendor`; 2026-12-07).
  Tests `tests/rememberLastChoice.test.mjs`, `tests/vendorPreference.test.mjs`.
* Inward log list `InwardPage.jsx:286` and **Export Log** `InwardPage.jsx:125`.
* Saves the stock (`handleUpdateStock`) and the log row (`handleAddInward`, `inward/handlers.js`; was the inline `onAddInward` in App.jsx until 2026-12-17).
  The log-row save is retried 3 times and duplicate-safe (`saveWithRetry` + `idempotentSave`, same as Outward; a retry adopts a row an earlier
  try wrote, found by an id above the one read before the first try: `latestInwardId` / `findInwardRowAfter`, data-safety hunt #4, 2026-12-17).
* **Automatic fulfilment of Pending Stock on inward** → `handleInwardComplete` `inward/handlers.js:14`: open shortfalls for that item are
  filled from the new stock in `pendingLog` order, i.e. **newest issue first** (`handleInwardComplete` walks `pendingLog`, which is
  newest first, see §6); with Supabase this is one transaction (RPC `fulfil_pending_on_inward`, migration 074; the RPC applies the
  client's list in id order but does not choose which rows are filled).
  When an issue's last shortfall is filled the machine gets "All materials issued".
* **Admin Undo of a wrong entry** (2026-12-05, owner approved): see §21 row "Undo entry". Inward log rows show "Undo" for
  super_admin / Admin (with `inventory.adjust`) → `handleUndoStockEntry` `inward/handlers.js:102`.
  **Cross-device guard** (2026-12-07, data safety C-1): right before moving stock the undo markers are read fresh from
  `audit_log` (`fetchRecentAuditByTypeChecked`); undone on another device → "Already undone by X at T", a failed read → refused.
* Permission `inward.submit`.
* **Entry safety** (2026-12-07, stress run E): a burst of Submit clicks books once (`shared/inFlightLock.js`); max 1,000,000 per entry
  and whole numbers for "Nos" items (`shared/qtyRules.js`); a vendor typed but not picked shows "Pick a vendor from the list or add a
  new one" (an exact name is picked as you type); the half-filled form survives a refresh, per user, a day at most
  (`inward/inwardDraft.js`, "Restored your unsaved entry from earlier"). Errors use the red-box + shake (`flagField`).
  Tests `tests/stressFixes.test.mjs`, `tests/e2e/stress-fixes.mjs`.
* **Auto-fill safety** (2026-12-07, bug hunt; same rules, no new behaviour): decimal fills are rounded (0.7 into 0.4 + 0.3 closes
  both lines, no ghost 0.00000000000000006 left); two lines of one machine with the same item code each reduce only their own row;
  a network error from `fulfil_pending_on_inward` is the red "Not saved" toast. Tests `tests/inwardPendingHunt.test.mjs`.

---

## 4. Outward and BOM issue (`modules/outward/`, also embedded at the top of Machine Tracker)

**Purpose:** take material out of the store, either by BOM for a machine or manually.

* **BOM cards** `OutwardPage.jsx:884` with a ⋮ menu `:909`: Open BOM (Issue) `:926`, Edit BOM `:933`, Duplicate BOM `:937`, Archive BOM `:969`,
  "Check points for this BOM" `:753`. Create new BOM dialog `:689` (BOM key, model name, lines, durations, photo, checklist slots).
* **BOM issue** (`handleBOMIssue` `:186`): issue a whole BOM for N units; choose destination **Rack** or **Direct Production**
  (`bom/BOMDrawer.jsx:1632`). Creates the machine first (`handleCreateMachineFirst` `OutwardPage.jsx:168` → `handleCreateMachine` `handlers.js:194`),
  then moves stock (`handleAddOutward` `handlers.js:18`). If a later stock move fails the machine is removed again
  (`handleAbortMachineCreate` `handlers.js:310`).
  Since 2026-12-07 (guard, hunt finding 1) the outward_log save is awaited and retried 3 times; when it still fails the drawer stays
  open with a red **"Not saved — retry"** (`bom/OutwardSaveGuard.jsx`) whose Retry re-sends only the outward row; every retry first looks the row up (issue_id + ref + type) and adopts it, so a lost reply never double-inserts. A rack unit the
  operator picked that was just taken is refused ("This rack unit was just taken — pick another", finding 9) — never swapped.
* **Shortfall → Pending Stock**: lines without enough stock become Pending Stock rows (no stock moves for them).
  Since 2026-12-07 (owner) this applies only to a non-serial issue. A machine issue (Rack, Fill Rack or **Direct Production**, also with a full rack)
  is never blocked by short parts: the shortfall becomes the same "Part not issued at BOM Outward" pending job (Stores, owed;
  `shortToPending` in `BOMDrawer.jsx`, `raiseNotIssuedJobs`) and NO Pending Stock row, so nothing is counted twice. It shows as
  "Missing: <part> × qty" on the rack face and the production card and is received later via Part received
  (e2e `tests/e2e/direct-production-rack-full.mjs`, `tests/e2e/fill-rack-pending-item.mjs`).
  Since 2026-12-11 (owner 11:47, item 8) a rack issue where a part that IS on the shelf was typed as 0 first shows
  "N parts are set to 0" listing them (`bom/RackZeroWarn.jsx`, gate `rackZeroGate` in `bom/rackZeroLines.js`, run right
  before any stock moves): **Go back and fix** or **Issue anyway** (then the flow above, unchanged).
* **Issue aborted** (`handleAbortMachineCreate`): rack machine → `rack_remove_machine`; Direct production (or refused) → put
  on hold "ask Super Admin to delete <serial>" (`abortMachine.js`); local state changes only after the database confirms.
  BOM rollback names any part that was NOT returned to stock.
* **"Not issued" parts → pending jobs owed by Stores** (`raiseNotIssuedJobs` `handlers.js:114`): a part the operator did not issue
  (with a reason) becomes a pending job of kind *owed* on the machine. The machine can move through departments but **cannot become Ready** until it is received.
* **Critical items at issue**: a critical item needs a tick or serial numbers at outward (migration 026, 056).
* **Pending Stock banner** linking to Pending Stock `OutwardPage.jsx:1083`.
* **Manual Outward** `OutwardPage.jsx:1101` (`handleManualSubmit` `OutwardPage.jsx:225`): item, qty, department/machine, notes, Issue Stock `:1179`.
  Draft (2026-12-11, audit 07-6): the half-filled form survives a refresh, per user, a day at most, the department alone is not a
  draft (`outward/outwardDraft.js`, "Restored your unsaved entry from earlier"); removed after Issue Stock or Clear; nothing is issued
  from a draft. Speed (perf WP8): the BOM editor parts (`BOMDrawer`, Paste from Excel, line check points, checklist slots) load from
  their own chunk after the page draws (`outward/lazyBom.jsx`); Order Pipeline's PO wizard likewise (`order-pipeline/lazyPOModal.jsx`).
  Test `tests/outwardPipelineFirstOpen.test.mjs`.
  The department/machine stays selected after each issue (2026-12-05); only item, qty and notes clear.
  2026-12-07: a burst of Issue Stock clicks issues once and the stock is re-checked inside the lock; max 1,000,000 and whole numbers for Nos.
* **BOM issue safety** (2026-12-07): a burst of Rack / Direct Production clicks commits once (`BOMDrawer` sync lock) and the serial is checked
  again right before the machine is created (`outward/issueGuards.js` via `handleCreateMachineFirst`). A negative / decimal-Nos issue
  quantity shows an inline error under the box (it used to become 0 silently). Phone Back asks "Discard this entry?" in-page.
* **Outward history** list `OutwardPage.jsx:1189`. Manual rows have an admin **Undo** (same handler as Inward, `handleUndoStockEntry`).
* `handleRemoveRackMachine` `handlers.js:383`: Remove from rack returns that machine's issued materials to stock (only while still on the rack).
* Permissions: `outward.bom`, `outward.manual`, `outward.editBOM`, `outward.delete`.
* **Store Manager BOM issue in Supabase mode** (migration 089, owner 2026-12-11 10:36): a holder of `outward.bom` sees the machines he
  created (`created_by` is now stamped by the DB, trigger `machine_log_stamp_creator`) and, with no departments (store keeper), the sets in
  'BOM Issued' (policy `machine_select_bom_issuer`), so `createMachine`'s INSERT … RETURNING no longer fails with "Machine not saved".
  The serial rule of `activeSerialClash` is also enforced by the database (`machine_log_serial_guard`, same BOM + same serial refused,
  active or Ready) for every role, so it is no longer blind for a user who cannot see every machine. Test `tests/db/087_089_db_security_tests.sql`.

---

## 5. BOM (`modules/bom/`, opened from Outward and Machine Tracker)

**Purpose:** the bill of materials for each machine model, plus its targets, photo and checklists.

* **BOM drawer** (`BOMDrawer.jsx`): lines with item search, quantities, **critical items** section `:918`, **BOM cost panel** (`BomCostPanel.jsx`)
  (component rates from the last received PO / default rate) `BOMDrawer.jsx:814`, `utils/bomCost.js`, check points `BOMDrawer.jsx:1032`, Checklist `BOMDrawer.jsx:1136`, Discard Changes `BOMDrawer.jsx:1203`.
* **Paste from Excel** (`BOMPasteLines.jsx:54`, `utils/bomPaste.js`).
* **Department target durations per BOM** (`bomDurations.js`, migration 041); **BOM photo** upload (`BomFields.jsx:40`, migration 061).
* **Per-line check points** (`BomLineCheckPointsModal.jsx`, migration 037).
* **BOM checklists** per department × stage: make a list, add/edit/move/remove points, Copy to another slot (`BomChecklistsPanel.jsx:202-246`)
  → `handleSaveBomChecklist` `handlers.js:261` (an emptied list is switched off, never deleted).
* Create `handleCreateBOM` `:29`, edit `handleUpdateBOM` `:21`, **Duplicate** `handleDuplicateBOM` `:69` ("-COPY", new colour),
  **Rename** `handleRenameBOM` `:203`, **Safe archive** `handleDeleteBOM` `:125` with `computeBOMDeletionInfo` `:115`
  (shows what uses it; rack machines are cleared through `handleRemoveRackMachine` `:16`), **Restore** `handleRestoreBOM` `:182`.
* **Dropped-line message** (owner 2026-12-09): Create BOM names every line with no valid quantity that the save drops, in the
  "BOM Created" toast (`bomDroppedLines.js`, used by `OutwardPage.jsx` `createBOM`); the saved lines are unchanged.
* **Pick list** (2026-12-11, idea 6; READ-ONLY): "Pick list" button in the BOM drawer header (Outward BOM issue and the same drawer
  embedded in Machine Tracker) opens `BomPickList` (`BomPickList.jsx`, button `BomPickListButton`): each part with its item photo,
  code, name, qty (BOM qty × units) and storage location, sorted by rack → place → code (`buildPickList` / `splitLocation` /
  `groupByRack` in `bom/pickList.js`; no-location parts last). Big rows, tap to tick (local state only, never saved); browser Print
  prints only the list with tick boxes (`bomPickList.css`). Never changes stock, the BOM or the issue (`tests/bomPickList.test.mjs`,
  `tests/e2e/bom-pick-list.mjs`).
* Physical rack layout per BOM family (M/R tiers, slots, pairs; `utils/rackSlots.js:27`).
* **Trial certificate form** per BOM (2026-12-07): Details → dropdown Standard (default) / SRM (`TrialCertFormField`, `BomFields.jsx`);
  stored as `trialCertForm` in `bom_definitions.dept_durations._trialCertForm` (`stores/bomsStore.js`, no migration); copied by Duplicate.
  Since 2026-12-14 the dropdown sits in step 6 "Trial report" (moved from Details, same field, still saved with Save BOM).
* **BOM edit tabs** (owner 2026-12-14 14:04): a sticky tab bar on top of BOM edit — Details · Parts · Department times · Checklists ·
  Photo · Trial report · Linked machines (`BomEditTabs`, `bom/BomTrialReport.jsx`, `[data-bom-edit-tab]`). A tab scrolls to its
  numbered step (1–7); every step stays on the page, nothing is hidden or removed.
  **Since owner 2026-12-14 17:47 ("पर्टिकुलर जिसके डिटेल पे क्लिक किया तो उसके डिटेल का ही") REAL tabs** (`bom/BomEditTabs.jsx`,
  re-exported by `BomTrialReport.jsx`): a tab shows ONLY its step; the other steps stay mounted and are hidden by CSS
  (`.org-bom-edit[data-bom-tab]`), so nothing typed is lost and Save BOM saves the same data. ARIA tablist/tab/tabpanel,
  ← → Home End; tab kept while the drawer is open (`editTab` in `BOMDrawer.jsx`); phone: the bar scrolls sideways (44 px tabs).
  A Save error of another tab (BOM key → Details, department times → Department times) opens that tab and shows above Save BOM with
  "Open <tab>" (`BomTabError`). Every control is still reachable, under its tab (role-visibility opens "Trial report" for the form choice).
* **Trial report — easy mode** (owner 2026-12-14 17:47): one big ON/OFF switch per section, names renamed by tapping them
  ("Tap to rename"), single fields / speeds / ↑ ↓ folded under "Customise fields", "+ Add field" opens a tiny form, and a live
  "Certificate preview" (`TrialCertPreview`, model `bom/trialPreviewModel.js` → `trialPreviewModel`) beside the builder on a laptop
  and above it on a phone; hidden sections are listed under the preview. Same template and save as below.
* **Trial report — 3 steps, one Save** (owner 2026-12-15 23:20, item 7): `BomTrialReportStep` shows three numbered steps
  ("Choose which checks show", "Add a field", "Preview") and ONE "Save trial report" (was a long paragraph + two Save buttons calling the
  same `save`). Same `handleSaveBomTrialTemplate`, same template; with no change, Save says "No changes to save yet" and saves nothing.
* **Checklists tab — easier** (owner 2026-12-14 17:47): `BomChecklistsPanel` shows per department "n/2 lists made", and names the two
  lists by when workers tick them — "When accepting" (Before receive) and "When sending" (Before transfer); an empty list says what to
  type and tap; ↑ ↓ reorder also on a phone (own row of 44 px buttons).
* **Trial report builder per BOM** (owner 2026-12-14 14:04 / 14:07: "कस्टमाइज मैं अपने BOM से ही कर सकूँ ट्रायल रिपोर्ट"): step 6
  "Trial report" (`BomTrialReportStep`) lists every section of the Standard Trial Certificate (Details, Khakhra Mode with Speed 1/2/3,
  Bhakhri Mode, Check Points, Electrical Load, Sign-off) with an ON/OFF switch per section, per field and per speed, a rename box for
  every label, ↑ ↓ to reorder inside a section and "+ Add field" (text / number / tick / from–to, optional unit) in any section; custom
  fields can be removed, standard ones only switched off. The main signer "Machine Set and Trial By" is always on (owner rule 50).
  "Reset to full form", "Save trial report" → `handleSaveBomTrialTemplate` (`bom/trialTemplateHandlers.js`; outward.editBOM). Default
  (nothing saved) = today's full form. Pure logic: `utils/trialTemplate.js`. Stored in `bom_definitions.trial_template` (migration
  **105**, RPC `bom_save_trial_template`, audit **`bom_trial_template_updated`**; the normal BOM save never sends it; a DB guard refuses
  direct writes).
* **Linked machines** (owner 2026-12-14 14:07): step 7 (`BomLinkedMachinesStep`) picks up to 2 other BOMs trialled together (M-10 ↔ R-10,
  max 3 in a link); symmetric (shown on both), "Save links" → `handleSetBomTrialLinks` (RPC `bom_set_trial_links`, audit
  **`bom_link_updated`**, column `bom_definitions.trial_link_group`). A link group shares ONE trial report: a save in any member writes
  the same template to all of them in one statement; on linking, the partners take this BOM's template. Tests:
  `tests/bomTrialTemplate105.test.mjs`, `tests/db/105_bom_trial_template_tests.sql`.
* **Always joins with BOM** (owner 2026-12-18 19:08 / 2026-12-21 11:38; §22 #116): BOM Create (`BomJoinPairSelect`, OutwardPage Create BOM
  modal) and BOM Edit → Linked machines tab (`BomJoinPairStep`, below the link list, "Save pairing") pick ONE other BOM that always becomes one
  machine with this one (TM15 + TR15). Both BOMs carry the same `bom_definitions.join_pair_group` (mirrored, rename-safe) →
  `handleSetBomJoinPair` (`bom/bomJoinPairHandlers.js`; local write first, then RPC `bom_set_join_pair`, migration **115**, audit
  **`bom_join_pair_updated`**). Pure helpers `utils/bomJoinPair.js`.

---

## 6. Pending Stock (`modules/pending-stock/`)

**Purpose:** material shortfalls left when a BOM was issued without enough stock.

* List grouped by BOM issue with three summary tiles (`PendingPage`, `PendingPage.jsx:31`, tiles `:570`), live stock beside each line `:69`.
  Each item's live stock is shared across its lines in display order, **newest issue first** (`pendingAllocation.js`): `pendingLog`
  is loaded `created_at` descending (`stores/pendingStore.js:55`) and new rows are put in front (`outward/handlers.js:41`).
* **Give one line** → `handleFulfillPending` `handlers.js:63`; **Give All (n)** for an issue `PendingPage.jsx:673` → `handleFulfillGroup` `handlers.js:146`.
* **Critical item confirmation** (tick or serials) before giving a critical item `PendingPage.jsx:374`.
* View BOM `PendingPage.jsx:676`; **Clear All** `PendingPage.jsx:610` → `handleClearPending` `handlers.js:25` (`pending.clear`).
* Automatic fill on Inward and on PO receive (see §3, §7). When the last shortfall is filled the machine gets "All materials issued".
* **Order status chip** on every short line (read-only, never blocks; owner 5 Dec 2026): "On PO-123 · due 12 Dec",
  "PO-123 · 2 days late" (red), "In draft PO-123" (amber), "Not ordered yet" (red), or "On PO-123 · no date".
  Logic in `utils/pendingOrderStatus.js` (newest open PO with that item code; received/rejected/cancelled ignored; late by local IST date),
  `pos` passed in read-only from `app/App.jsx` (`OrderChip` in `PendingPage.jsx`). Tests: `tests/pendingOrderStatus.test.mjs`.
  Not shown in Machine Tracker yet.
* Permissions `pending.fulfill`, `pending.clear`.
* **Parts arrived for machines — Issue now** (2026-12-16, owner 00:00): a panel at the top of Pending Stock (`PartsArrivedPanel.jsx`,
  pure selector `partsArrivedIssue.js` `partsArrivedForIssue`) lists every open Stores-owed part job (part not issued at BOM Outward,
  owner rule 7: `source` not_issued / that description / owed + Stores) whose Item Master stock now covers the FULL owed qty, oldest job
  first (a younger job never jumps the queue). It lists only what `handleIssuePendingPart` would accept (open, never received, item + qty,
  machine known, exact item code). Each row: item × qty, code, machine BOM + serial, holding department, stock, and the EXISTING
  **Issue now → Confirm issue × qty** (same handler `handleIssuePendingPart`, same gate `canDo("outward","bom")` as the Rack View).
  Nothing owed → no panel; owed but not in stock → "No owed parts have arrived yet" with the count still owed. Main bell alert
  `parts_arrived_issue` (`partsArrivedIssueBell`): "<item> arrived · N machines waiting", one per item, only for logins with Outward → BOM,
  opens Pending Stock (the store keeper has no Machine Tracker, rule 44); dismissible per alert (id = item + jobs + qty).
  Read-only and derived: no new write, no new permission, Inward / PO receive handlers unchanged; the `part_arrived` "collect from Store"
  bell (§10) is unchanged. Test `tests/partsArrivedIssue.test.mjs`.
* **Give one line** reduces that line's own row (by id) when a machine has two lines with the same item code (2026-12-07 bug hunt;
  before, the first line was saved and both were reduced on screen). Tests `tests/inwardPendingHunt.test.mjs`.
* **Two devices, one line** (2026-12-07, data safety C-6): Give one line / Give All save the pending row only while its qty is still
  the qty the screen read (`updatePending` / `deletePending` with `expectedPendingQty`, no migration). Zero rows → the stock goes
  back and "Already given on another device". Tests `tests/dataSafetyHandlers.test.mjs`, `tests/dataSafetyStores.test.mjs`.

---

## 7. Order Pipeline (`modules/order-pipeline/`, page id `pipeline`)

**Purpose:** one board from low stock to received purchase orders.

* **Phone stage switcher** (2026-12-16, premium-polish #11, UI only; `pipelineStages.js` `pipelineStageTabs` / `activeStageIndex`,
  CSS `order-pipeline.css` under 768 px): above the board a 5-part control **Low · Approve · Order · Follow · Received** with each
  column's count; a tap scrolls the board to that column (`data-pipeline-col`), which snaps one column at a time with the next
  one peeking. Finger-scroll still works and marks the stage in view. Same columns, cards and buttons; hidden on tablet / desktop.
* **Low Stock column** `OrderPipelinePage.jsx:324`: every critical/warning item **without an active PO** (`:107-120`), critical first,
  shortage and **recommended order qty = max(2×min − stock, min)** `:339`. An item leaves the column when a PO covers it and
  **returns automatically when that PO is rejected** `:100`. Collapsed to 10 with "+N more" `:413`.
* **Create PO from a Low Stock card** (qty picker with Current / Min / Shortage / Recommended) `:1066`.
* **Phone Back in the PO popup** (2026-12-07): an untouched PO just closes; with changes an in-page "Discard this entry?" asks first
  (`shared/components/BackGuard.jsx`, also used by the BOM issue screen). It never leaves the ERP.
* **Create draft POs for low stock** (IDEA-1, 2026-12-11; button at the top of the Low Stock column, only for
  `canDo("pipeline","create")`): groups every Low Stock card's item by its **default vendor** (1st linked vendor by preference,
  else the legacy vendorId / vendor name; never "first vendor in the list") and opens a preview sheet `LowStockDraftsSheet.jsx`:
  vendor → items, **suggested qty = the Low Stock card's "Recommended" qty, max(2×min − stock, min)** (manager decision
  2026-12-11: no new number; one helper `lowStockRecommendedQty` feeds the card, the order-qty modal and the drafts), rate = last purchase rate else default rate. Each vendor has a tick (all ticked).
  Items with no vendor (or a vendor not in the Vendor list) are listed as **"Unassigned (no vendor) — not created"**; items
  with no positive Recommended qty are listed as "nothing to order". **Create draft POs** saves one PO per ticked vendor with
  **status draft**, one after another, through the existing `onCreatePO` = `handleCreatePO` (PO number, `po_created` audit,
  approval all unchanged; nothing is sent to a vendor or approved). A ₹0 rate asks in-page first (same words as the PO wizard).
  After the batch the page calls `handleLowStockDraftsDone` (`src/app/App.jsx`) → one summary audit `po_low_stock_drafts`.
  Pure helpers `modules/order-pipeline/lowStockDrafts.js` (`lowStockRecommendedQty`, `groupLowStockByVendor`, `suggestedDraftQty`, `buildDraftPO`,
  `createLowStockDrafts`). Tests `tests/lowStockDrafts.test.mjs`, e2e `tests/e2e/low-stock-drafts.mjs` (1366 + 390).
* **Create Vendor PO wizard** `OrderPipelinePage.jsx:293`, `OrderPipelinePage.jsx:624`: pick a vendor that has preferred low-stock items, items are pre-filled.
  This is the closest thing to "auto-PO": **no PO is ever created without a person pressing save.**
* **PO wizard** (`POModal.jsx`, `handleSave` `:235`): vendor, lines with item search, GST purchase type (`utils/gst.js`), rate auto-fill
  from default/last rate, price history beside each line, vendor's low-stock items "add all" `POModal.jsx:511`, per-line **📎 Design → Attach**
  `POModal.jsx:637` (only when the item has a drawing; off by default; ticked lines add one "Attached Design" page each to the PO PDF,
  image inline / PDF as a link — `utils/poTemplate.js:162`). The item photo is not shown on PO lines and nothing is attached automatically.
  Ticked "Attach" is ≥ 4.5:1 in light + dark (`.po-attach-on`); on a phone the ✕ remove-line column stays pinned at the right edge of
  the swipeable lines table, 44px — e2e `ui-polish-phone.mjs`.
  Save Draft `POModal.jsx:720`, Submit for Approval `POModal.jsx:724` → `handleCreatePO` `handlers.js:41` / `handleUpdatePO` `:89` (PO number from the DB, migration 074).
* **Rate ₹0 check before saving a PO** (owner 2026-12-11 10:36): Save Draft or Submit for Approval with any line at rate ₹0
  (or blank = 0) first shows an in-page question `ZeroRateConfirm.jsx` ("2 lines have rate ₹0: Bearing 6204, Belt A-42. Save anyway?",
  **Go back and fix** focused / Esc / tap outside, **Save with ₹0** saves exactly as before). Never `window.confirm`. Guarded in
  `POModal.jsx` `handleSave`, the one save path for every PO screen: + New PO, Low Stock card Create PO, Create Vendor PO wizard,
  low-stock "Add All", and Edit PO (`PurchasePage.jsx`). Helpers `zeroRateLines` / `zeroRateMessage` in `poZeroRate.js`.
  Tests `tests/poZeroRate.test.mjs`, e2e `tests/e2e/po-zero-rate.mjs` (1366 + 390).
  **Fix in place** (2026-12-11, audit 08 #7): a ₹0 line has its own Rate box in the lines table (`data-po-line-rate`,
  "Rate (₹) for <item>"); **Go back and fix** / Esc puts the cursor in the first one (`fixZeroRate`). Amount = qty × rate
  (`withLineRate` in `poZeroRate.js`). Tests `tests/poWizardDeadends.test.mjs` + the same e2e.
* **Vendor terms in the PO form** (2026-12-11, audit 08 #9): under the vendor, "Payment: 45 days · Rajkot" (`vendorTermsText`,
  `data-po-vendor-terms`); hidden when the vendor has neither.
* **Approval column**: Approve `OrderPipelinePage.jsx:447` / Reject with a reason (`handleReject` `OrderPipelinePage.jsx:133`, Confirm Reject `:987`).
  **Costlier-than-last-time flag** `:437`: one amber line on the approval card when any line's rate is above the last price paid
  ("2 items costlier than last time · up to +32%", hover lists each item) — `costlierLines` / `costlierLabel` in `utils/priceHistory.js`.
  Display only: no confirm, approve stays one tap, no permission change.
* **View PO / PO detail rate column** (`OrderPipelinePage.jsx:796`, `PODetailModal.jsx:109`): `RateDeltaChip upOnly` beside each rate
  ("↑ ₹3 (+23%)"); nothing shown when same, cheaper or first purchase.
* **Order column**: Confirm Order + ETA (`handleConfirm` `OrderPipelinePage.jsx:138`, Confirm & Start Follow-Up `:1023`, custom date `:1015`) → `handleConfirmOrder` `handlers.js:568`.
* **Follow-ups**: due / overdue list, Follow-Up Done (`handleFuDone` `OrderPipelinePage.jsx:144`) → `handleFollowUpDone` `handlers.js:608`.
* **Mark Received** (`handleReceive` `OrderPipelinePage.jsx:150`) → `handleReceivePO` `handlers.js:145`: stock in, inward rows, **open Pending Stock for those
  items filled automatically**, one DB transaction (RPC `receive_po`). The fill is planned **once per item code** (an item on two
  lines of one PO is added up first; `receiveMath.js`), stock gets received − filled, and each on-screen inward row
  is the qty that actually arrived on that line (owner rule: migration 075, then 079 writes the inward row from the arrived qty `received`, `handlers.js:204`; short lines are listed by
  `utils/poReceive.js`; 0-qty lines skipped, `inward_ids` mapped by line index). The "Received" activity entry keeps `added` + `fills`.
  The page waits for the receive and shows "Received" only when it worked. A PO whose ordered total is 0 can still be closed:
  "Mark received (no quantities)" (`ReceiveGoodsSheet.jsx`).
* **Partly received PO** (owner yes 2026-12-11 11:47, item 2; migration 096): a short receive (e.g. 6 of 10) sets status `partial`
  ("PART RECEIVED" badge), keeps the PO open with its follow-up (one is made if missing) and the Follow Up card / View PO offer
  **Receive rest**. `li.receivedQty` is the total over all receipts; the next receive (sheet title "Receive rest", column "Still to come")
  works only on what is still to come (`openLines` / `remainingQty` / `addReceivedQty` / `statusAfterReceive`, `utils/poReceive.js`),
  and the PO becomes `received` when every coded line is complete. Stock, inward rows and the pending fill use the remaining qty, so
  nothing is received twice; a second device that has not seen the partial receipt is refused (fresh status check, and `receive_po`
  096 refuses a stale `before`). A `partial` PO changes status only through Receive or Super Admin **Reverse Receive**, which takes back
  every receipt since the last reverse (`receiveRecordSinceReverse`, `receiveMath.js`). The **Received** card shows what arrived
  (`arrivedText`: "+6 of 10 Nos"), not the ordered qty. Reports: Owner Brief counts the arrived value of partial POs as received and
  keeps them open; Pending Stock's order chip treats them as on order; History & Reports lists "partly received" in the monthly report.
  Tests `tests/poPartialReceive.test.mjs`, `tests/poPartialReceiveLocal.test.mjs`, `tests/db/096_po_partial_receive_tests.sql`.
* **Send for approval** (owner yes 2026-12-11 11:47, item 3): a draft PO's card in PO Approval and its View PO footer show
  **Send for approval** (only with `pipeline.create`) → `handleUpdatePO(id, { status: "pending" })`: history entry "Sent for approval",
  audit `po_submitted`. A new draft is audited `po_created` with `details.status: "draft"` (was always "pending").
* **WhatsApp the PO to the vendor** (WA `OrderPipelinePage.jsx:479`, `utils/whatsapp.js:78`), **PO PDF** `OrderPipelinePage.jsx:715` (`utils/poTemplate.js:308`), View PO / PO detail
  (`PODetailModal.jsx`: Edit, Delete, Approve, Mark Ordered, Mark Received).
* **Safe links** (2026-12-11, 16-owasp #1/#2): the PO print escapes `& < > " '` (`esc` in `utils/poTemplate.js`), and every
  user-entered URL goes through `utils/safeUrl.js`: `safeUrl` (http(s) only, for every href) and `safeImageSrc` (http(s) or
  `data:image/*`, for img src). A `javascript:` / `data:text/html` design prints as "Link not available". Item detail photo and
  View Design links use `safeMediaHref` (http(s) or a raster `data:image` from offline uploads; never SVG / html / javascript). Tests: `tests/securityXss.test.mjs`.
* **Safe CSV and server hardening** (2026-12-11 afternoon, 16-owasp #6–#10): History & Reports, Audit Trail and Settings inventory CSV
  cells go through `utils/csvSafe.js` `csvCell` (a cell starting `= + - @` gets a leading `'`; plain numbers such as `-5` unchanged).
  Edge Functions: `drive-backup` refuses a user/anon JWT before the service-key probe (`drive-backup/serviceKey.js`) and escapes
  its OAuth page; `ai-assistant` caps the question at 4000 characters (413) and each history turn at 8000; every function pins
  `@supabase/supabase-js@2.106.1`. Tests: `tests/securityHardeningPm.test.mjs`.
* **PO Search Center** (`POSearchCenter.jsx`): search all POs, paged.
* **Super Admin corrections**: **Reverse Receive** `OrderPipelinePage.jsx:908` → `handleReverseReceive` `handlers.js:411` (takes back only what the receive added = received − pending filled,
  reopens / re-creates the Pending Stock rows that receive filled, audit `po_receive_reversed` lists `stockTakenBack`,
  `pendingReopened`, `pendingRestored`; POs received before this record existed fall back to the received qty; PO back to ordered, and its follow-up comes back so it
  shows on the board again, `followUpForReversedPO`);
  **Delete Record** (test/incorrect PO) `OrderPipelinePage.jsx:916` → `handleDeletePO` `handlers.js:370`.
* **PO template settings** (`POSettings.jsx`, shown in Settings): several companies, active company, logo, T&C, declaration, reset to default.
* Older screens kept but not in the menu: `PurchasePage` (`PurchasePage.jsx:15`), `ApprovalsPage` (`ApprovalsPage.jsx:10`, `handleApprove` `:15`,
  `handleReject` `:16`, `handleApproveAll` `:17`).
* **PO status rules** (`poStatus.js`, `checkPOStatusChange` / `permissionForStatus`, 2026-12-07): a received PO never goes back to
  ordered/approved through an edit or confirm (only Reverse Receive); "received" is set only by Receive goods; ordered only from approved
  (`ALLOWED_FROM`). The database (migration 080, trigger `purchase_orders_status_guard`) enforces only two of these: no direct set to
  "received" (only `receive_po`), and no moving a received PO back unless Super Admin. "Ordered only from approved" is client-only.
* Permissions `pipeline.create/approve/reject/ordered/receive/delete`.
* **Handler guards** (hunt 2026-12-07, `tests/huntPoVendors.test.mjs`): `handleReceivePO` refuses a PO that is not approved / ordered /
  overdue (`checkPOReceive`, `poStatus.js`) and checks `pipeline.receive` itself; an approved / ordered PO cannot be sent back to draft /
  pending / review by an update; PO line amounts are summed with `poLineAmount` (`poMath.js`, never NaN).

---

## 8. Vendors (`modules/vendors/`)

**Purpose:** the supplier list.

* List with search and metric cards: Total, Preferred, Under Review, Poor (`VendorsPage`, `VendorsPage.jsx:231-234`).
* **On-time % and stars from real PO deliveries** (`utils/vendorOnTime.js:41`, shown `VendorsPage.jsx:287`).
* Add / edit (`VendorModal.jsx`, `handleSave` `:28`) → `handleAddVendor` `handlers.js:12`, `handleEditVendor` `:20`.
* **Archive vendor** `VendorsPage.jsx:312` → `handleDeleteVendor` `handlers.js:32`; **Restore** → `handleRestoreVendor` `:50`.
* **Import from Excel** `VendorsPage.jsx:220` (`VendorImportModal.jsx`, `handleImport` `:49`) → `handleBulkAddVendors` `handlers.js:64`.
* WhatsApp the vendor (WA) `VendorsPage.jsx:306`. A vendor marked *preferred* on an item drives the Vendor PO wizard.
* Permissions `vendors.add/edit/delete`.
* The handlers check `vendors.add/edit/delete` themselves too, and Add / Edit hold an in-flight lock (a double tap adds one vendor).
* **Vendor details are saved** (migration 086, owner 2026-12-11 10:19): Location, Payment Terms, Status, Vendor Priority,
  Lead Days and On-time Delivery % have their own `vendors` columns (`location`, `payment_terms`, `status`, `priority`,
  `lead_days`, `performance`; nullable, old rows read as before) and `stores/vendorsStore.js` `toRow`/`fromRow` write and
  read them, so Add, Edit, Archive/Restore and Vendor import keep them. Test `tests/vendorExtraFields086.test.mjs`.

---

## 9. Machine Tracker (`modules/machine-tracker/`, page id `machines`)

**Purpose:** follow every machine from BOM issue through Rack, Assembly, Mechanical, Electrical, Trial to Ready.
Stages: `shared/machineStages.js:7`; department order: `utils/handoverLogic.js:7`.

* **One Ready count + organised Active Builds** (owner 2026-12-23 18:22, MT end-to-end audit, §22 #123): the Ready tile / list
  counts `isReadyNow` (finished, not dispatched — `utils/readyRule.js`, the same rule as the Dashboard, bell and Reports) and an
  admin who heads a department still sees the whole factory's Ready; tapping the tile you are on keeps its list; Active Builds
  are grouped under department headings in line order with **All / Assembly / Mechanical / Electrical / Trial** buttons
  (`activeGroups.js`, `data-dept-filter`, `data-dept-head`; stable order inside a department); each card has three rows —
  one main action, the work buttons, a grey **Records** row (History, reports, serials, Certificate, Delete; `src/mt-rows.css`)
  — Fill checklist keeps the owner's one green style (batch 3); the card stepper shows **Assembly** as step 1
  (`CardStepper.jsx`, `cardSteps.js`); the Production Rack View is untouched (owner 18:59); the Ready
  worker's "My work today" shows a grey **Waiting for admin to accept** row instead of "Waiting for you to accept"
  (`mwtBuild.js`, `myWorkToday.js`); the Ready popup reads "N new Ready machine(s)".
* **Ready leftovers** (owner 2026-12-24 10:07, §22 #125): under the tiles one line says what is inside Active Builds —
  "Active Builds 12 = 9 working · 2 to accept · 1 on hold · 0 waiting release" (`activeGroups.js` `activeBreakdown`,
  `data-active-breakdown`; same lists as the tiles, every machine counted once); a Ready login's route "Accept" step and header
  "N to accept" leave out a Trial → Ready hand-over only an admin may accept (`mtUx.js` `isAdminOnlyAccept`); a Ready card says
  Ready once ("Ready · 20 Dec 2026"), paints its done steps one green (`CardStepper.jsx` `finished`, `DONE_GREEN`) and names its
  grey row **Documents** (Certificate, reports, serials, History — every button stays); the Ready popup leaves out a machine
  already dispatched (`utils/readyPopup.js` `newReadySince`); the bell writes "Ready 20 Dec 2026" (`app/layout/bellReadyDate.js`,
  the bell panel now loads on demand from `app/lazyPages.js`); Dashboard "N ready today" counts only machines still Ready.
* **MT bugs B** (owner 2026-12-24 15:40, §22 #127; display / flow only): a cold load shows loading cards (`MtLoadingCards.jsx`,
  `data-mt-loading`) until App's first data load finishes (`dataReady`), never "No machines yet" / "No machine is in your department"
  early; a Dashboard / Ready-popup filter is one-shot (`utils/mtFilterRequest.js` `keepMtFilterRequest`); the Pending Jobs tile
  scrolls to the job board (`data-pending-view`, `mtPolish.js` `jumpToList`); empty Active Builds says "No machines in production
  right now · N Ready" (Show Ready) and a search miss says "No machine matches 'x'" (Clear the search); arrival / deadline banners
  queue one at a time (`bannerQueue.js` `pushBanner` / `shiftBanner`, one voice line for several arrivals); on a phone the banner is
  fixed just above the tab bar (no page jump); sheet text boxes are 16 px on a phone (no iPhone zoom). Rack View untouched.
* **World-class P1** (owner 2026-12-24 16:30, §22 #129, UI only): the admin page opens with the **Factory line**
  (`MtFlow.jsx` `FactoryLine`, `mtFlow.js` `factoryStages`, `data-mtf-line`, `data-mtf-stage`): one box per stage — On rack ·
  Assembly · Mechanical · Electrical · Trial · Ready — with its count, a red dot for late / on hold, amber "+N coming"; a tap
  sets the same filter / department button and scrolls to the list, whose size always equals the box; then **Needs action**
  (`NeedsAction`, `needsActionRows`, `data-mtf-needs`): one row per machine (on hold, late, blocked from Ready, waiting to
  accept, ready to dispatch) with ONE button running the card's own opener behind the same gate (a greyed one shows its
  reason). One page order for every role (Factory line → Needs action → machines → Production Rack View, unchanged and only
  lower → Issue a BOM → parts → Today / delay reasons; `src/mt-flow.css` CSS order, nothing removed). Each card has one status band
  (`CardBand`, `data-mtf-band`: green moving · amber waiting · red late / ON HOLD); department headings say "+N coming";
  greyed card buttons show their reason in 12 px; worker phone: the route counter is the one summary, To accept and In your
  department come first (first main button inside the first screen), My work today and "Your machines" sit lower; no glide
  under a finger or behind an open sheet (`mtMotion.js` `handsBusy`). Tests `tests/mtFlow.test.mjs`, `tests/e2e/mt-factory-line.mjs`.
* **Structure kept + live-vision look** (owner 2026-12-25 10:37 "BOM मुझे ऊपर से ही बनाना है, रैक मुझे इसके नीचे ही देखना है, वैसे ही
  करना है", §22 #130, UI only): the page order is the ORIGINAL one again (My work today → search → Today → Issue a BOM → tiles →
  delay reasons → Production Rack View, unchanged → machine list); no CSS `order:` on laptop. The Factory line + Needs action are ONE
  block (`data-mtf-deck`) directly above the machine list: connected station circles with the count inside, a red / amber dot,
  a caption ("1 late", "waiting", "to dispatch"; `stationCaption`), a moving dashed conveyor (`mtf-belt`, paused in a hidden tab /
  reduced motion; since #133 a solid segmented track `mtl-track` with a moving light on its rail `mtl-rail`) and the sentence "N in production · N late · N on hold · N ready" (`LineSummary`, `data-mtf-summary`); Needs
  action is the compact right-hand panel (≥ 1180 px; the list flows beside it), rows "Model · Serial / reason · age", max 5 then
  "+N more", ONE coloured button each (Release hold red, Finish → next green, Accept amber, Dispatch teal, Show jobs quiet).
  Department heads see the block too (their own scoped lists; on a phone under their own work). Cards: left colour band, status
  pill (Working / Waiting / Late / ON HOLD / On rack / Dispatched) and a time ring vs the department target (`TimeRing`,
  `data-mtf-ring`); department headings "Head: name" (`data-dept-head-who`). Worker phone: avatar greeting, the first card of the
  step to do now is the "Next job" hero (`data-now-step`) with a 64 px button. Fixes: Release reason matches holdRule (anyone may
  release), a dispatched machine never says "waiting to dispatch", a rack machine is amber. Tests `tests/mtFlow.test.mjs`,
  `tests/e2e/mt-factory-line.mjs`, `tests/e2e/mt-layout-batch3.mjs`, `tests/mtLayoutBatch3.test.mjs`.

**Screens and buttons** (`MachinePage`, `MachinePage.jsx`):

* **Issue a BOM** section embedded at the top (Show/Hide) `:1846`, `:1854`.
* **Summary boxes = filters** (On rack, Active, Ready, On hold…) `:2738`, clickable cards `:2414`, search machines `:1794`, which-screen bar `:3351`.
* **"Today" line and near-limit strip** (MT UX pack): what was sent/accepted/late today (`mtUx.js:196`), a small dismissible
  warning when a machine has used 80 % of its department time (`NEAR_LIMIT_SHARE`, `mtUx.js:67`; `MachinePage.jsx:1208`),
  and a "next step" button per card (`nextStepFor`, `mtUx.js:25`).
* **Time ring around the machine photo** (staff "In your department" cards, owner option A, 2026-12-06): `TimeRing.jsx`
  draws an SVG ring showing how much of the department target time is used, from the same `deptTimerOf` timer the chip uses
  (`timeRing.js`: `ringTimerInput` is the one place that reads the timer; `ringTone` uses the chip's own `deptTimerOf` level, so ring and chip
  always agree: green normally, amber from 80 %, red + gentle pulse when late, grey on hold; `timeRing.css`, reduced-motion safe). UI only; the "left / late" chip stays the text.
* **My work / All machines** switch `MachinePage.jsx:2459`, `MachinePage.jsx:2467`; My Work buckets "Go and fix / Take in / Working on / **Still owed**" `MachinePage.jsx:2523`;
  **My department / All departments** (`MyWork.jsx:85`). Staff **My Dashboard** (own departments only) `MachinePage.jsx:2022`, `MachinePage.jsx:4250`, `StaffMyDashboard.jsx`.
* **Pending acceptance** section at the top `MachinePage.jsx:2324`; **Departments that have been called** `MachinePage.jsx:2583`; **released off the rack, waiting to be picked up** `MachinePage.jsx:2489`.
* **Pending Jobs** section `MachinePage.jsx:2289` and the issue detail popup `MachinePage.jsx:2686`.
* **Delay reasons card** "Why machines got delayed" (period filter; `DelayReasonsCard.jsx:40`, `utils/delayReasons.js`) `MachinePage.jsx:2787`.
  With 0 reasons in the period it is ONE compact line ("0 reasons this month · Late right now: N (red, only if N>0) · Show ›", `data-delay-compact`); tapping it shows the full card (2026-12-16).
* **Arrival alert sound** on/off `MachinePage.jsx:1997`.
* **Production Rack View** `MachinePage.jsx:2790`: physical racks by tier/family/column with crate faces `MachinePage.jsx:2886`; each crate shows whether the BOM
  **can be filled** — since 2026-12-07 Fill Rack is never hidden because of stock: `bomFillCheck(...).fillable`; short / unknown parts are issued as far as stock goes and the rest become "Part not issued at BOM Outward" pending jobs (Stores, owed, `raiseNotIssuedJobs`), shown as "Missing: <part> × qty" on the rack face (`data-rack-missing`) and the production card (`data-card-missing`), received later through Part received (`bomFillCheck`, `utils/rackSlots.js:245`, `MachinePage.jsx:2846`); **Fill Rack** on an empty unit `:2965`
  → `handleFillRack` `handlers.js:223` (reserve that unit, open that rack's BOM; `handleReserveRackSlot` `:216`);
  **Assign here** (pin a machine to a slot) `MachinePage.jsx:5029` → `handleAssignRackSlot` `handlers.js:243`; **Remove from rack (restore materials to stock)** `MachinePage.jsx:5122`;
  R-crate "Issue now (received)" `MachinePage.jsx:3118`; "BOM Ready · N Pending" chip `MachinePage.jsx:2934`.
  **Not filled for N days** (owner 2026-12-14 17:56 / 17:58): an empty unit (Fill Rack) left unfilled for MORE than 48 h of clock
  time turns the crate red with "Not filled for N days" (`RackEmptyAge.jsx`, `rackEmptyAge.js` `rackEmptySince` / `rackEmptyAge`,
  `rackEmptyAge.css`; `data-rack-empty-overdue`; tooltip "Empty since <IST date, time> IST"). When a unit was emptied comes from
  migration **108** `machine_log.rack_left_slot` / `rack_left_at` (stamped by trigger `machine_log_zz_rack_left_stamp` when a machine
  leaves its unit; backfilled from `rack_slot_released` audit rows) or a released rack hand-over; no evidence → never red. Display only.
  Tests `tests/partArrivedRackRed.test.mjs`, `tests/db/108_rack_left_stamp_tests.sql`, e2e `tests/e2e/part-arrived-rack-red.mjs`.
* **Critical part serials on the rack** (owner 2026-12-10 11:04 IST: "जो हमने बीओएम करके रैक में रखा है ... क्रिटिकल आइटम ... उसके सीरियल नंबर क्या है ... उसकी फैसिलिटी ही नहीं है। तो वो तो होना चाहिए";
  preview approved 14:23 IST: "हाँ, रैक सीरियल वाला ठीक है, आप वैसे ही करो और अच्छे से ऑर्गेनाइज लगे"), read-only: a rack card whose machine has critical
  parts shows a **"🔖 Serials (N)"** chip (`data-rack-serials-chip`); one tap opens the Rack Details panel on its new **Critical Serials** tab
  ("Serials" on a phone; `RackSerialsChip` / `RackSerialsTabLabel` / `RackSerialsPanel` in `RackCriticalSerials.jsx`, placed by MachinePage on
  four existing lines — the file is at its size cap; look in `rackSerials.css` on the `--p-*` tokens, light + dark).
  Summary (critical parts · serials · recorded n/n), **Find serial** box when a machine has more than 8 serials, then one card per part:
  name + code, qty, every serial numbered in an even grid, "Confirmed" / "Not verified" for a part without a serial, "To be fitted" / "n of m serials"
  when not complete, and who issued it and when. Rows come from `rptCriticalItems` (`reports/reportFormat.js`, the same rows the machine report
  prints: BOM Outward `criticalInput.serials`, later hand-outs from Pending Stock, pending-part receipts `receipts[].verification.serials` +
  `partSerialNo`), joined per item code by `rackCriticalView` (`machine-tracker/rackSerials.js`), so a motor received later on a pending job sits on
  the same card as the BOM motor with its own "Serial 2 · Received on a pending job · by …" line. Empty rack / no critical part: plain empty state
  ("No critical parts on this machine"). The view itself saves nothing. Tests: `tests/rackCriticalSerials.test.mjs`, `tests/e2e/rack-critical-serials.mjs`.
* **Correct a critical serial — Super Admin only** (owner 2026-12-10 14:35 IST: "सुपर एडमिन के पास अथॉरिटी रहनी चाहिए ... किसी ने स्टाफ ने गलती कर
  दी सीरियल नंबर लिखने में तो ... सुपर एडमिन ये चेंज कर सकता है, जैसे एक ऑप्शन दे देना अच्छे से"): in the Critical Serials tab a small pencil on
  each serial (`data-serial-fix`; drawn only when MachinePage passes `onCorrect`, i.e. role `super_admin`, and the serial's record is editable) opens
  the "Correct serial number" sheet: correct serial + required reason → **Review change** → "Are you sure?" old → new → **Save correction**.
  `handleCorrectCriticalSerial` (`machine-tracker/serialCorrection.js`, wired in `App.jsx` as `onCorrectCriticalSerial`) traces the serial to the
  record it was written to (`locateSerial`: BOM issue row `outward_log.items[].criticalInput.serials`, pending-part receipt
  `pending_item_receipts.verification.serials`, or `pending_handover_items.part_serial_no`; a Pending Stock hand-out lives only in the audit trail
  and is not editable), refuses a duplicate for the same part on any machine (`findSerialElsewhere`, names the machine), then changes only that
  serial. Supabase: `correct_critical_serial` (migration 084, SECURITY DEFINER, active super_admin only, same checks, audit row in the same
  transaction; `outwardStore.correctCriticalSerial`). Local mode: the app's copy + `logAudit` type **`critical_serial_corrected`** (old → new,
  machine, item, source record, reason). Stock and quantities never change; the machine and customer reports read the corrected record.
  Admin got the pencil too on 2026-12-14 (see below); Production Head and every other role see no pencil. Tests: `tests/rackCriticalSerials.test.mjs`, `tests/e2e/rack-critical-serials.mjs`,
  `tests/db/084_correct_critical_serial_tests.sql`.
* **Serials on every Machine Tracker card — any stage, on hold too** (owner 2026-12-10 15:09 IST: "सुपर एडमिन ... मशीन प्रोडक्शन लाइन में से भी
  किधर भी ... सीरियल नंबर को चेंज कर सकना चाहिए आसानी से ... लाइक मैकेनिकल में है ... ये हटा दिया है, दूसरा सीरियल नंबर का ये माल लगा रहा हूँ, तो मैं
  चेंज कर पाना चाहूँ ... एकदम इजी सिस्टम"): the board card's action row has **"🔖 Serials (N)"** (`MachineSerialsButton`, `data-machine-serials-btn`,
  next to the 3D button; only when the machine has critical parts). It opens the same Critical Serials view in its own sheet (portal to `<body>`;
  header: model · serial · stage · ON HOLD). Everyone sees the serials; the Super Admin also gets the pencil, and the correct-serial sheet has
  quick reasons **Typing mistake** / **Part replaced (new part fitted)** (`SERIAL_FIX_REASONS`, `composeSerialReason`) plus own words — a quick
  reason alone is enough. Audit keeps old → new, stage, reason and reason kind. Same handler and DB function (084) as on the rack; a held machine
  stays on hold. Serials are never cut: full text, wrapping when longer than the cell (one per row with a 44 px pencil on a phone).
* **Admin edits serial numbers — any stage, Ready too; add a missing serial; change the MAIN serial** (owner 2026-12-14 11:49 IST: "मैं रेडी मशीन में
  भी सीरियल नंबर डाल सकता हूँ या फिर चेंज कर सकता हूँ, एडमिन, राइट। एडमिन मेन सीरियल नंबर जो है ना मशीन का, वो भी चेंज कर सकना चाहिए"). For **Admin
  and Super Admin** only (`canEditMachineSerials`; MachinePage passes `onCorrect` / `onAdd` / `onChangeMain` when `isAdminUser`): the card button
  shows on every machine (label **"Edit serials"** when it has no critical part) and its sheet is titled **"Edit serial numbers"**. On top, **"Machine
  serial number"** with **Change** (`data-machine-serial-change`) → "Change machine serial number" sheet → new serial + reason → Are you sure? old → new →
  **Save new serial** → `handleChangeMachineSerial` (`machine-tracker/serialCorrection.js`): refused when another machine of the same model has it (any
  stage, Ready too) or the other rack set of the same size does (`machineSerialClash`); the machine row, its BOM issue rows and Pending Stock rows take
  the new serial in one transaction (`applyMachineSerialChange`); the old serial goes to the new column `machine_log.former_serials`
  (`formerSerials`; audit rows are immutable, hand-overs final), and the reports match `rptMachineSerials` (current + former), so the BOM
  issuer and parts given later from Pending Stock never drop off — every report, certificate and PDF shows the NEW main and component serials. On each part with fewer serials than its issued qty
  (or a critical part issued without any): **+ Add serial** (`data-serial-add`, `serialAddTarget`) → "Add serial number" → **Save serial** →
  `handleAddCriticalSerial` (appends to the BOM issue row's `criticalInput.serials`; a Confirmed / not-issued / non-critical part takes none). The
  pencil (`handleCorrectCriticalSerial`) now works for Admin too. Supabase: migration **103** — `correct_critical_serial` (Admin allowed),
  `add_critical_serial`, `change_machine_serial` (SECURITY DEFINER, active super_admin / Admin only, reason 3+ letters, stale value refused,
  duplicates refused, one audit row in the same transaction: **`critical_serial_added`**, **`machine_serial_changed`**, old → new, stage, reason);
  `outwardStore.addCriticalSerial` / `changeMachineSerial`. Stock never changes. Every other role sees the serials read-only, as before. Tests:
  `tests/mtAdminSerialEdit103.test.mjs`, `tests/rackCriticalSerials.test.mjs`, `tests/e2e/rack-critical-serials.mjs`, `tests/db/103_mt_admin_serial_edit_tests.sql`.
* **Join machines in Trial — one Trial Certificate for M + R (group of up to 3)** (owner 2026-12-14 13:48 / 13:54: "ट्रायल वाला डिपार्टमेंट
  दोनों को अलग अलग एक्सेप्ट कर लेगा ... अटैच ... ट्रायल रिपोर्ट भर देगा तो हो जाएगा"; 13:57: a GROUP, so a 3rd machine can join later). On a machine
  accepted in Trial (no hand-over waiting, not on hold) the Active Builds card and the staff "In your department" card show **🔗 Join machine**
  (`data-trial-join`, `TrialGroupControls.jsx`) → sheet "Join machine for one trial" listing every OTHER machine waiting in Trial, the one whose serial
  ending matches first ("Suggested · serial matches", `trialJoinCandidates` in `trialGroupRules.js`) → **Join** → `handleJoinTrialGroup`
  (`machine-tracker/trialGroupHandlers.js`, wired in `App.jsx` as `trialGroupApi`). Every machine of the group shows **"Joined with <serial>"**
  (`data-trial-joined`, any stage); **Unjoin** (`data-trial-unjoin`) → `handleLeaveTrialGroup` while every machine is still in Trial. Who: Finish &
  Transfer in Trial, Admin, Super Admin (`canJoinTrialGroup`). Trial → Ready on a joined machine: the certificate form shows "Joined trial — one
  certificate for N machines" (`TcJoinedBanner`); saving (`finishTrialWithGroup`) checks every machine first (hold, still in Trial, open jobs), stores
  the SAME certificate with `trialGroup: { id, machines: [...] }` on each and sends each to Ready through the normal Finish & Transfer (one hand-over
  and audit each); a machine already sent by a half-finished send is skipped. The certificate sheet, print and reports print **"Joined trial — this one
  **Since 2026-12-21 (§22 #116):** paired-BOM machines join by themselves and have no Join / Unjoin; "Join machine" on an unpaired machine lists
  every unpaired, not-joined Active Builds machine in ANY department (`machineJoinCandidates`); the chip reads "Joined with TM15 · THEPLA MAKING
  MACHINE (SZTM6000625)"; a group's Trial → Ready waits until every machine is accepted in Trial (`joinedGroupWaitMessage`).
  certificate covers N machines: M-10 … + R-10 …"** (`TcJoinedMachines`, `trial-certificate/TcJoinedMachines.jsx`, helpers `trialGroupCert.js`). A single machine works exactly as
  before. Supabase: migration **104** — column `machine_log.trial_group_id` (guarded: only the functions write it), `join_trial_group` /
  `leave_trial_group` (SECURITY DEFINER; audit **`machine_pair_joined`** / **`machine_pair_unjoined`**). Tests: `tests/mtTrialGroup104.test.mjs`,
  `tests/db/104_mt_trial_group_join_tests.sql`.
  Each machine's hand-over records ITS OWN Trial time (2026-12-16, owner 00:00): `trialTimeOf` (`utils/handoverLogic.js`, same formula as the single send —
  per-machine target, else the workflow setting; `machineDeptTimer` from that machine's own entry into Trial), passed by MachinePage as the
  `timeFor` argument of `finishTrialWithGroup`; before, every machine got the first machine's minutes (`tests/mtTrialGroupOwnTime.test.mjs`).
  When ANY joined machine still in Trial is over its own target (`trialGroupOverrun`, `utils/handoverLogic.js`), the certificate's existing
  reason box asks for the reason ("Joined machine over its own target: …", `data-cert-reason-group`) and it goes on every machine; a group send
  with an over-target machine and no reason is refused before anything moves (DB CHECK `handover_narration_when_over`, migration 021).
* **Start Production** modal `StartProductionModals.jsx` `StartProdModal` (moved out of `MachinePage.jsx` unchanged, 2026-12-17; the Fill rack popup `FillSlotModal` is in the same file) → `handleStartProduction` `handlers.js:145` (serial-based: only the chosen rack machines move to Assembly),
  with the Assembly **"Before Starting Work" checklist** `MachinePage.jsx:5721` and "Save · Next machine" `MachinePage.jsx:5767`.
* **Machine card** `MachinePage.jsx:3399`: stage, timers (working minutes only), open issues, assigned team, history (Hide/History `MachinePage.jsx:3812`), attachments and
  **voice notes** (upload/delete `MachinePage.jsx:4139`, `:4163` → `handleUploadAttachment` `handlers.js:1367`, `handleDeleteAttachment` `:1386`).
* **View pending (N) on the production card** (named "Pending jobs (N)" until 2026-12-17; owner 2026-12-14 11:54 / 11:57, display only; replaces the board card's "3D view" text
  button — the 3D view stays on the staff photo badge; the Dashboard is untouched): `PendingJobsButton` (`data-card-pending-view`,
  `MachineJobsSheet.jsx`) on the Active Builds card and on the staff "In your department" card, plus an "N pending" tag under the current
  stage (`data-stage-jobs`). It opens ONE sheet (`MachineJobsSheet`, view model `machineJobsView.js`): LEFT **Parts** — BOM short parts,
  Add Pending Item and parts owed at a hand-over, each with status Owed / Partly received · x of y / Received · fitted, receipts (who, when,
  serials, signature) and the existing **Part received** action; RIGHT **By department** — checklist remarks sent at Finish & Transfer,
  Report Issue calls ("called by Trial"), owed work and the current ON HOLD. "Open every job with its full history →" opens the old drawer.
  The machine detail (History) shows the same overview (`data-detail-jobs-overview`), and its **Pending jobs · history** now shows even
  before the first hand-over (bug fix, `JobsHistoryList`, `data-detail-jobs-history`).
  **ON HOLD** on the card: a full-width red banner `HoldBanner` (`data-hold-banner`: ON HOLD in <department> · reason · by <name> · since),
  the current stage circle turns red with "⏸ / ON HOLD" (`data-stage-held`); the staff badge adds "in <department> · by · since"
  (`data-staff-hold-meta`); an overdue accept says "ON HOLD · waiting for <department> to accept". Department = the machine's current
  department (`holdInfo`), derived at render, nothing stored.
  **Checklist remarks travel**: `RemarksNote` (`data-card-remarks`) on the Active Builds card, the staff "To accept" and "In your department"
  cards; the Accept screen's **Still pending** list (`AcceptStillPending`) shows each job's remark (`data-accept-still-remark`) and
  "Remarks from <dept> · still pending" from the hand-over's saved Before Transfer checklist (`data-accept-remarks`, `machineRemarks`).
  **Accept sees the sender's open jobs** (owner 2026-12-14 17:56, migration 106, own RLS PR): while a hand-over to department X is
  pending, X's users (and heads of X) may READ that machine's OPEN pending jobs (checklist remarks, owed parts, faults) and their
  receipts — `pending_handover_items_select` gains one arm via `my_incoming_handover_machine_ids()`; read-only, no write right added,
  nobody else gains. App: a hand-over change also re-reads the pending jobs (`rtHandoversAndJobs`), so jobs raised before the hand-over
  (owed BOM parts) reach the Accept screen. Tests: `tests/db/106_accept_sees_sender_jobs_tests.sql`, `tests/acceptSeesSenderJobs106.test.mjs`.
  **Part received** (owner 11:57): a CRITICAL item (Item Master or marked critical) needs its serial number per unit, whatever the Item
  Master input type; a normal item a simple OK tick; every receipt needs **Received by** (defaults to the login's name) and a
  **signature** (`ReceiveSignBlock`, `data-receive-sign`, shared `SignaturePad`). Stored in the receipt's existing `verification` jsonb
  (`receivedByPerson`, `signatureSvg`, `signedAt`) — no migration; the audit row records `signed: true`, not the drawing. Rules:
  `receiveRequirement` / `receiveMissing`. Tests `tests/machineJobsView.test.mjs`, `tests/e2e/mt-pending-sheet.mjs`.
* **UI polish batch 1** (owner 2026-12-15 17:48, UI only, logic unchanged; findings MT-01…MT-20 of the 15 Dec audit): the subtitle shows
  the whole journey Rack → Assembly → Mechanical → Electrical → Trial → Ready (`mtPolish.js`); a summary tile tap scrolls the list into view
  (`jumpToList`); rack states read Empty · Filled · In assembly · Assembled and the tile is **Waiting release**; the Accept screen marks
  **Signed ✓** when the pen lifts (`SignaturePad` `onInk`; Save Signature unchanged); the Trial Certificate phone step bar has named 44 px
  chips. Test `tests/mtUiPolish1.test.mjs`.
* **Use my saved signature** (owner 2026-12-17 14:04): the shared `SignaturePad` takes `offerSaved`, set ONLY on the Accept signature
  box (`MachinePage.jsx`). Never on the Trial Certificate pads (Trial By / Check By / Assisted By are different people — coordinator
  decision 2026-12-17; guarded in `tests/savedSignature.test.mjs`) and never on the part-received pad. A **Save my signature** tick under the pad
  (`data-save-my-signature`, off by default) keeps the signed-in user's signature on this device (`utils/savedSignature.js`, localStorage
  `erp_saved_sig_<userId>`, no migration); next time a 56 px **Use my saved signature** button with a small preview
  (`data-use-saved-signature`) fills the pad in one tap exactly as if drawn (same strokes, same SVG, same `onInk` / Save Signature, so the
  hand-over stores what it always stored and Confirm enables as today); **Clear** draws fresh; **Forget saved signature**
  (`data-forget-saved-signature`) removes it. Only the signed-in user's own is offered (`App.jsx` `onSignerChange` sets the signer;
  sign-out or a user switch clears the previous user's; a sign-in drops anyone else's). The stored SVG is rebuilt from parsed strokes, never
  shown as raw markup. Audit `signature_saved` / `signature_used_saved`.
  Tests `tests/savedSignature.test.mjs`, `tests/e2e/saved-signature.mjs`.
* **Active Builds card restored + polished** (owner 2026-12-16 00:08 / 00:12: "the earlier card was good — improve it, don't redesign";
  "every button visible, no More menu"): the 15 Dec "⋯ More" card menu and 6-stop card journey are gone. Every action is on the card again —
  Report Issue, Put on hold / Release hold, Delete, Finish → <Dept>, **Mark jobs done · N** (`data-card-jobs`, the drawer), Customer report,
  **View pending (N)** (the sheet), serials, History (labels as renamed 2026-12-17, see the next bullet) — and the 4-step stepper Mechanical → Electrical → Trial → Ready with the
  "Assembly in progress — production stages start at Mechanical." line (`CardStepper.jsx`, moved out of `MachinePage.jsx` unchanged). Polish only (`mtPolish.css`): the row is ordered in groups
  main · work · records · danger (`data-act`, `.mt-act-sep`; each group its own row on a phone), every action 40 px (44 px touch / phone),
  10 px radius, 13 px text, 16 px line icon; Finish & Transfer stands out, Delete is last and clearly red; name 16 px / serial 12 px /
  timer 12 px with tabular numbers. Test `tests/mtCardRestore.test.mjs`.
* **One name per action + one Jobs row** (owner 2026-12-17 10:56 IST: "LIVE K LIA HA HE"; final review items 1 and 4; copy and
  layout only, same buttons, gates and handlers). **Item 1** — every card, every role, the same button names: **Put on hold** (admin
  card said "ON HOLD"; the red ON HOLD status badge / banner keeps its text), **Release hold** (admin "Release ON HOLD", staff "Resume";
  `mtUx.js` `nextStepFor`), **Accept into <Dept>** (admin "✓ Accept Machine" / "✓ Accept · release from hold"; the overdue pill still says
  ON HOLD · waiting for <Dept> to accept), **Finish → <Dept>** (admin "Finish & Transfer →", floor login "✓ Send to → <Dept>"; fallback
  "Finish & Transfer →" when no next department is known). The Finish & Transfer / Accept / hold screens themselves are unchanged.
  **Item 4** — one amber **Jobs** row per card (`.mt-jobs-row`: admin `data-card-jobs-row`, staff `data-staff-jobs-row`): the open-issue
  summary ("1 open issue · 2 owed", red), **Mark jobs done · N** (`data-card-jobs` / `data-staff-jobs`, the checklist drawer; was
  "Pending Jobs · N" / "N open jobs"), **Missing: …** (`data-card-missing`), **All jobs done · N** (`data-card-jobs-done`, was
  "Pending Jobs · all done (N)") and **View pending (N)** (`PendingJobsButton`, the sheet; was "Pending jobs (N)"). A zero count is muted
  (neutral band, grey text) but stays visible. The stepper's "N pending" chip keeps its 28 px look and gets a 44 px tap area on a phone /
  touch screen (`mtPolish.css`). Tests `tests/mtJobsRow.test.mjs`, `tests/mtCardRestore.test.mjs`, e2e `staff-hold`, `mt-pending-sheet`,
  `bom-unselected`.
* **Card fit + Delete row + plain late chip** (owner 2026-12-17 11:15 IST: "TO JITNI GALTI DIKH RAHI HE VO SAB THIK KAR DO JLDI OR
  KABHI BHI ESI GALTI DOBARA NA HO VESA KAM KARO THIK HE NA"; Live screenshot 1920, admin, "HAND MADE ROTI MAKER"; copy and layout only).
  **A** the machine code tile (`.mt-card-key`) grows with its code (44-96 px, wraps inside if very long) — the 11 px laptop type floor had
  made "HKM-15" read "ıKM-15". **B** the card action row's DOM order is the visual order — main (ON HOLD badge, Release hold, Finish,
  Accept) · During-Work / Report Issue · Put on hold · Join / Certificate · Jobs row · records (Certificate, reports, serials, History) ·
  **Delete last** on the records row (the records group always starts its own row, so Delete never sits alone on a laptop); the hold
  gate is the same, split in two (`holdActive && canReleaseMachine` / `!holdActive && canHoldMachine`). **C** the timer chip, when late,
  reads "Took 2 days 23 h · Target 1 day · 1 day 23 h late" (`cardTimerText.js`; same formatDuration numbers and late / paused rule; not
  late stays "<actual> / <target>"; the staff strip keeps "⏰ Late by <dur>"). Guards: `tests/e2e/mt-card-guards.mjs` (390 / 1366 / 1920,
  admin + staff: no clipped text in any card, Delete shares a row and is last, late chip has Target + late and no " / ", the item-1 / item-4
  names), `tests/cardTimerText.test.mjs`.
* **Machine Tracker cards batch 3** (owner 2026-12-17 14:04, UI only, same handlers and gates; `mtCards3.css`): **1** the header
  "Called" count badge sits on the button corner, clear of the word, and the phone icon is never squashed. **2** admin / super admin
  cards awaiting accept show **↩ Pull back** (`data-card-pullback`) right next to "Awaiting accept · <Dept>": the same Pull back dialog
  (`setPullBack`) and `handlePullBackHandover`, disabled with the hold message on a held machine; the Pending Acceptance list button
  stays; staff never see it. **3** phone admin card about 25 % shorter: daily-work buttons (Fill checklist, Report Issue, Put on hold,
  Join, Certificate) and the Jobs buttons up to three per row at 44 px, the ON HOLD badge beside Release hold, an empty Jobs row beside
  a lone daily button, the records Customer report · Edit serials · History · Delete in one row of four (icon over label, >= 44 px).
  **4** one name and one green style for the During-Work checklist action on every card for every role: "Fill checklist (N left)",
  or "Fill checklist" (`checklistLabel`, mtUx.js); the checklist sheet keeps its title. **5** the stepper "N pending" chip keeps its
  28 px look with a 40 px tap area on a laptop (44 px on a phone). **6** Delete never sits alone on a row (five record buttons go
  three + two). **A** an overdue Accept into <Dept> reads "· releases hold · reason needed" on the button. **B** "Mark jobs done · N"
  shows a checklist icon (⚠ when an issue is open), never the ✅ done tick. Guards: `tests/e2e/mt-card-guards-3.mjs` (390 / 768 / 1366 /
  1920, admin + staff, incl. zero overlaps between any two buttons on every card and in the page header), `tests/mtCardsBatch3.test.mjs`.
* **Machine Tracker polish 2** (owner 2026-12-15 23:37, UI only, no logic, no label changes; review items 2/3/5/6/8/9 of 16 Dec):
  **Tab order** on a card follows what you see — Finish & Transfer first, Delete last (`mtTabOrder.js`, `useMtTabOrder`; keyboard
  only, no button moves or hides); **laptop type floor** — no text under 11 px on the board (rack labels, legend, stepper labels,
  pills; `mtPolish2.css`, a floor only); **phone header** — the journey line wraps instead of "El…", the build tag runs down the right
  page gutter instead of over the header; **dark mode** — the Trial Certificate form shell is dark (the A4 preview paper and the
  signature box stay white, `index.css`), sonner toasts are dark like every dark surface, tick boxes draw dark; **one toast lane**
  (`shared/ui/toastLane.js` / `.css`, `AppToaster`) — sonner, the App toast and the tracker toast all sit top-right on a laptop / full
  width on a phone, just below the page header, stacked, with the close × inside the toast (44 px tap area); **BOM → Trial report**
  on a phone has ONE sticky bar (Save BOM): "Save trial report" sits after the sections (Cancel = leave edit mode and Close = close
  the drawer do different things, so both stay). Test `tests/mtPolish2.test.mjs` (+ `tests/bomEditTabs.test.mjs`).
* **Boarding pass on Finish & Transfer / Accept** (owner item 6, 2026-12-15 23:20, UI only, logic unchanged): both sheets open on a
  ticket (`BoardingPass.jsx`: `FinishPass`, `AcceptPass`, `data-boarding-pass`) — From → To with a big arrow, model + serial in large
  mono, Target / Actual / Status (Accept: the board's own `acceptTiming` Window / Waiting / On time · On hold), chips for the checklist,
  pending items and (Accept) the signature; dashed perforation with side notches (`boardingPass.css`), a slide-up entrance (phone: the
  shared bottom sheet; laptop replaces the pop) and the confirm button as the one wide primary action. No extra success message
  (owner rejected item 8): the existing toast + appreciation moment stay. Reduced motion: no slide. Every field, button, gate and handler unchanged. Test `tests/mtBoardingPass.test.mjs`.
* **Phone compact header** (owner approved item 4, 2026-12-15 23:20, UI only, logic unchanged): on a phone (<= 430 px) the Machine
  Tracker top bar shrinks to a slim **Machine Tracker + ⋯** strip while a finger scrolls the list down (`data-mt-hd="collapsed"`): the
  route subtitle, the Reports / Departments called / Settings row and the theme switch slide and fade away (transform + opacity only,
  nothing below moves); any scroll up, the top of the page, the **⋯** button (`ensureMoreButton`, `data-mt-hd-more`, "Show all top buttons")
  or keyboard focus brings the full bar back. Programmatic scrolls never collapse it; prefers-reduced-motion switches instantly; laptop
  and tablet unchanged. Every button keeps its own handler and gate. `installCompactHeader` (run by `useMtMotion`; `MachinePage.jsx` unchanged) / `nextHeaderCollapsed` / `createHeaderController` (`mtHeader.js`),
  `mtHeader.css`. Tests `tests/mtCompactHeader.test.mjs`, `tests/e2e/mt-compact-header.mjs`.
* **Trial Certificate fast entry** (owner 2026-12-16 10:26, UI only; power-5 video ideas 1, 2, 4, 5): in the "Parameter Set Value"
  grid (Standard and template form, desktop table) Enter moves down the same Speed column, at the column end to the top of the next
  column; Shift+Enter goes up; Enter never submits (`tcGridKeyDown`, `tcGridNextIndex`, `tcGridNav.js`). The Standard grid boxes get
  `inputMode="decimal"` (number keyboard; stored values and checks unchanged). No auto-fill. Test `tests/tcGridNav.test.mjs`.
* **Motion pack** (owner 2026-12-15 23:37, UI only, logic unchanged; scout items 1, 2, 3, 5, 7, 8): the Trial Certificate form enters /
  leaves like the other sheets (laptop dim + scale .97, phone a 24 px rise, each phone step fades up; no blur on a full-screen phone form or
  `wu-lite`); a dragged phone sheet fades its dim with the finger, rubber-bands upward and a flick closes in 140–240 ms (`installSheetGestures`,
  `sheetDimFor` / `sheetRubber` / `sheetCloseMs`, same close rules); a late ring is red at rest (no endless SVG pulse) and pulses once when a
  machine turns late, the late dot pauses off screen (`trackLate`, `mtMotionPack.js`); a summary tile tap fades the admin card list in
  (`useMtListMotion`, the shared `useRowMotion` look, decided after the commit) with a compositor-only header flash; the summary tiles show a live **+1 / −1** chip when a count changes
  from someone else's action (`<Count delta/>`, `countDelta.js`); Delay reasons and Production Rack View keep their space with a skeleton until
  they join (`.mt-idle-slot`). Reduced motion: opacity only or instant. Test `tests/mtMotionPack.test.mjs`, e2e `tests/e2e/time-ring.mjs`.
* **Colour grade + type scale** (owner 2026-12-15 23:37, CSS only, no JSX, no logic): `src/shared/ui/mt-grade.css` (imported last in
  `src/main.jsx`) + tokens in `src/world-ui.css`. One hold colour everywhere (`--hold` / `--hold-tx` / `--hold-wash` / `--hold-solid`: the
  ON HOLD tile red, AA in light and dark; dark words = the card's `--p-badTx`; time ring `.is-hold` no longer grey; dark `--bad` text comes from glass.css, #680); tracker type
  12/14/16/24 with weights 400/500/600 (the "Inter MT" face caps 700–900 at 600), nothing under 12 px; tabular figures on the whole tracker,
  slashed zero on serials; tiles and sections = 1px border + 0.05 shadow + 16px radius, no glass; spacing on 4/8/12/16/24/32. The Active
  Builds machine card's own structure/buttons are not restyled (it only inherits tokens). Test `tests/mtGrade.test.mjs`.
* **3D view of the machine** (owner approved 2026-12-06, display only): tap the machine photo on a staff card (small "3D" badge) or
  "3D view" on a board card (`Machine3DButton.jsx`) → sheet with the BOM photo first (`Machine3DSheet.jsx`); "View in 3D" (phone) or
  the open tap (laptop) lazy-loads three.js and the procedural model (`machine3dScene.js`, model in `machine3dModel.js`, part names in
  `machine3dParts.js`: Hopper, Body, Motor, Control panel). Turn only ±90° left/right with a small tilt, gentle spring back, no zoom
  (`machine3dControls.js`, tested in `tests/machine3d.test.mjs`); frames only while moving; DPR capped; reduced motion respected;
  no WebGL / context lost → the picture with one line; everything disposed on close. Checklist answers are not linked to parts, so
  labels show part names only. A real CAD/GLB can replace `machine3dModel.js` later.
* **Depth pack** (owner 2026-12-15 23:37, visual only, `mtDepth.css`, test `tests/mtDepthPack.test.mjs`): rack shelf depth (back-wall
  shadow, lit plank, filled crates raised, empty crates pressed), KPI summary tiles as raised keys (hover lift on a fine pointer, press
  on touch), staff photo tilt + sheen toward the cursor (laptop only) with the 3D chunks warmed on hover / first touch
  (`Machine3DButton.jsx`), 3D sheet poster turns away while loading + one 1.2 s camera settle (`machine3dScene.js` `settleK`).
  Off for reduced motion, `html.wu-lite` and print. Stepper beads were dropped: the Active Builds card is untouched (owner 2026-12-16 00:08).
* **Finish & Transfer** modal `MachinePage.jsx:5229` → `handleFinishTransfer` `handlers.js:297`: before-transfer checklist, **narration is required when the
  department is late**, team picker, "work this department still owes" rows `MachinePage.jsx:5349`. Haptic tap on save.
  2026-12-09 safety guards: a send from a department the machine has already left (stale popup, or the fresh DB read shows the
  stage moved on) is refused with "This machine is now in <X> — please refresh" and the list is reloaded; the double-tap lock is
  held for the whole create and freed 3 s after a success (at once on failure). Accept refuses a hand-over whose sending
  department the machine has left, with the same message, before any write. Tests: `tests/mtOutwardGuards.test.mjs`.
* **Accept** modal `MachinePage.jsx:5407` (`acceptHistoryEntry` `handlers.js:732`, `handleAcceptHandover` `:798`): **signature** (re-sign `MachinePage.jsx:5573`), optional
  password at accept, accepting team snapshot, before-accept checklist, "Verify & Accept" `MachinePage.jsx:5652`; then the department rating is computed
  (`utils/ratingLogic.js:13`).
  Guards (2026-12-07, `machine-tracker/mtGuards.js`): a **Ready** accept re-reads the machine and is refused when its Trial Certificate
  is missing (finding 5); a second person pressing Accept on a hand-over someone else already accepted only finishes the machine move —
  no second rating, checklist or jobs (finding 8).
* **During-Work Checks** `MachinePage.jsx:3609`, `:5666` → `handleSubmitDuringWorkChecklist` `handlers.js:1116` (a ✗ point needs a reason, saved with the checklist; since 2026-12-07 it no longer raises a pending job — restored as before 6 Dec, owner).
* **Report Issue** (call a department back to a machine) `MachinePage.jsx:3616`, modal `RaiseIssueModal.jsx` (moved out of `MachinePage.jsx` unchanged, 2026-12-17) → `handleRaisePendingItem` (§10).
  **Who sees the call** (owner 2026-12-14 11:57): `pending-jobs/calledJobs.js` `calledJobsFor` / `callDepartmentsFor` — the called
  department's logins (assigned + headed departments) and Admin / Super Admin always (the "My departments" view no longer hides calls
  from an Admin head): MT "Departments called" bell + panel, staff "Pending jobs for your department", and the main bell alert
  **Department called** (`dept_called`, `calledBellNotifications`, opens Machine Tracker). Live via realtime `pending_handover_items`.
  `handleRaisePendingItem` compares machine ids as strings. Test `tests/mtCallDepartment.test.mjs`.
* **Part arrived — collect from Store** (owner 2026-12-14 17:56 / 17:58): main bell alert `part_arrived` (`pending-jobs/partArrived.js`
  `partArrivedBellNotifications`, `arrivedPartLines`, `owedPartLines`, `holdingDepartment`): an open pending job with a part (Stores owed /
  not issued at BOM Outward / any job naming an item) or a BOM-short Pending Materials line of a machine in production, whose still-owed qty
  is now covered by Item Master stock (one item owed to several machines is shared out oldest first) →
  "Part arrived for <BOM> <serial>: <item> × qty — collect from Store". Seen by the department holding the machine (BOM Issued = Assembly;
  assigned + headed departments) and Admin / Super Admin; opens Machine Tracker; dismissible per alert (id = job + qty). Derived from data,
  no table, live via realtime. Test `tests/partArrivedRackRed.test.mjs`.
* **Pending job actions**: Part received / Work completed `MachinePage.jsx:1298`, `MachinePage.jsx:4608`.
* **ON HOLD / Release ON HOLD** (card buttons **Put on hold** / **Release hold** since 2026-12-17) with reason chips + "Other" `MachinePage.jsx:3640-3656`, `MachinePage.jsx:4447` (`mtUx.js:49`) → `handleSetMachineHold` `handlers.js:1239`.
  **Release only while held** (owner, 2026-12-09 09:48 IST, `src/utils/holdRule.js`): a machine ON HOLD allows ONLY Release. Start production
  (`handleStartProduction`), Change stage (`handleUpdateMachineStage`), Finish & Transfer, Accept, rack fill (`handleAssignRackSlot`), Remove from
  rack (`handleRemoveRackMachine`), send from rack (`handleReleaseHandover`), pull back / sender Undo (`handlePullBackHandover`) and the Trial
  Certificate (`handleUpdateTrialCertificate`) refuse with "Machine is on hold — release it first"; their buttons are disabled with that reason
  (`data-hold-blocked`). Release needs a written reason (trimmed, 3+ letters, `releaseReasonError`), saved in history and the audit
  (`machine_hold_released`), and is offered to every logged-in user who sees the machine (`mayReleaseHold`, `canReleaseMachine`); putting ON HOLD
  keeps its permission + department rule. In Supabase mode the database (055 trigger + 063 RPC) still limits release to Finish & Transfer /
  Update Stage holders in the machine's department — a separate migration PR is needed to open it to everyone.
  **Also blocked while held** (owner, 2026-12-09 12:09 IST, "5 नंबर वाला भी करो, 4 नंबर वाला भी"): Report Issue (`handleRaisePendingItem`
  `pending-jobs/handlers.js`, `heldRaise`), the During-Work / Before Starting Work checklist (`handleSubmitDuringWorkChecklist`, `heldCheck`,
  checks the live machine, not the copy the sheet opened with), adding a file (`handleUploadAttachment`, `heldUpload`) and removing one
  (`handleDeleteAttachment`, `heldDelete`) refuse with the same message. On screen the staff-card and desk **Report Issue** and **During-Work
  Checks** buttons, the **Take photo / Add file** buttons (input disabled) and the file / voice-note **×** are disabled with the reason
  (`data-hold-blocked` = `issue` / `checklist` / `file`). Release, viewing files and pending-job Part received / Work completed stay open.
  Tests: `tests/mtHoldBlocksMore.test.mjs`, `tests/ownerRules.test.mjs` (rule 17), e2e `staff-hold`. In Supabase mode the database does not
  refuse these writes yet (app-level rule).
* **Pull back** (sender undo within 5 minutes, before accept) `MachinePage.jsx:3696` → `handlePullBackHandover` `handlers.js:1174`; **Admin pull back** `MachinePage.jsx:4257`.
  A machine left pointing at a **cancelled** hand-over (the pull-back's machine update failed) is unlinked automatically by
  `repairCancelledHandoverLink` (run from App.jsx's stuck-repair effect next to the stuck-accept repair; audit `handover_cancel_unlinked`, 2026-12-07, finding 3).
* **Release from rack** (`handleReleaseHandover` `handlers.js:1330`).
* **Fast buttons — Accept and Finish & Transfer** (owner 2027-01-01 16:08): Confirm closes the sheet as soon as the handler has
  passed every check and starts its first write (`onStarted` → `makeFastSheet`); Accept (not Ready) shows the machine accepted on
  the card at once (`startOptimisticAccept`, put back by the handler if the save is refused); the save runs on behind a small
  "Saving…" pill (`MtSavingPill`); a failure shows a red message with **Try again** that reopens the sheet with the kept draft
  (`fastAcceptAnswer`, `fastFinishAnswer`; Finish keeps the same send key). The stored signature id is read once per user
  (`mtSigIdCache`), a first send / first accept saves its follow-up rows together (`runPendingSaves` with `together`), and the
  Take from rack chunk and `fastSave.js` (own chunk) are prefetched on idle. Accept into Ready and a resume ("Accept again") keep the old waiting sheet. Same rows, rules, audit.
* **One server call — Accept and Finish & Transfer** (owner 2027-01-01 16:08 part 2, migration 125; `oneSave.js`, own chunk):
  a first send (`finishOneSave` → `mt_finish_transfer_v1`) and a fresh accept (`acceptOneSave` → `mt_accept_handover_v1`) save
  hand-over + machine link / move + history + signature + checklist + pending jobs + rating + audit rows in ONE request and ONE
  transaction (was 6–10). SECURITY INVOKER: the caller's RLS / triggers / CHECKs decide as before (Production Head per role row, 124).
  Refused follow-up rows → the same "tap to retry" / red "not saved"; function missing → the old path (remembered, `oneSaveReady`);
  a retry of an attempted send and "Accept again" keep the old idempotent path. Tests: `tests/mtOneSaveRpc.test.mjs`, `tests/db/125_mt_one_save_rpc_tests.sql`.
  **Safety guard** (fix/scout-bugs-0102, 2027-01-02): while any of these background saves runs (`mtSaving` → `backgroundSaves` in
  `src/utils/backgroundSaves.js`) closing the tab asks "Leave site?" (`beforeunload`, on only while saving), and **Sign Out**
  (`UserProfileMenu.jsx`, `signOutAfterSaves`) shows "Saving… please wait" for up to 10 s, then asks before signing out.
* **Take from rack — receiving department** (owner 2027-01-01 09:43 + 09:51, migration 119): any login of the hand-over's
  `toDepartment` (normally Mechanical — staff and heads, `users.departments` + Accept machine) sees a big **Take from rack** button on
  its "On the rack for you" card (`data-dept-take`, `DeptTakeButton`) and, when it also sees the Rack View, on the assembled crate
  (`data-rack-take`, `CrateTakeButton`) — `src/modules/machine-tracker/deptTake.jsx`. It opens the SAME Accept popup titled
  "Take from rack <slot> and accept into <dept>" (`takeAcceptTitle`); nothing is written until Confirm Acceptance: then
  `handleTakeFromRack` (`src/modules/machine-tracker/takeFromRack.js`, audit `handover_released` + `rack_slot_released`, via
  `mt_take_from_rack`, store `takeFromRack`) releases it and the normal `handleAcceptHandover` accepts it. Cancel = nothing changes.
  Gate: `mayTakeFromRack` (`src/utils/rackTake.js`, mirrors the DB function). Without migration 119 the button hides for the tab
  (`mt_take_rpc_off`) and the old "Waiting for your head to take it" note returns. Production Head / Admin **Send off rack** unchanged.
  Tests: `tests/mechTakeFromRack.test.mjs`, `tests/db/119_mt_take_from_rack_tests.sql`, e2e `mech-take-from-rack` (390 + 1366).
* **Rack tile + rack view for the receiving department** (owner 2027-01-01 11:35): Mechanical's phone tiles are On hold · Working ·
  Sent by me · **Rack** (`DeptTiles rackTile`, `filterCss("rack")` keeps every crate); the "On the rack for you" section is now the rack
  view `RackMini` (`deptTake.jsx`, `data-rack-mini`, `data-mini-slot` / `data-mini-state`) — Empty / Filled / In assembly / Assembled,
  Take from rack only on an assembled crate waiting for this department. Phone: opens from the Rack tile (`deptPhone.css`); laptop: in place.
  Tests: `tests/deptPhone.test.mjs`, e2e `mech-take-from-rack`, `dept-phone`.
* **Assembly rack start on the crate** (owner 2027-01-01 11:05): the first-screen "Ready to assemble" cards (#756) are removed;
  the Assembly floor gets one **Go to rack** line near the top ("N to assemble on the rack", `RackJump`, `data-snx-go-rack`), every
  filled crate says **To assemble** (`data-rack-todo`) and carries **Start assembly** (`CrateStart`, `data-snx-start`, same
  `startWithChecklist` handler as the crate's Assemble) — `SonuStaff.jsx`. **Work to complete** on the department board shows each
  job once (`onceLists`, `jobWork.js`): jobs on machines in my department stay on their card only. Tests: `tests/sonuRackDirect.test.mjs`,
  `tests/mechTakeFromRack.test.mjs`, e2e `sonu-rack-direct`, `pending-stores`.
* **Change stage (admin correction)** `MachinePage.jsx:3569` (`handleStageUpdate` `MachinePage.jsx:1653` → `handleUpdateMachineStage` `handlers.js:42`).
* **Delete machine** (Super Admin only) `MachinePage.jsx:3664`, `:4439` → `handleDeleteMachine` `handlers.js:1304` (migration 060).
* **Certificate** buttons on Trial machines `MachinePage.jsx:2201`, `MachinePage.jsx:3780`, `MachinePage.jsx:3788` (§11).
* **Reports** chooser `MachinePage.jsx:1722`, `MachinePage.jsx:4292`: Company report `MachinePage.jsx:3796`, Customer report `MachinePage.jsx:3804`, On hold, Pending jobs; viewer with Print / PDF `MachinePage.jsx:4273`.
* **Rating override** (admin) → `handleOverrideRating` `handlers.js:1402` (**defined but no button passes it on**).
* **Appreciation moment** (owner approved 2026-12-06): after a **successful** Finish & Transfer, Trial → Ready send or Accept, a non-modal
  card for < 1.2 s — check badge (gold medal for Ready) turns and settles, light confetti, "Great work, <first name>!" + "Sent to Electrical ✓"
  / "Accepted into Trial ✓" / "Machine is Ready ✓", and "On time" when the department / acceptance timer was met. Never on a failed save,
  taps pass through, reduced motion = static badge (`shared/motion/appreciation.js` `appreciate`, `appreciation.css`; confetti shared with
  `utils/worldMotion.js` `addConfetti`; test `tests/appreciation.test.mjs`).
* **Offline draft** of an open Accept / Finish popup is kept on the device so a reload loses nothing (`mtDraft.js`, `MachinePage.jsx:321`);
  a drawn signature comes back only for the same signed-in user (2026-12-07).
* **Regression fixes 2026-12-07** (`mtSafety.js`, test `tests/mtRegressions.test.mjs`): two phones pressing Finish at once → the
  second is refused, no duplicate history / audit / WhatsApp; the "tap to retry" toast re-reads the hand-over (nothing saved after an
  Undo / pull-back), closes itself then, and is the only message; a rack return says "back on R-x"; Hold / Resume follows the database
  rule (receiving department no Resume); a half-saved Accept (also into Ready) can be finished / auto-repaired by anyone allowed to
  accept there; the acceptance audit is kept after a lost reply; Accept-time jobs are "raised in" the sender and identical rows kept.

**Business rules:**

* **Weekly off = Tuesday** plus admin holidays: every department timer and the acceptance timer pause on closed days
  (`utils/handoverLogic.js:43-48`, `workingMinutesBetween` `:101`; set in Settings → Department Workflow).
* **Department target time** per department (default and per BOM, `DEFAULT_DEPT_DURATIONS` `handoverLogic.js:19`; owner's target 1 day each).
* **Acceptance timeout** (default 120 min, `handoverLogic.js:41`): a machine not accepted in time is shown **ON HOLD (overdue)** (`isHoldOverdue` `:239`).
  The acceptance clock starts at `handoverClockStart(h)` = `releasedAt || sentAt`; on a rack hop it does not run while the machine
  waits on the rack (migration 036), so a released rack machine is not "Late" at once (2026-12-06).
  **The accept clock stops while the machine is ON HOLD** (owner 2026-12-11 10:36, J3): hold time never makes an accept late or
  asks for a late-acceptance reason (`acceptClockMinutes` / `isAcceptOverdue` / `acceptOverdueMinutes` / `acceptClockFor`; Accept
  screen, accept handler, cards, bell, Dashboard). Releasing the hold still asks for its reason (rule 49). Reports of past accepts keep the old clock.
* **Phone keyboard** (owner 2026-12-11, K2): on a phone a Machine Tracker box being typed in (Report Issue and every other tracker form)
  is scrolled above the soft keyboard; a bottom sheet sits above it (`mtKeyboard.js`, installed by `useMtMotion`; `--mt-kb`, phone only).
  Since 2026-12-11 (owner item 10) the Critical serials sheets, portaled to `<body>`, install the same lift (`RackCriticalSerials.jsx`).
* **Report screens on demand + phone text floor** (owner approved item 10, 2026-12-11 11:47): the Company / Customer / On-hold /
  Pending-jobs report screens load when a report opens (warmed when idle; `lazyReports.jsx`, skeleton while loading), so the
  Machine Tracker download no longer carries them (CI "Bundle budget" checks it, `scripts/lib/chunk-graph.mjs`). On a phone
  tracker text is never under 12px and sentences / form labels never under 13px (`mtMotion.css`, size only; print previews keep their scale).
  Phone taps (audit 01-phone #1/#3/#7/#9/#11): sheet boxes scroll clear of the sticky action row, the Departments Called ✕ and report ✕
  are 44 × 44, "Completed jobs" is 44px tall, and the ON HOLD sheet has a header ✕ (closes like Cancel, saves nothing).
* **Time ON HOLD does not count** (2026-12-06): the department timer, late status and overrun use `machineDeptTimer` (`handoverLogic.js`),
  which takes off the paused working minutes (`holdIntervals` / `holdPausedMinutes`, from history entries stamped `at` + `kind` by
  `handleSetMachineHold` — a release also saves `holdFrom` so a hold set before 2026-12-06 keeps its paused time — plus the live `holdAt`); a machine on hold right now has its timer frozen at `holdAt`. Used by the staff timer,
  the machine card, Finish & Transfer, the Trial certificate, the Dashboard delayed list and the Production line.
* **Near-deadline voice popup** skips machines on hold, alerts every machine that crosses the line (one combined
  "N machines need attention" alert), and stays quiet for machines the near-limit strip already shows while they are only near the limit (the step to late always alarms) (`deadlineAlertPlan`, `mtUx.js`).
  "My work today" does not count a machine on hold as late (`myWorkSummary`).
* **Working day overrides** (owner, 2026-12-06): timers count the full 24 h of every **working** day; Tuesday and holidays are
  skipped unless an admin switched that date to **Working day** (override wins over the weekly rule and the holiday list:
  `dayStatus` / `isClosedDay` in `handoverLogic.js`, `working_days` in `normalizeCalendar`). Stored at
  `settings.departmentHeads.workCalendar.working_days` (`WORK_CALENDAR_HEADS_KEY`) because `save_org_setting()` (migration 072)
  only accepts `report.master` / `departmentHeads` and Admin must be able to change it without a new migration.
  Change → `handleSetWorkingDay` (`app/App.jsx`, Super Admin / Admin with `canDo("machines","configDept")`, audit
  `work_day_override_set`). Helpers: `utils/workDays.js` (`upcomingOffDays`, `setWorkingDay`, `keepWorkCalendar`, `workDayReminders`).
* **Time shows as days and hours** (2026-12-06): from 1 day up `formatDuration` reads "1 day", "2 days 5 h"; under a day it
  keeps the short form "1h 40m", "45m".
* **One time format everywhere — Rule 1** (owner, 2026-12-07): the same machine's time reads the SAME on every screen.
  `formatDuration` (`utils/handoverLogic.js`) is the only minutes → text helper: MT card, phone strip (`shortLeft`), time ring,
  Dashboard Delayed ("Late by …", never "DELAYED"), Production Line, Report Center (minute columns read "1 day 6 h", not "1800";
  CSV / Excel keep minutes), scoreboard, A-to-Z / printed reports (the old `rptDur` is gone) and the bell / WhatsApp texts.
  All durations are WORKING minutes (work calendar), as MT. MT "Why machines got delayed" → "Late right now" counts the same
  late machines as the Today line (on hold, accept overdue or over target). Guard: `tests/oneTimeFormat.test.mjs`.
* **Calendar is fixed to IST** (Asia/Kolkata): Tuesday, holidays and midnight use `istWeekday` / `istIsoDate` / `istNextMidnight`
  (`stores/localDate.js`), so a phone set to another time zone gives the same timers.
* **Owed work stays with the raising department.** Jobs a department still owes after transfer are kind *owed* and stay on that department's list
  wherever the machine is (`handlers.js:633-671`, "Still owed" bucket).
* **Pending jobs are tracking, not gates**, except: **a machine cannot be marked Ready while it has open pending jobs**
  (Dashboard hint "Must close before Ready"; parts owed by Stores block Ready until received).
  Enforced since 2026-12-09 (owner's yes 12:14 IST, only the Trial → Ready step): `trialToReadyBlock` / `readyPendingJobsError`
  in `machine-tracker/readyRules.js` refuse the card's Finish Trial → Ready button (`MachinePage.jsx` `openFinishModal`, before the
  certificate opens), `handleFinishTransfer` Trial → Ready and `handleAcceptHandover` into Ready (a half-saved accept is only finished)
  with "Cannot move to Ready — N pending jobs still open: …". Every other stage move ignores pending jobs. Tests
  `tests/readyPendingJobs.test.mjs`, `tests/e2e/pending-blocks-ready.mjs`.
  Owner 2026-12-09 14:08 IST: **Accept into Ready never raises a new pending job** — `acceptMayRaisePending(toDepartment)` (`readyRules.js`)
  hides "Anything still pending from Trial? + Add Pending Item" on the Accept screen (`MachinePage.jsx`, `data-accept-pending`) and sends no
  rows; `handleAcceptHandover` refuses any row anyway (`readyAcceptNewJobsError`: "A machine accepted into Ready cannot get a new pending job…").
  Every other Accept keeps the box. Tests `tests/readyAcceptNoNewPending.test.mjs`, `tests/e2e/pending-blocks-ready.mjs`.
  Owner 2026-12-15 16:01 IST: **Accept into Ready is Admin / Super Admin only by default** — permission Machines → "Accept into Ready"
  (`acceptReady`, `READY_ACCEPT_ACTION`, `canAcceptIntoReady` in `handoverLogic.js`), shown in Settings → Role Management (Machine Tracker row)
  so the owner can give it to any role (or one user by override). `canAcceptHandover(canDo, "Ready")` needs it; the department board shows
  "Only an admin can accept into Ready" instead of the button; `handleAcceptHandover` refuses (`READY_ACCEPT_DENIED_TEXT`); the database
  refuses through the restrictive policy `handover_events_accept_ready` (migration 110). Every other Accept is unchanged. Tests
  `tests/readyAcceptPermission.test.mjs`, `tests/db/110_ready_accept_permission_tests.sql`, owner rule 15.
* **Ready only through the Trial Certificate** (§11).
* **Sender undo window 5 minutes** (`SENDER_UNDO_WINDOW_MS` `handoverLogic.js:353`).
* Rack slots: one machine per slot, a slot belongs to one model family, R units go in pairs (DB guards, migrations 045, 047-049).
* WhatsApp triggers (when WhatsApp is on): deadline exceeded once per handover `MachinePage.jsx:384`, transfer complete `handlers.js:572`.
* Permissions: `machines.updateStage`, `machines.finishTransfer`, `machines.accept`, `machines.configDept`, `machines.release`,
  `outward.bom`, `outward.delete`, `inward.submit`; department staff see only their own departments (migration 058).
* **Accessibility + touch pack** (owner 2026-12-15 23:37, UI only): every Machine Tracker / Pending Jobs / Trial Certificate pop-up is a
  `FocusDialog` (Tab stays inside, Esc closes where a close exists, focus returns to the opener); after Accept / Finish & Transfer
  `focusMachineCard` (`shared/ui/focusCard.js`) puts keyboard focus back on the machine card; `shared/ui/a11yTouch.css` drops
  backdrop blur on phones (≤430px) and in lite mode (`isLiteDevice`: ≤4 GB or ≤4 cores or Save-Data), gives icon / close /
  Pending Jobs remove buttons a 44 × 44 hit area (invisible `::after`, no layout change) and a ≥3:1 focus ring; no white on amber-600.

---

## 10. Pending Jobs and "Add pending" (`modules/pending-jobs/`)

**Purpose:** jobs and issues on a machine (kinds: *fault* = called back, *owed* = still owed by a department, part jobs).

* "Anything still pending?" rows in Finish & Transfer, Accept and BOM Outward (`PendingJobRows.jsx`): 📦 part rows (item + qty) and
  💬 comment rows; Edit / Remove / Save `:34-95`; per-row check points `:160`.
* **"No pending item"**: when nothing is written, the rows stay empty and nothing is created (`pendingItemsProblem` validation on the forms, `MachinePage.jsx:632`).
* `handleRaisePendingItem` `handlers.js:24`: Report Issue — call any department back to a machine; the machine does not move.
* `handleReceivePendingItem` `:108`: the responsible department records the part arrived; the receipt that completes the qty also completes the job (migration 054).
* `handleIssuePendingPart` `:292`: issue the missing part from stock to that machine (outward under the same serial), then close the job.
* `handleResolvePendingItem` `:103`: mark work completed.
* Job history line inside the machine report and the job popups (`JobHistory.jsx`).
* **Part received = fitted** (2026-12-06): a receipt the database added to stock is issued straight out to the machine
  (stock movement + BOM outward under the machine serial, audit `pending_item_fitted`; refused → `pending_item_fit_failed`
  + red toast). Toast "Part received · fitted to <machine>". Logic `planFitOnReceipt` in `pendingJobs.js`.
  With Supabase the issue is ONE database call, `fit_pending_part` (migration 078, store `fitPendingPart`), passed
  `receipt.id`: it writes the stock-out, outward row and `pending_item_fitted` audit row itself and is the permission
  check, so a Finish & Transfer-only user on their own department's job no longer has to "ask Stores". A retry
  of the same receipt returns `already_fitted` (success, nothing moves). A refusal shows the database's reason
  (`fitRpcErrorMessage`). Local mode still does the client-side stock-out (`fitCanIssue`).
* **The assigned department, the department holding the machine ("BOM Issued" = Assembly), or an admin** sees Part received /
  Work completed / Close job (`canActOnPendingJob`, restored 2026-12-07 = database `pending_can_act`); with the database a
  non-admin without departments sees no Part received, and a receiver `fit_pending_part` would refuse (`fitAllowedByDb`)
  keeps the part in stock with a plain message instead of calling it. The actor's own department is recorded
  (`pendingJobActorDepartment`; an admin without one records the machine's department, never "Admin"). **Close job** for a fully received part job still
  open (`pendingJobNeedsClose`). A refused (RLS, 0-row) update says "You can't change this job." (`explainZeroRowUpdate`).
* **2026-12-11 (owner 10:36, locked module):** a part job saved with **quantity 0** gets **Close job** too (nothing left to receive; E1).
  **Issue now**: when the receipt is refused the stock add-back is tried once and checked; a failed add-back says
  "…could NOT be put back into stock. Ask Stores to add N back.", is a failed save and audit `pending_item_issue_undo_failed` (E2,
  `pendingStockSafety.js` `returnIssuedStock`). **Part received** sends one key per dialog (`newReceiptKey`): a retry after a lost
  answer is not recorded twice (E3; DB `receive_pending_part_once`, migration 090; falls back to `receive_pending_part` without 090).
* **Checklist drawer + Mark selected done** (owner item 5, 2026-12-15 23:20, locked module, owner-approved): the drawer opened by
  **Mark jobs done · N** (`data-jobs-drawer`, `JobChecklist.jsx`: `JobsDrawerHead`, `JobChecklistGroup`, `JobsDrawerDoneBar`) shows the machine + serial once in its header (`data-jobs-drawer-head`); each row is a
  tick box + short title + one muted line department · reason (`jobCheckTitle` / `jobCheckMeta`, `jobChecklist.js`); done rows are
  struck through and dimmed; on a phone the row detail (origin, part line, check points, history) is behind **Show details**
  (`data-check-more`), on desktop it stays visible. A sticky bottom bar **Mark selected done · N** (`MarkSelectedDoneBar.jsx`,
  `data-bulk-done`) asks one remark (**What was done?**, `data-bulk-remark`; starts as "Part fully received" when every ticked row is a
  fully received part) and calls the EXISTING `handleResolvePendingItem` once per ticked row (`runMarkSelectedDone`); failures say
  NOT SAVED and stay ticked. Only rows that show today's per-row **Work completed** / **Close job** can be ticked (`jobCanBulkDone`, same
  `canCompleteJob` gate); a part still to arrive keeps **Part received**. No new database logic, no new permission. Every per-row
  button stays. The Pending Jobs tab keeps its layout. Test `tests/pendingJobsChecklist.test.mjs`.

---

## 11. Trial Certificate (`modules/trial-certificate/`)

**Purpose:** the Trial department's certificate; **a machine reaches Ready only through it.**

* Fill-in modal (`TrialCertificateModal.jsx`): steps, speeds, timings, checkpoints, draw signature `:141`, Re-draw `:134`,
  **Confirm & Transfer to Ready** / Save certificate `:397` (`handleConfirm` `:67`), Print / Save as PDF `:381`.
* Complete or correct a saved certificate later → `handleUpdateTrialCertificate` `handlers.js:15` (no stage change; audited).
* Rules (`certRules.js`, tests `tests/trialCertRules.test.mjs`): Trial → Ready over the target needs a typed reason (box on Edit and Preview, Confirm disabled until typed; none for a correction); outside tap never closes the form; signature date = `signedAt` (set once), `updatedAt` separate; a failed correction save restores the old certificate.
* Printable A4 sheet (`TrialCertificateSheet.jsx:486`), also inside the Company / Customer reports. Migration 032.
* Owner: no auto-fill of the certificate (NOT wanted).
* **SRM form, chosen per BOM** (2026-12-07; BOM → Details → "Trial certificate form" = SRM, e.g. SRM-20). Same modal, stepper, sign-off,
  preview, print, confirm / Save certificate, save path and audit as Standard; only the fields differ (`SrmCertFields`, `SrmCertFields.jsx`):
  machine & trial details, Khakhra mode (frequency / thickness × Speed 1-3, cylinder ON time / ON delay), Bhakhri mode, Trial check points
  and Machine setting & inspection (15 each, OK / NG + value, ✓ Mark all OK), electrical load, sign-off. NG needs a reason (Confirm refused,
  jump link to the row). "Copy from last SRM machine" is a button, never automatic (parameters, cylinders, electrical only). Amber
  "Usually ~N" hint vs the median of earlier SRM certificates of the BOM (never blocking). Draft autosave per machine (Draft restored · Discard).
  Print = 3 A4 pages (`SrmCertificateSheet`, `SrmCertificateSheet.jsx`) with an empty "Company authorization — sign & stamp" box.
  Rules in `srmCertRules.js` (tests `tests/srmCertRules.test.mjs`); e2e `tests/e2e/srm-trial-cert.mjs`. A Standard certificate on a BOM now
  set to SRM opens the SRM form empty (editOnly); the old data stays in `trialCertificate.legacyStandard`.
* **Phone: step by step** (owner 2026-12-14 12:16 / 12:18, layout only; Standard and SRM; `TcPhoneForm.jsx`, `tcPhoneSteps.js`,
  `useTcPhone`, `TcPhoneStepBar`, `TcPhoneModeFields`, `TcPhoneCheckPoints`, `tcStepFills`). Below 640 px the form is a full-screen sheet filled one
  small step per screen: Details → Speed 1 → Speed 2 → Speed 3 → Bhakhri → Check points → Electrical → (Inspection, SRM) → Sign. A step bar
  shows a tappable dot per step (grey empty, amber started, green full) and "Step N of M"; the footer always shows ← Back / Next (was "Next: <step> →" until 2026-12-21),
  Cancel and "Preview Certificate & Save" (the last step's Next is Preview Certificate →). Speed boxes are 2 per row, each cylinder ON TM | ON DLY,
  48 px, 16 px text, decimal keypad; co-signers fold under "+ Add co-signers (optional)". No sideways scroll. Every box writes the same path
  through the same `upd(path, value)` — saved certificates are byte-identical to the desktop form (tests `tests/trialCertPhone.test.mjs`,
  e2e `tests/e2e/trial-cert-phone.mjs`). Desktop / tablet keep the tables unchanged. The keyboard lift comes from the Machine Tracker root
  (`mtKeyboard.js`), where the modal mounts.
* **Sign-off: main signer + up to 2 optional co-signers** (owner 2026-12-09 12:22 IST, labels 13:22; Standard and SRM; OWNER-RULES #50). "Machine Set and Trial By
  (main sign)" — name + signature — is REQUIRED on Confirm / Save certificate (`tcMainSignMissing`, `TC_MAIN_SIGN_TEXT`, red box via
  `[data-tc-main-name]` / `[data-tc-main-sign]`; "I have checked" still required). "Check By Service Engineer (optional)" keeps the stored
  `checkByName` / `checkBySignature` (old data unchanged); "Assisted By (Technician) (optional)" = `helper2Name` /
  `helper2Signature` in the same certificate JSON (no migration). Sheets, prints and reports show only who signed (`tcSigners`,
  `.tc-sigs[data-tc-signers]` = 1, 2 or 3; a co-signer with a name but no signature is not shown, and the Company
  report flags it as a missing signature); the report signature register lists Check By Service Engineer / Assisted By (Technician) rows (`trialCertSignatureRows`).
  An old certificate without a main sign still opens and prints. Tests `tests/trialCertSigners.test.mjs`; e2e trial-signature-report,
  reports-pdf, srm-trial-cert.
* **Certificate follows the BOM's trial report template** (owner 2026-12-14 14:07, migration 105): when the BOM has a non-default
  template (BOM edit → Trial report) the Standard form — desktop tables (`TcTemplateFields`, `trial-certificate/TcTemplateFields.jsx`)
  and the phone steps (`ttPhoneSteps`: only enabled speeds / sections) — shows only the enabled fields with the custom labels and custom
  fields, in the BOM's order. Standard fields keep today's keys; custom values go to `cert.custom.<section>.<field>[.<speed>]`; the
  certificate carries `templateSnapshot`, and the sheet / print / reports render from it (`TcTemplateSheet`), so later template edits
  never change an old print. No template (or full form): the form and the saved certificate are exactly as before; a certificate
  without a snapshot prints as before. A correction of a saved certificate keeps the template it was filled with. SRM BOMs keep the SRM
  form. Joined trial (#617): the opening machine's BOM template is used (linked BOMs share one); a correction of a joined certificate is
  now saved on EVERY machine of the group (`tcGroupPeerIds`, `handleUpdateTrialCertificate`).
* **Paper certificate format per BOM** (owner 2027-01-02 11:32 + 11:41, no migration): BOM edit → Trial report → "Paper certificate
  format" (`BomPaperFormat`, `bom/BomPaperFormat.jsx`, loaded on demand) defines the certificate like the staff's paper sheet — title,
  header fields (typed, or filled from the machine: name, model, serial, trial date), sections = tables of rows × columns (one column =
  single-value rows; optional "Speed set" group per row; Numbers / Text / Yes / No). Add / rename / remove (asks "Are you sure?") / move
  sections, rows, columns, header fields; copy from another BOM; Undo; Cancel changes; live paper preview; "Save paper format" = the same
  `handleSaveBomTrialTemplate` (RPC `bom_save_trial_template`, outward.editBOM, audit `bom_trial_template_updated`; linked BOMs share
  it). Stored as `trialTemplate.paper` (kept by `normalizeTrialTemplate`); `{ off: true }` = standard certificate. Model:
  `utils/trialPaperFormat.js` (`pfKhakhraPreset` seed for M-20 / R-20, `pfFormatForFill`, `pfCertWithFormat`). Finish Trial → Ready:
  `TrialCertificateModal` opens `TcPaperFields` (`trial-certificate/TcPaperFields.jsx`, on demand): laptop = the paper's tables, phone =
  ONE scrolling page of per-row cards (number keypad, 48 px boxes, no steps). A joined set fills ONE certificate in its BOMs' format (the
  saved certificate's copy wins). The certificate keeps `paperFormat` + `paper.head` / `paper.cells`; trial date and sign-off keep today's
  keys. `TcPaperSheet` prints / embeds it like the paper. Old certificates, SRM BOMs and BOMs without a format: unchanged. Tests:
  tests/trialPaperFormat.test.mjs, e2e bom-paper-format.
* **Trial video before the certificate, QR on the certificate** (owner 2026-12-14 17:56, approved 17:58; migration 107; Edge Function
  `trial-video`). A NEW Trial → Ready opens on step 1 "Upload the machine's trial video" (`TcVideoGate`, `trial-certificate/TcVideoGate.jsx`):
  big "Upload trial video" (phone camera, `accept="video/*" capture="environment"`) + "Choose from gallery"; progress % and MB, "Weak Wi-Fi —
  trying again (N)…", Retry after a pause (continues where Drive stopped); "Fill trial report →" unlocks only after the upload is saved.
  The bytes go straight from the phone to Google Drive in 8 MB pieces (resumable session opened by `trial-video`; `trialVideoUpload.js`,
  `createTrialVideoUploader`), into the folder **"Trial Videos"** of the ERP's connected Drive (Settings → Data & Backup → Connect Google Drive,
  mihir.shantaz@gmail.com; created automatically inside the backup root folder). Name `<BOM> <serial> <YYYY-MM-DD>.<ext>` (`tvFileName`;
  a joined group names every machine). The file is shared **"anyone with the link can view"** (the QR must open on any phone).
  **Never blocks the factory** (rule 51): when the step opens the app asks the server (`probe`); Drive NOT connected, or the `trial-video`
  server not deployed / not reachable (asked twice) → amber "Trial video skipped — Google Drive not connected (ask Admin to connect
  mihir.shantaz@gmail.com)" (or "… the video upload service is not reachable (tell Admin)"), "Fill trial report" stays enabled, an amber
  banner stays on the form, the certificate is saved with `trialVideo: { skipped: true, reason, skippedBy, skippedAt }` (no QR) and audit
  `trial_video_skipped` is written per machine (`handleSkipTrialVideo` `handlers.js:125`). "Check again" after Admin connects Drive → the
  video is required again. When Drive IS connected the video stays required. The link
  `{ fileId, url, name, uploadedBy, uploadedAt }` is saved on `machine_log.trial_video` right after the upload, on every machine of a joined
  trial group (`handleSaveTrialVideo` `handlers.js:79`, audit `trial_video_uploaded`), and on the certificate (`trialCertificate.trialVideo`)
  at Confirm. Preview / print / reports: a QR code of the link, "Scan to watch the trial video" — since 2026-12-21 (owner 18:18) at the TOP-RIGHT of
  the details block beside Sr. No / Trial Date (`TcHeadQr`, 20 mm, page 1 on the SRM sheet; was below the signatures) (`TcVideoQr`,
  `trial-certificate/TcVideoQr.jsx`; pinned `qrcode-generator@1.4.4`, no network). A certificate without a video renders exactly as before.
  Correction form and certificate view show the video line (`TcVideoPanel`) with "Open video"; Admin / Super Admin can "Replace video"
  (audit `trial_video_replaced`). Local / offline mode (no server) has no Drive: the form opens directly as before. Rules `trialVideoRules.js`
  (tests `tests/trialVideo.test.mjs`); e2e `tests/e2e/trial-video.mjs` (Drive mocked, 390 + 1366).
* **Replace a wrong trial video** (owner 2026-12-21 15:09; §22 #117; no migration). "Replace video" (`ReplaceVideo` in
  `TcVideoGate.jsx`) on step 1 (`TcVideoGate`), the correction form and View Certificate (`TcVideoPanel`): tap → confirm INSIDE the page
  ("Replace this video? The old video will no longer be shown. It stays saved in Google Drive." · "Yes, replace" / "Keep this video"; no
  browser dialog) → "Record new video" / "Choose from gallery". Before Ready: whoever could upload (`canFinishTransfer(canDo)`, passed as
  `canUploadVideo` from MachinePage) or Admin; after Ready (`tvMachineReady`: stage Ready / status completed, any machine of a joined trial):
  Admin / Super Admin only, with a required reason (3+ letters). `handleSaveTrialVideo` checks the same gate (`tvReplaceGate`) before any write;
  the new record is current and the old one is kept under `trialVideo.superseded` (`tvSupersede`, newest first; the Drive file is never
  deleted) and never shown — screens, QR and print use only the current link. Audit `trial_video_replaced` with old + new file names
  (`details.previousName`, `newName`, `reason`). Tests `tests/trialVideoReplace.test.mjs`; e2e `tests/e2e/trial-video-replace.mjs` (390 + 1366).
* **Easy Trial Report on a phone** (owner 2026-12-21 18:15, approved: "trial repor feel karne me to bahot zyada diikat ho rahi he uske lie best
  output aaye or easy to oprate banao"; §22 #118; layout and flow only, no rule / field / permission changed, results never auto-filled).
  Below 640 px the modal loads `TcPhoneEasy.jsx` on demand (pure rules `tcPhoneEasy.js`): one thin progress bar for the whole job
  (`TcEasyProgress`, video → report steps → review, `data-tc-easy-progress`); the keyboard's Next key walks the number boxes and, after the last
  box, opens the next step; a typing step (Speed / Bhakhri / Electrical / template speeds) puts the cursor in its first empty box (`focusStep`,
  `onEnterKey`, `enterkeyhint="next"`); the main signer's NAME is offered from the login with "Your name is filled in. Change it if someone
  else did the trial." (`SignHelp`, never on SRM or a correction); a draft is kept on this phone per machine (`erp_tc_cert_draft_<id>`,
  "Draft restored · your entries are back." + Discard, `TcDraftBar`; cleared after a successful Confirm or the Esc → Discard); the review shows
  "Check before you confirm" — every step, "N of M filled", Edit jumps back (`TcPhoneReview`); Confirm without the main signer shows "Write the
  name" / "Draw the signature" under the empty box (`TcEasyErr`). Bigger targets: Next / Back 52 px, Confirm full-width 56 px, the "I have
  checked this certificate" row 52 px, Upload trial video 76 px; ticked check points turn green; motion only on the progress bar (off with
  reduced motion). Measured at 390 x 844 (`tests/e2e/trial-report-taps.mjs`): 76 screen taps → 20, 17 scrolls → 4, every one of the 50 results
  still typed by the worker. Desktop / tablet unchanged (the chunk is not loaded). Tests `tests/tcPhoneEasy.test.mjs`.
* **Faster trial video upload** (owner 2026-12-21 18:18, approved: "vide upload me bahot zyada time lag uraha he vo bhi chech kar ke thik
  karo"; §22 #118). Root cause: the upload path was already direct (phone → Google Drive resumable, 8 MB pieces, no base64, no server in
  between, the file read once by slices); the time went into the size of a phone clip (1080p / 4K at 15-50 Mbit/s = 60-190 MB for 30 s).
  A clip of 20 MB or more is first made smaller in the browser (`trialVideoShrink.jsx`, rules `trialVideoShrinkPlan.js`: 720p on the short
  side, ~2.5 Mbit/s video + 96 kbit/s sound, MediaRecorder at play speed, sound kept) with its own bar "Making the video smaller for a fast
  upload… N%", then uploaded exactly as before; used only when the result is expected ≥ 2.5x smaller; any problem (no MediaRecorder, no sound
  path, screen hidden, not smaller) → the ORIGINAL file is uploaded as before. Loaded on demand with `TcPhoneEasy.jsx`. No Edge Function or
  migration change. Measured (headless Chromium, 30 s 1080p 15.6 Mbit/s clip, Drive mocked at 5 Mbit/s uplink): 56 MB in 94.9 s → 5.8 MB
  (720p, sound kept) in 40.9 s.

---

## 12. Reports (`modules/reports/`)

**Purpose:** History & Reports page, Report Center, and the four printable machine reports.

* **History & Reports** (`HistoryPage`, nav `history`): tabs Activity Log, Purchase History, Machine History, Inventory Movement,
  Current Stock, **Low Stock report**, Vendor History, Pending History, Reports Dashboard with an auto monthly report
  (`HistoryPage.jsx:181-189`, `:924`); Reports Dashboard "Total PO Value" / "Total POs", the Monthly / Vendor-wise Purchase Value charts and the monthly report's PO totals leave
  rejected / cancelled POs out (`reportPOTotals`, `reportPOValueByVendor`, `reportMonthlyPOValue`, `reportVendorChartRows` in `poTotals.js`, rule = analytics `isCountedPO`; 2026-12-11); since owner 11:47 (2026-12-11) both charts read oldest → newest, the Vendor-wise chart is all-time from the POs (`reportVendorChartFromPOs`, the filter bar is hidden on that tab), Inward by Month shows **entries per month** with the quantity per unit in the tooltip (`reportNumbers.js`), the monthly report "Completed" counts machines completed that month, and Activity Log / "Fulfilled" / "Total Actions Logged" say **(this device)** (they read this device's audit copy); filters; CSV / Excel / PDF `:173-175` (text built in `historyExport.js`: CSV with a UTF-8 mark, Excel cells escaped); Print / Save as PDF `:115`.
* **Report Center** (`ReportCenterPage`): Production, Owner summary, Department-wise, **Where it sticks** (delays, holds, pending),
  Comments and work jobs, Machine journey, Monthly, Customer (`ReportCenterPage.jsx:52-59`); Reset filters `:461`;
  Excel/CSV download `:491` (click = Excel, Shift-click or right-click = a real `.csv`; `reportExportFileName`); Save customer PDF `:500`; department scoreboard (`utils/ratingLogic.js:100`, held time via `reportScoreboard`).
  Who sees what (`reportCenterLogic.js`, restored 2026-12-07): every role that can open Reports sees every tab (Machine journey: admins only);
  Report Master does **not** gate tabs, only the PDF buttons. Department logins see only their departments' rows; admins, Production Head
  and users with no department see all rows. "Open pending" = status open in every table; Owner summary "Active" and "Open pending items" are now-numbers, not cut by the date range (`reportNowCounts`, 2026-12-11); "Accepted late", Held handovers and the
  scoreboard share one clock (`acceptTiming`: working minutes from the release).
* **Machine reports** (`AtoZMachineReport` in `AtoZMachineReport.jsx`: company full report BOM → Ready; `MachineReports.jsx`:
  `CustomerMachineReport`, `OnHoldReport`, `PendingJobsReport`; opened from Machine Tracker → Reports chooser, §9): letterhead with
  the real logo, signatures, full trial certificate, critical serials, comments. What each shows and who can open it = **Report Master** (§17).
* **Combined report for joined machines** (2027-01-02, owner 2027-01-01 09:59 "Combined report for 2–3 joined machines"): a joined machine's
  Company / Customer report (Machine Tracker → Reports, or the card's company report) shows a **Combined report** button (`JoinedReportButton` in
  `JoinedReportButton.jsx`, added in `machine-tracker/MtRareSheets.jsx` as pure additions). It opens `CombinedMachineReport` (`CombinedMachineReport.jsx`):
  one letterhead, "Machines in this joined set", then each member's own report part (the same `AtoZMachineReport` / `CustomerMachineReport` with
  `groupPart`, so Report Master and customer locks apply) each on a new A4 page, and the joined Trial Certificate once at the end. Pure rules:
  `combinedReport.js` (`joinedReportMembers`, `canOpenCombinedReport`) and `combinedReportBuild.js` (`combinedCertPlan`, `buildCombinedReport`). Single machines: unchanged.
  Tests: `tests/combinedReport.test.mjs`, e2e `tests/e2e/combined-report.mjs`.
* Report language strings `i18n.js` (report output only).

---

## 13. Analytics (`modules/analytics/`)

**Purpose:** charts of purchases, stock and spend.

* Cards: Total PO Spend, Avg PO Value, Inventory Value, Active SKUs (`AnalyticsPage`, `AnalyticsPage.jsx:111-114`) and recharts charts.
  Since 2026-12-11: Avg PO Value is over priced POs only ("N priced POs · M without price", `avgPricedPOValue`); Inventory Value says
  "N items have no rate" when in-stock items have no purchase rate (`inventoryValue` in `poAnalytics.js`)
  (only real data; "Inventory Turnover" is shown honestly).
* 2026-12-16 (premium-polish, UI only): **Spend by Category** gives every category its own colour, fixed by name
  (`categoryColors` in `chartColors.js`; Mechanical blue, Electrical amber, R&D violet, others one validated order; only "Other"
  is grey). **PO Value by Month** has ₹ axis ticks, a tooltip with the month's ₹ and PO count (`POValueTooltip`) and solid
  bars. The Inventory Turnover Rate card is unchanged.
* Header buttons "All time", "Email Report", "Download PDF" had no click action and are now **hidden** (`tests/deadButtons.test.mjs` keeps them out until a handler exists).

---

## 14. AI Assistant (`modules/ai-assistant/`, nav `ai`)

**Purpose:** ask questions about the ERP data in plain words.

* Chat (`AIPage`, `AIPage.jsx`) sends a snapshot of items/POs/vendors/BOMs/machines/pending + the question to the Edge Function
  `supabase/functions/ai-assistant` (Gemini). Opening message lists critical items, warning items and POs awaiting approval `:17-25`.
* Quick prompts `:148` (each sends its question) and Send `:159`. The header "Reset" / "Generate Report" buttons and the Quick Actions card
  ("WA alert to vendors", "Email daily report", "Generate analytics PDF") had no click action and are **hidden** since 2026-12-06
  (`AIPage.jsx:108`, `:186`), like "Auto-create all POs". No placeholder buttons remain on this page.

---

## 15. WhatsApp (`modules/whatsapp/`, OFF in Live)

**Purpose:** a WhatsApp inbox and alerts through Chakra HQ.

* Sections Chats, Templates, AI Training, Settings (`WhatsAppPage`, `WhatsAppPage.jsx:770-774`).
* Chats: conversation list, search, thread, send text/media, 24-hour window note, approved templates outside it `:843`, `:1001`, `:1136`.
* Templates: create/manage message templates `:641`.
* AI Training: interview, test and rules for the **auto-reply agent** (`supabase/functions/whatsapp-agent`) `:1456-1557`; Test (`handleTest` `:236`).
* Settings: connection keys `:1678`, who gets alerts `:1713`, alert switches Machine issue / Transfer complete / Deadline exceeded `:1788-1790`,
  auto-reply `:1808`; Save (`handleSave` `:184`). Sending via `supabase/functions/whatsapp-send`.
* Sidebar unread badge (`app/App.jsx`, only when a key is set): polls `api/whatsapp-chats.js` every **5 minutes** (`WA_UNREAD_POLL_MS`,
  was 1 minute), only on a visible tab, one request at a time; the API gives up after 8 s (504) and, once the full body got a 400,
  sends the minimal body first instead of paying the 400 on every call (2026-12-11, owner 11:47, item 11).
* Owner: head alerts on WhatsApp are wanted **later** (max one message per head per day + one daily overview).
* **Relay security** (2026-12-11, 16-owasp #3/#4): every Vercel `api/whatsapp-*` route except the Chakra webhook calls
  `requireUser` (`api/_auth.js`): a Supabase access token verified on the server with the project URL + anon key from env,
  then `is_active_user()`; no token = 401, disabled user = 403, env missing = 500 (fails closed). `callWhatsAppFn`
  (`stores/adminApi.js`) adds the token via `whatsAppAuthHeaders`. `whatsapp-media` fetches a caller URL only when it is https on
  `chakrahq.com` (or a host in env `WA_MEDIA_HOSTS`). Tests: `tests/whatsappApiAuth.test.mjs`.

---

## 16. Audit Trail (`modules/audit-trail/`, nav `audit`)

**Purpose:** read-only view of the append-only audit log (who did what, when).

* Search, filters by user, module, action type, PO/ref, vendor (`AuditHistoryPage`, `AuditHistoryPage.jsx:338-372`), CSV / Excel export `:302-307`,
  page size and paging `:485-506`. Audit rows are stamped with the user's name by the DB (migration 074).
* **Production Head sees only his departments** (migration 088, owner 2026-12-11 10:36): a restrictive policy
  `audit_select_production_head_scope` limits a `Production Head` to his own actions, rows about his departments (details
  department / toDepartment / fromDepartment / assignedDepartment / stage / from / to, or a machineId in his scope) and rows by users of his
  departments. A Production Head with no departments sees only his own actions. Super Admin, Admin and every other role are unchanged.
  With Supabase the page shows the DB rows (read by `auditFetch.js`) plus every local row that is not yet in the DB (still syncing or a
  failed save), matched as the same action by type + ref + action within ±2 min (`mergeAuditRows` in `auditMerge.js`, 2026-12-07).
* **Audit save safety** (2026-12-07, data safety C-4, `auth/auditStore.js`): an audit row the database refuses (or a full device
  that cannot store it) is the red "Not saved" toast ("Audit", via `setAuditFailListener` in `app/App.jsx`), no longer a console line.
  With Supabase the device copy keeps the newest 2,000 rows (the database is the record); a row not yet confirmed by the database
  (`syncPending`) is never dropped. Local mode is not capped.

---

## 17. Settings (`modules/settings/`)

**Purpose:** company, PO, report, workflow, checklist, employee, notification, module and backup settings.

Tabs (`SettingsPage`, `SettingsPage.jsx:244-256`):

* **Data health** row under the header (Super Admin / Admin only, `SettingsPage.jsx:278`): same summary and sheet as the Dashboard card (§1).
* **Company**: several companies + active one, logo (`handleLogoUpload` `:87`), Save (`handleSave` `:99`).
* **Purchase Order**: the PO template panel (§7).
* **Inventory**: currency only (`:469`). Minimum stock is set per item in Item Master.
* **Department Workflow** `:489`: per-department **work-duration limits** `:517`, **acceptance timeout** `:562`, department-wise employees
  `:595` (→ `handleSaveUserDepartments` `handlers.js:124`), **working calendar: weekly off + holidays** `SettingsPage.jsx:682` with the **Upcoming off days** list (one "Working day" switch per date → `handleSetWorkingDay`), **password-at-accept** toggle `SettingsPage.jsx:735`,
  **department heads** (display names on the Dashboard; `DepartmentHeadsPanel.jsx:83`, `utils/departmentHeads.js`).
* **Department Checklists** `SettingsPage.jsx:775` (`ChecklistAdminPanel.jsx`): edit questions, preview, **switch off / restore** (never delete) →
  `handleCreateChecklistTemplate` `handlers.js:86`, `handleUpdateChecklistTemplate` `:99`, `handleDeleteChecklistTemplate` `:119` (switches off).
* **Employees** `SettingsPage.jsx:786` (`EmployeeMembersPanel.jsx`): factory worker names per department, Add, Edit, Activate/Deactivate.
* **Report Settings** `SettingsPage.jsx:360`: report logo, company line, PDF language; **Report Master** `SettingsPage.jsx:455` (`ReportMasterPanel.jsx`): which sections each report
  shows and which roles may open it (Super Admin + Admin; rules in `reports/reportMaster.js`; migration 072).
* **Notifications** `SettingsPage.jsx:795`: WhatsApp keys, owner/heads numbers, which alerts (issue raised, transfer complete, deadline exceeded, daily summary), email alerts.
* **Data & Backup** `SettingsPage.jsx:908`: Export Excel (`handleExportExcel` `SettingsPage.jsx:200`), backup download (`handleBackup` `SettingsPage.jsx:169`), **Google Drive backup**
  (Back up now, Download latest ZIP, Connect Google Drive; `DriveBackupPanel.jsx:131-141`, migration 071, `supabase/functions/drive-backup`, runs 1 PM and 9 PM IST).
* **Saving** (2026-12-07): Save Changes and the per-row saves send the live settings with only the keys this form changed
  on top (`settingsMerge.js`), so a form left open never puts back a key another admin saved. After each successful save the
  form's starting copy becomes what was just saved, so a later clear or change back in the same visit is kept. The report signature / stamp
  upload accepts images only (`imageUpload.js`). The Drive backup panel keeps polling after a failed status read (`driveBackupPoll.js`).
  A tab of a switched-off module hides with its content.
* **Modules** (super admin) `SettingsPage.jsx:903` (`ModulesPanel.jsx`) → `handleSaveModules` `handlers.js:25`.
* Admin cleanup panel (`AdminCleanupPanel.jsx`, inside Data & Backup; shows only "Data Cleanup is disabled.") → `handleAdminCleanupDone`
  `handlers.js:58` (passed in as `onDone` but never called: the panel has no button; DB function Super Admin only since migration 080); signature registration; build badge.
  Backup Now / Export Excel read fresh data from the database (`backupData.js`).
* **Daily database backup that really runs** (2026-12-11, `docs/BACKUP-RESTORE.md`): edge function `supabase/functions/db-backup`
  (pg_cron 02:17 IST, migration 095) writes a dated ZIP + manifest (rows + sha256 per table) into the private bucket
  `erp-db-backups`, newest 30 kept; workflow `db-backup.yml` (`scripts/db-backup/offsite.mjs`) keeps an off-site GitHub artifact
  (90 days) and fails red when its secret / variables are missing or point at the other ERP; `scripts/restore-from-backup.mjs`
  checks a ZIP (dry run) or restores insert-only into a scratch project (refuses Live without `--live`). Super Admin bell: red
  **"No database backup in the last 26 hours"** (`backupAlert` `src/utils/backupHealth.js`, `fetchBackupHealth`
  `src/stores/backupHealthStore.js`, RPC `db_backup_health`). Migration 094 lets Backup Now read `backup_files` (was 42501 for everyone).
* Permission `machines.configDept` gates workflow and checklist edits.

---

## 18. Users & Roles (`modules/users-roles/`)

**Purpose:** who can log in and what each role may see and do.

* **User Management** (`UserManagementPage`): create user incl. **Department Staff** with departments (`handleSave` `UserManagementPage.jsx:178`),
  Edit, **Reset password** (`handleResetPassword` `:406`), **Disable/Enable** (`handleToggleStatus` `:358`), Delete
  (`handleDelete` `:311`). Through Edge Functions `admin-create-user`, `admin-reset-password`, `admin-deactivate-user`, `admin-delete-user`.
* **User Management made robust** (2026-12-07, fix/user-management-pro): the form checks the same login rules as the server
  (`src/auth/userRules.js` ↔ `supabase/functions/*/userAdmin.js`: username 2–30 chars `a-z 0-9 . - _`, password 6–72 chars,
  no leading/trailing space, Department Staff = exactly one department); every action has a one-submit lock and re-reads the
  user list; errors show under the right field / inside the popup in plain English (no raw JSON, no false "not deployed");
  admin calls time out after 30 s. Server: create is all-or-nothing (auth user rolled back if the profile fails; a left-over
  sign-in record without a profile is cleaned up), delete refuses a user with machine-handover history (use Disable),
  a disabled login is told "Account disabled" at sign-in.
* **User Management, world-class look + flow** (2026-12-07, feat/user-mgmt-world-class; look and flow only — who may do
  what is unchanged): Add user shows the username rules live (a tick per rule, `usernameChecklist` in
  `src/auth/passwordKit.js`, proven equal to `usernameRuleError`), a password **strength bar** (`passwordStrength`, advice
  only), **show / hide**, **Generate strong password** (`generatePassword`: Word-Word-1234, crypto random, no easy digit
  runs) and **Copy username + password** (`loginShareText` + `copyText`); role and department pickers have one plain help
  line each (`roleHelp`, `DEPT_HELP` in `UserMgmtParts.jsx`). After Create, a **Login ready** card shows the username and
  password **once** with Copy (only in memory; taps on it are ignored for 0.45 s so a double tap cannot close it).
  **Reset password** = new password (same generator / copy / bar) → **Change ramesh's password?** (names the user) → the
  new login shown once, with "<name> has been signed out on all devices." (2026-12-15: reset and Disable end every
  session of that user — `endAllSessions` in the admin-* `userAdmin.js`). **Disable / Enable / Delete** each open an in-page confirm naming the person ("Ramesh Patel will
  be signed out on all devices and cannot log in"); a delete the server refuses (`has_history`) says so and offers
  **Disable instead**. The list has search (name, username, department, role), **All / Active / Disabled** chips with
  counts, a role filter, last login in plain words (`lastLoginText`), and cards with 44 px buttons below 1024 px; dialogs
  are bottom sheets on phones. Light = white + #2640B0, dark = the petrol tokens (`--p-*`). **Sign-in page**: one title +
  one next step per reason — Wrong username or password · Account disabled · No internet · Cannot reach the server ·
  Server busy · Network is slow (`LOGIN_ERRORS`, `classifyLoginError`, `loginFailure` in `src/auth/userRules.js`, from
  Supabase Auth's `invalid_credentials`, `user_banned`, 429 / 5xx and network failures); amber (not red boxes) when it is
  not the worker's fault. Tests: `tests/passwordKit.test.mjs`, browser `tests/e2e/user-lifecycle.mjs`.
* **Edit really saves** (2026-12-06): Full Name, Mobile, Role, Departments → `public.users` via `updateUserProfile` (`auth/authStore.js`,
  0 updated rows = failure); Status → `admin-deactivate-user`; New Password (only if filled) → `admin-reset-password`. Success toast only
  after every part succeeds; a failure shows the real error and keeps the old values. Rules in `auth/userEditLogic.js`
  (`planUserEdit`, `passwordError`: min 6 chars + "Confirm password" on create, error under Password).
  DB: RLS `users_update` = `is_super_admin() OR id = auth.uid()`, trigger `users_update_guard` (053).
* **Super Admin only** (Supabase mode): Add User, Edit, Reset PW, Disable/Enable and Delete are hidden for other roles, with the note
  "Only Super Admin can manage logins" (`canManageLogins`); canDo checks stay. Your own login and a Super Admin login are never
  enabled / disabled from here (`planUserEdit`; the server refuses it too). Test `tests/userEditSave.test.mjs`.
* **Role Management** (`RoleManagementPage`): Role editor: one grid (pages as rows, Can open + actions, row All/None) `RoleManagementPage.jsx:347`,
  **Copy from role** `:320`, "Sees N of 17 pages" chip, **Preview as this role** `:327`, unsaved bar, search, phone cards;
  logic `utils/roleEditor.js`. Create Role / Save Changes `RoleManagementPage.jsx:404` (`handleSave` `RoleManagementPage.jsx:110`), Delete Role `RoleManagementPage.jsx:456` (`handleDelete` `RoleManagementPage.jsx:131`),
  **Reset to Defaults** `RoleManagementPage.jsx:177` (`handleReset` `RoleManagementPage.jsx:144`).
* **Role Management — organised (feat/roles-organize, owner 2026-12-15 16:03)**: the grid is grouped by department
  (Stores & Purchase, Production, Reports & Insights, Administration, with "N of M pages on"); every switch the screens and the
  database check is now shown — **Accept machine**, **Finish & Transfer**, **Send off rack**, **Department setup** (Machine Tracker)
  and **Remove from rack** (Outward) were checked by `canDo` / `has_permission` but missing from the editor; each switch has a clear
  label + one line of help ("What these switches do"), and role-only rules nobody can switch (delete machine, serial edit, trial video
  replace, pull back, Call department view, manage logins …) show read-only as **Fixed rules**. Search finds a switch by what it does
  ("trial video", "serial"). **Compare roles** (page header): every switch × every role, read-only, sticky first column, scrolls
  sideways inside its box on a phone. Logic `auth/permissionCatalog.js` (`sectionedRows`, `searchRows`, `compareMatrix`,
  `orderedActions`), `utils/roleEditor.js` `ROLE_EXTRA_ACTIONS`. Nobody's access changed. Test `tests/permissionCatalog.test.mjs`.
* **Password rules checklist** (2026-12-15): every password box (Add, Edit, Reset) shows the rules live — 6 to 72 characters,
  "No space at the start or end" ("Both match" stays under Confirm) — the same limits as the server (`passwordChecklist` in `auth/passwordKit.js`,
  `PasswordRules` in `UserMgmtParts.jsx`). The Add / Edit form forgets a typed password when it closes. `admin-create-user` now
  creates a **Disabled** login already banned from signing in (Enable lifts it). Tests `tests/passwordKit.test.mjs`,
  `tests/userAdminHandlers.test.mjs`.
* **Multi-department worker** (feat/multi-dept-staff-0101, owner 2027-01-01 12:15 / 12:18 / 16:30 "इसको मैं 2 डिपार्टमेंट देख सकता है
  वैसा कर सकता हूँ ... लॉजिक और प्रोसेस कोई चेंज नहीं होना चाहिए"): a Department Staff login may hold 2+ departments (By job
  **Department worker** chips and **Edit user** chips; `departmentRuleError` in `auth/userRules.js` + the admin-* Edge Functions'
  `userAdmin.js` now need at least one). Such a worker gets a **Department** switch at the top of the left menu (`WorkDeptSwitch` in `app/layout/WorkDeptSwitch.jsx`, lazy-loaded by
  `Sidebar.jsx`, `data-work-dept-switch`; the menu drawer on phone) with one entry per department and a count of hand-overs waiting to accept
  (`incomingCounts` in `app/layout/workDeptCounts.js`). App.jsx hands every page the same login with `departments = [picked one]` (`workDeptView`,
  `workDeptMemory` in `app/workDepartment.js`, kept per tab in sessionStorage), so each department's screen is exactly what
  a one-department worker sees — never merged. View only: the database (my_departments(), RLS) still scopes by all his
  departments; no migration. Tests `tests/workDepartment.test.mjs`, `tests/db/118_multi_dept_staff_tests.sql`,
  `tests/e2e/multi-dept-staff.mjs`.
* **Add user by job** (feat/user-role-easy-0101, owner 2027-01-01 09:59 / 10:34 "यूज़र रोल में अच्छे से क्रिएट कर पाऊँ"; form fill
  + display only, no permission logic, no DB change): Add new user opens on the **By job** tab (`GUIDED_KIND`) with ONE question,
  **What is this person's job?** — big cards **Department worker** (Department Staff, one department), **Department head**
  (Production, one or more departments), **Store** (Store Manager), **Purchase** (Purchase Manager), **Production Head**, and
  **Admin** (Super Admin only, red **Full access** warning) (`JobPicker`, `jobChoices` / `formForJob` / `toggleJobDepartment` in
  `modules/users-roles/jobPresets.js`; a card shows only if its role exists). **Every other saved role** — custom roles made in
  Role Management included — is a card too, with its own name and description (owner 11:01 "sabkeme jo bhi role k banana chahu id
  vo id me aasani se bana sakta hu"); a role that can Accept / Finish & Transfer asks for one or more departments, a custom
  full-access role is Super Admin only. The cards + summary load on demand (`GuidedJobFields.jsx`, React.lazy, warmed up when
  User Management opens) so the page chunk stays inside its size budget. Department jobs then show the department chips.
  A read-only **This login will be able to:** box (`AbilitiesSummary`, `loginAbilities` in `loginAbilities.js`) reads the role's SAVED pages + actions
  (e.g. "See Mechanical machines · Accept · Report issue · Finish & Transfer · Hold", "Sees 1 of 17 pages"), so a Role
  Management change shows here too. Picking a job fills a strong password (shown, Copy) when the box is empty, so a Mechanical
  worker = Add User · Department worker · Mechanical · type username · Create (4 taps). **Create User** stays grey
  (`aria-disabled`) until a job is picked; a tap then says "Pick what this person does" at the cards (`jobFormError`).
  The role never starts as Admin (`EMPTY_FORM.role` = ""; Other role opens on "Pick a role…"). Saving is the existing
  `handleSave` path: a worker is saved exactly as the Department Staff form (`isStaffForm`), other jobs as Other role.
  **Department Staff** and **Other role** tabs, Role Management, Copy from role and Preview as role are unchanged. Password rules
  show only once typing starts; tabs, department chips and **Generate strong password** are ≥ 44 px. Tests
  `tests/userJobPresets.test.mjs`, browser `tests/e2e/user-create-guided.mjs` (1366 + 390).
* Owner rule: never create users or change permissions without the owner's clear yes.

---

## 19. Login

See §0. Accounts are created in User Management (no sign-up form on the login page).

* **Login ease** (ui/login-ease, owner 2026-12-09 11:29 IST; UI only, the auth call is unchanged): a **Caps Lock is on**
  note under the password (`getModifierState("CapsLock")` on key events, `role="alert"`); the username is **remembered on
  this device** after a successful sign-in only (`erp_login_username`, `REMEMBER_USER_KEY`; the password is never stored),
  pre-filled next time (also in the index.html boot copy) with a **Not you? Clear** link; a wrong login gives a small
  **form shake** (`.lg-form.is-shake`, off under reduced motion) next to the unchanged error text; Sign In shows
  **Signing in…** with a spinner and is disabled while the request runs. Tests: `tests/loginEase.test.mjs`, `tests/e2e/login-ease.mjs`.

* **Phone session safety** (`auth/sessionDecisions.js`, used by `auth/AuthContext.jsx`; fix/phone-session 2026-12-06):
  a tab refocus that re-fires SIGNED_IN for the user already on screen is ignored (`authEventAction`); a reload that fails,
  times out or returns empty roles keeps the signed-in worker and retries quietly in the background (`decideSessionLoad`,
  `quietRetryDelay`) — only a deleted profile or a disabled account signs out. "Retry" on the error screen follows the same rules.
  Sign out always clears the stored session (`erp_supabase_session`) on the device, even offline. Sign In and its loads time out
  after 15 s with "Network is slow — please try again" and the button comes back. Tests: `tests/phoneSession.test.mjs`.

* **Stay signed in until Logout** (`auth/sessionRecovery.js`, loaded on demand: `runAccountCheck`, `recoverSession`, `isRefreshRejected`;
  `auth/AuthContext.jsx` `recoverUnexpectedSignOut`; fix/idle-logout-1231, owner 2026-12-31 15:09/15:11): an idle PC / laptop
  sleep / hidden tab / network drop never brings back the login page. The 5-minute account check refreshes an expired session
  once before deciding; a SIGNED_OUT that supabase-js fires on its own (one failed refresh) is refreshed again with the last
  refresh token and, on network / 5xx / 429 trouble, retried quietly while the worker keeps working (typed input kept). Only a
  refresh token the server rejects (revoked, user banned = disabled, user deleted) or an inactive / deleted row signs out.
  Logout uses scope "local": it ends this device's session only, not every PC / phone on the same ID, and writes the
  `erp_logged_out_at` marker so another tab never reuses an older refresh token. While a dropped login is reconnected (one
  loop per tab) a sticky **"Reconnecting… your work is safe — don't close this page"** bar shows (App.jsx) and every database /
  storage / Edge Function request WAITS (`supabase/sessionGate.js`, switched on through `sessionHold` in `supabase/client.js`)
  and is sent with the fresh login — never without it; if the login is gone for good the waiting saves fail unsent.
  Tests: `tests/idleLogout.test.mjs`, `tests/idleLogoutProvider.test.mjs` (runs the real AuthProvider).

---

## 20. Data flow between modules (one picture in words)

```
Vendors ──► Order Pipeline (Low Stock ► PO ► Approve ► Order + follow-up ► Receive)
                                                   │ stock in + fills Pending Stock
Inward (manual) ─────── stock in + fills Pending Stock ┐
                                                       ▼
Item Master (stock, min, status) ◄──────── handleUpdateStock (one engine, every move)
      │                                                ▲
      ▼                                                │ stock out
BOM ─► Outward / BOM issue ─► machine on Rack or Direct Production
                   │ shortfall ─► Pending Stock     │ not-issued part ─► pending job owed by Stores
                   ▼
Machine Tracker: Rack ► Assembly ► Mechanical ► Electrical ► Trial (certificate) ► Ready
   Finish & Transfer ► Accept (signature) ► rating · Hold · Pull back · Report Issue ► Pending Jobs
                   │
                   ▼
Dashboard · Reports · Analytics · AI Assistant · Audit Trail (read)   WhatsApp alerts (optional)
```

---

## 21. Inventory correction: how stock is corrected today, and who can do it

| path | what it does | who (default) | where |
|---|---|---|---|
| Quick **Add Stock / Remove Stock** | +/− any qty, logged as Restock / Usage | `inventory.adjust` (Admin, Store Manager) | `InventoryPage.jsx:402`, `ItemDetailModal.jsx:75` |
| **Inward** (manual receipt) | + qty with vendor/invoice note | `inward.submit` | `InwardPage.jsx:67` |
| **Manual Outward** | − qty to a department/machine | `outward.manual` | `OutwardPage.jsx:225` |
| **Reverse Receive** of a PO | takes back the stock the receive added (received − pending filled), gives the filled Pending Stock rows back, PO back to ordered | Super Admin only | `OrderPipelinePage.jsx:908`, `order-pipeline/handlers.js:411` |
| **Delete PO record** | removes a test/wrong PO and its inward rows | Super Admin only | `OrderPipelinePage.jsx:916`, `order-pipeline/handlers.js:370` |
| **Undo entry** (Inward / Manual Outward) | reverses one wrong manual entry from the last 24 h (IST) with a required reason (inline confirm); the row shows struck-through "Undone by X · reason". Refused if undoing an inward would make stock negative. Skips PO-receive rows (use Reverse Receive) and BOM / machine-linked outward. Stock moves as `manual_adjustment`; marker = audit event `stock_entry_undone` (ref `inward:<id>` / `outward:<id>`), because the log tables have no UPDATE policy | super_admin / Admin with `inventory.adjust` | `shared/components/UndoEntryControl.jsx`, `utils/stockEntryUndo.js`, `inward/handlers.js:102`; test `tests/stockEntryUndo.test.mjs` |
| **Remove from rack** | returns a rack machine's materials to stock | `outward.delete` | `MachinePage.jsx:5122`, `outward/handlers.js:383` |
| Abort machine create | if a BOM issue fails half way, nothing stays issued | automatic | `outward/handlers.js:310` |
| `handleInventoryCorrection` | set stock to an exact number with a reason (`inventory_correction` audit) | Super Admin | `item-master/handlers.js:257` — called by **Correct stock** (`ItemDetailModal.jsx:793`, `handleCorrect` `:85`; shown only to Super Admin with `inventory.adjust`, `App.jsx:1344`). Since 2026-12-07 (data safety C-2) the delta starts from the stock the database holds now (re-read), the screen is reconciled after, already-equal = "nothing was changed" |
| Edit item | **cannot** change stock (metadata only) | — | `stores/itemsStore.js:358` |

Database rules (migration 074): stock changes only through `record_stock_movement` (trigger `items_stock_guard`), and each movement type is
checked against the user's permission (`stock_movement_allowed`). Stock never goes below 0 in the UI.
Since migration 087 (owner 2026-12-11 10:36, "stock goes up only through Inward / PO, and Super Admin may") a POSITIVE movement from an app
user is allowed only for: `purchase_in` (inward.submit / pipeline.receive / inventory.adjust), `manual_adjustment` (inventory.adjust), any type
for Super Admin or an `inventory.adjust` holder (Admin, Store Manager), `return_in` from `rack_remove_machine` (Remove from rack),
`purchase_in` from `receive_pending_part` (Part received), and an **undo of the caller's own issue** (BOM rollback, "Fulfill undone (not saved)",
Pending Jobs "Issue now" undo): the caller's own net issue/return movement on that item in the last 30 minutes must stay ≤ 0. A department
user's positive `production_issue` / `return_in` is refused (trigger `stock_movements_increase_guard`, helper `stock_increase_allowed`).
There is **no physical stock-count (cycle count / rack-wise count) screen** today; counting is done outside and corrected with Add/Remove Stock.

---

## 22. Things that ALREADY EXIST — do not propose as new

**Locked (2026-12-07):** every line below is an entry of `docs/FEATURES.json` (the FEATURE INVENTORY) with the UI string and
handler that must stay in `src/` (`tests/featureInventory.test.mjs`). Removing one needs the owner's recorded yes
(`scripts/logic-lock.mjs`, CLAUDE.md rule 15). A new feature adds its entry there in the same PR.

1. Low stock / critical stock status per item from stock vs minimum (`shared/format.js:21`).
1a. Vendor 1st / 2nd / 3rd preference per item (Preferred / Approved / Backup) used by PO, Low Stock and Inward (§ Item Master).
2. Minimum stock per item (Item Master form).
3. Critical / Low Stock / Safe / Idle stock (no movement 90d+) counters in Item Master.
4. Critical Stock tile and "critical stock needing purchase" list on the Dashboard.
4a. Data health self-check (Dashboard card + Settings row): flags impossible data (negative stock, duplicate codes/serials, PO lines with no qty/rate, stuck machines…), show-only.
5. Low Stock column in Order Pipeline (items below minimum without an active PO).
6. Recommended order quantity on a low-stock item (max(2×min − stock, min)).
7. Rejected PO puts the item back in Low Stock automatically.
8. Vendor PO wizard pre-filled with that vendor's preferred low-stock items.
8a. "Create draft POs for low stock": one draft PO per default vendor for all Low Stock items (qty = the Low Stock card's Recommended, max(2×min − stock, min)), Unassigned items not created (2026-12-11, §7).
9. Low Stock report tab in History & Reports.
10. AI Assistant greeting that lists critical and warning items.
11. "Can this rack crate be filled from current stock?" check on the Production Rack View.
12. Storage location per item ("Rack M-2, Bin 4"), searchable and sortable.
13. Item critical flag with tick or serial numbers at outward.
14. Item price history and Price changes report.
15. Default purchase rate that auto-fills the next PO line.
16. BOM cost from last received PO rates.
17. Excel import for items and vendors; paste-from-Excel for BOM lines.
18. Excel export of items, inward log, audit trail, reports.
19. Archive + Restore for items, vendors, BOMs and checklists (no hard delete, DB-enforced).
20. Pending Stock created automatically from BOM shortfalls.
21. Pending Stock filled automatically on Inward.
22. Pending Stock filled automatically on PO receive.
23. "All materials issued" note on the machine when shortfalls are cleared.
24. Give one line / Give All / Clear All in Pending Stock.
25. BOM issue to Rack or Direct Production.
26. Not-issued parts become jobs owed by Stores; machine can't be Ready until received.
27. Remove from rack returns materials to stock.
28. Production Rack View with physical racks, slots, Fill Rack, Assign here.
28a. Critical part serials of a machine on the rack, one tap from the rack card (read-only; owner 2026-12-10).
28b. Super Admin corrects a wrongly typed critical serial (reason, duplicate check, audit; owner 2026-12-10 14:35).
28c. Serials button on every Machine Tracker card (any stage, on hold too) with the same Super Admin correction and quick reasons (owner 2026-12-10 15:09).
28d. Admin and Super Admin edit serials on any machine, Ready too: correct, add a missing critical serial, change the MAIN machine serial (reason, duplicate check, audit; owner 2026-12-14 11:49).
29. Serial-based Start Production with "Before Starting Work" checklist.
30. Finish & Transfer with checklist, team and late narration.
31. Accept with signature, team snapshot and optional password.
32. Department rating after each accept; scoreboard in reports.
33. During-Work checks; a ✗ point keeps its reason with the checklist (no job since 2026-12-07).
34. Report Issue (call a department back).
35. Part received / Work completed / Issue missing part from stock on a pending job.
36. Owed work stays with the raising department after transfer ("Still owed").
37. ON HOLD with reason chips + Other; Release.
38. Acceptance timeout shows a machine as ON HOLD (overdue).
39. Department target times (default and per BOM).
40. Near-limit warning at 80 % of department time (once, dismissible). Time ring around the machine photo shows the share of target time used.
41. Weekly off Tuesday + holidays pause all timers.
42. Sender undo / Pull back within 5 minutes; admin pull back.
43. Admin "Change stage" correction.
44. Super Admin delete machine.
45. Machine attachments and voice notes; voice-to-text in text boxes (`voice-transcribe`).
46. "Today" line, next-step button and My work / My department views.
47. Staff My Dashboard; department staff see only their departments.
48. Delay reasons card ("Why machines got delayed").
49. Arrival alert sound on/off.
50. Ready machines popup for Admin.
51. Trial Certificate with signature; Ready only through it; editable later.
52. Company, Customer, On hold and Pending jobs PDF reports with letterhead.
53. Report Center: Owner summary, Department-wise, Where it sticks, Monthly, Machine journey, Customer.
54. Report Master: which sections each report shows and who may open it.
55. History tabs: activity, purchase, machine, inventory movement, current stock, vendor, pending.
56. Audit trail of every change, with filters and export.
57. Dashboard production line (Line + 3D view) with heads' names.
58. Dashboard KPI tiles that open their pages.
59. Recent stock movements feed.
60. PO with GST types, approval, order + ETA, follow-ups, receive.
61. PO PDF with company templates; WhatsApp PO to vendor.
62. PO Search Center.
63. Reverse Receive and Delete PO record (Super Admin).
64. Vendor on-time % and stars from real deliveries.
65. Vendor status Preferred / Under Review / Poor.
66. Roles with page access + action permissions; Reset to defaults.
67. Department Staff user type.
68. User create / edit / reset password / disable / delete.
69. Module on/off switch.
70. Department checklists admin + BOM-specific checklists + per-line check points.
71. Department employees and heads in Settings.
72. Google Drive backup twice a day + Back up now + ZIP download.
72a. Daily database backup inside Supabase (30 copies) + off-site GitHub copy + restore tool + Super Admin red bell alert after 26 h without a backup (2026-12-11).
73. WhatsApp inbox, templates, AI auto-reply agent and alert switches (OFF in Live).
74. AI Assistant chat on ERP data (Gemini).
75. Global search with voice search.
76. Light / Dark theme.
77. Offline banner; saves blocked while offline; popup drafts kept on the device.
78. Live updates from other users (realtime).
79. Double-save guard ("Already saving").
79a. One-submit lock on Submit Inward, Manual Issue Stock and BOM Rack / Direct Production (`shared/inFlightLock.js`).
79b. Phone Back with a half-filled New PO / BOM issue asks "Discard this entry?" (in-page); Inward form draft survives a refresh.
80. Haptic tap on phones.
81. Sentry error reporting.
82. Clear Demo Data (Super Admin / Admin only, Trial and Live).
83. Owner Brief card on the Dashboard (Super Admin / Admin only): Ready today, Late now + worst department, Critical / Low stock, open POs + ₹, ₹ received this week vs last week.
84. Save buttons say "Saving…" with a spinner, then "Saved ✓" for 1.2 s; bigger 40 / 44 px buttons and a 12 px text floor (§0, 2026-12-10).
85. Machine Tracker Google Sheet mirror (2026-12-10): one-way, read-only copy of Machine Tracker data into the owner's Google Sheet by an Apps Script client approved by hash (migrations 085 + 085d, `tools/mt-sheet/`, `docs/MT-SHEET-SYNC.md`). Not an ERP screen.
86. Pending part job with qty 0 can be closed; Issue now add-back is checked; Part received retry is recorded once (2026-12-11, E1-E3).
87. Accept clock stops while the machine is ON HOLD (2026-12-11, J3).
88. Machine Tracker boxes come up above the phone keyboard (2026-12-11, K2).
89. Picture pick list at BOM issue, sorted by rack / location, tap to tick, printable (2026-12-11, idea 6; read-only, §5).
90. Machine Tracker report screens load on demand; phone text floor 12 / 13 px in the tracker (2026-12-11, item 10).
91. Machine card "Pending jobs (N)" sheet (button "View pending (N)" since 2026-12-17) (parts | departments), red ON HOLD banner with department, checklist remarks that travel with the machine, Part received with serial for critical + Received by + signature (2026-12-14, owner 11:54 / 11:57; §9).
92. Active Builds card timeline: red HOLD pill (pause icon, tooltip "On hold in <dept> — <reason>") and amber "Waiting accept" / red "Accept · Late" pill right on the stuck stage (`timelineFlags`, `machine-tracker/timelineFlags.js`; 2026-12-14, owner 13:37; §9).
93. Pending Stock "Parts arrived for machines" list with Issue now + bell `parts_arrived_issue` for parts owed by Stores that are in stock again (2026-12-16, §6).
94. Machine Tracker cards: one name per action for every role (Put on hold, Release hold, Accept into <Dept>, Finish → <Dept>) and one amber Jobs row per card (Mark jobs done · N, View pending (N), Missing, All jobs done · N; zero muted, never hidden) (2026-12-17, owner 10:56; §9).
95. Machine Tracker Active Builds card fixes: the machine code tile never clips its code (e.g. HKM-15), Delete shares the records row (History · Delete, last; DOM order = visual order: main · Report · Hold · Jobs · records · Delete), and the late chip reads "Took <actual> · Target <target> · <over> late" (`cardTimerText.js`); guarded by `tests/e2e/mt-card-guards.mjs` at 390 / 1366 / 1920, admin + staff (2026-12-17, owner 11:15; §9).
96. Machine Tracker cards batch 3: Called badge clear of the word, ↩ Pull back on the awaiting-accept card (admin / super admin, same dialog and hold gate), one name + one green style "Fill checklist (N left)" for every role, overdue Accept says "· releases hold", no ✅ on Mark jobs done · N, 40 px stepper chip tap area on a laptop, phone admin card about 25 % shorter with Customer report · Edit serials · History · Delete in one compact row; guarded by `tests/e2e/mt-card-guards-3.mjs` (2026-12-17, owner 14:04; §9).
97. Machine Tracker page layout batch 3 (2026-12-17, owner 14:04; §9, display only, sections never reordered): "Machines (N) ↓" and "Rack ↓" jump chips (`MtJumpChips.jsx`, `mtJump.js` / `mtJump.css`) at the end of the admin Today row, and the same Machines chip in the staff "Your machines" panel on a phone — a tap scrolls the first Active Builds / full staff card (or the Production Rack View, `[data-mt-rack-section]`) just under the sticky header; the rack prints "Create the X BOM first" (and any other Fill Rack reason) ONCE per rack model, the model's other empty slots keep Fill Rack and a hidden copy of the line (same height, rows stay aligned) (`rackWhyFirst`, `[data-rack-fill-why-same]`); the toast lane (`src/shared/ui/toastLane.js`) re-measures when the page header / a dialog / a toast is added or resized (MutationObserver + ResizeObserver, no tap needed), the staff arrival banner joins the lane (below the header, never over the title), and with a dialog open toasts take a free band that never covers the dialog's title, ✕, signature pad or primary button (`dialogLaneTop`). BOM drawer (item 5): "Save trial report" sits inline right after step 3 on a phone too (still not sticky; Save BOM is the one sticky bar), edit mode shows ONE close control ("✕ Close"; Discard changes leaves edit mode), and the cost button reads "₹… · N prices missing" in amber (`bomCostText.js`). Guards: `tests/e2e/mt-layout-batch3.mjs` (390 / 1366 / 1920, admin + staff, Accept / Hold / Finish dialogs), `tests/e2e/bom-trial-phone.mjs` (390 / 1366), `tests/mtLayoutBatch3.test.mjs`.
98. Data-safety hunt fixes and never-again guards (2026-12-17, owner 16:40; no screen or rule changed, only the holes closed): User Management writes an audit row in BOTH modes for create, Edit (status / password parts), Delete, Disable / Enable and Reset password, never with a password value (`users-roles/userAudit.js`); PO receive fills Pending Stock with a compare-and-set write that re-reads a line changed on another device and takes only what is still short (`utils/pendingCas.js` `casPendingTake`, `stores/pendingStore.js` `fetchPendingRow`; Reverse Receive reopen is compare-and-set too); BOM-issue shortfall rows get their own database id per line even when a BOM lists one code twice (`outward/pendingIdAdopt.js`); the manual Inward row save is retried and duplicate-safe (`handleAddInward`, §3); a refused Settings save is rolled back on every page while the form keeps what was typed (`utils/settingsRollback.js`); Vendor and Item import run one at a time under an in-flight lock with per-row record locks, the vendor import window stays open with "Importing…" until done, and every row is re-checked against a FRESH list (`reclassifyImportRows`, `reclassifyItemRows`); pending auto-fill on Inward / PO receive rounds with `roundQty` like Pending Stock; the Item Master handlers check `canDo("inventory", …)` inside, and Archive / Restore of one item are locked against double runs. Guards: `tests/dataSafetyHunt17Pure.test.mjs`, `tests/dataSafetyHunt17Handlers.test.mjs`, `tests/dataWriteGuards.test.mjs` (chaukidar 26-28: pending writes are compare-and-set, inward / outward rows are retried + duplicate-safe, every User Management write audits in both modes, every import handler is locked).
99. Machine Tracker premium items (2026-12-17, owner 16:26; §9, display only): (1) one fixed line icon per department beside its name — Assembly Boxes, Mechanical Wrench, Electrical Zap, Trial Gauge, Ready BadgeCheck, Rack LayoutGrid (`STAGE_ICONS` / `stageIconColor` in `src/shared/ui/stageIcons.js` — NOT in `machineStages.js`, whose `STAGE_COLORS` are unchanged, so lucide stays out of the small machineStages / haptics chunks — drawn by `src/shared/ui/StageIcon.jsx`, 14-16 px in the department colour, `aria-hidden`; the Electrical ICON is #a16207 on light surfaces (4.92:1) and #eab308 in dark mode, the department colour elsewhere is unchanged) on the boarding pass From → To, the card stepper labels (grey until reached, like the word; not on ON HOLD), the staff header ("Your department: <icon> Mechanical") and staff card lines (in / from / to <dept>, on the rack), and the Waiting release / Ready summary tiles; (2) the part's Item Master photo (`src/shared/ui/PartThumb.jsx` + `partPhoto.js`: `inv.photo` by item code, the exact name only when no code AND only one item has that name (two items named alike → the placeholder, never the wrong photo), `safeImageSrc` — the BOM pick list's source; Machine Tracker wiring in `machine-tracker/mtPremium.jsx` (`partPhotoFor`, `MissingPhotos`) so `MachinePage.jsx` does not grow) as a 36-40 px rounded lazy thumbnail on the card "Missing: …" chip (on a phone the first part's photo only and the chip takes the widest share of the one Jobs row, so the card keeps the mt-card-guards-3 height budget; every part's photo is in the drawer and the sheet), the View pending sheet Parts side, the Mark jobs done drawer part rows, a saved Add Pending Item part row and the Part received sheet; no photo / broken → a box icon, never a broken image; no tap (no image viewer exists); (3) the signature pad draws smoother ink on screen (`src/shared/ui/inkSmooth.js`: midpoint quadratic curves, speed-based width 1.6-3.2 px) while the stored points and `<polyline>` SVG stay byte-identical. Guards: `tests/e2e/mt-premium-icons-photo.mjs` (390 / 1366 / 1920, admin + staff), `tests/mtPremiumIconsPhotoInk.test.mjs`.
100. Machine Tracker premium: Live pill + pull-to-refresh, "Part has arrived — release hold?" (2026-12-17, owner 16:26; §9, UI only). The page header shows a calm status pill (`liveChrome.js`, installed by `useMtMotion` like the compact header — MachinePage.jsx untouched for it): green "Live", amber "Reconnecting…" / "Connecting…", grey "Offline — showing saved data" (browser offline) and "Offline mode" in the localStorage build — never "Live" there. The status comes from `src/realtime/liveStatus.js` (a tiny store fed by the existing `useRealtimeTables` subscribe callback; subscription logic unchanged). On a phone (< 768 px) a pull down at the top of the page runs ONE refresh through `requestRefresh` — the realtime catch-up refetch in Supabase mode, a re-read of the saved data in the local build (App.jsx) — with the standard spinner, passive touch listeners (native scroll always wins), no sideways scroll, reduced motion respected. A machine ON HOLD with the "Material not arrived" chip (or a free-typed "part not received / waiting for parts" reason with no chip in front — any other chip such as Part defective / Waiting for QC / No power never counts, whatever its note says) whose owed part(s) are now in stock (same rule as the Part arrived bell, `pending-jobs/partArrived.js`) or were received after the hold began shows a green line "Part has arrived — you can release the hold" with a "Release hold" button that opens the EXISTING Release ON HOLD sheet (same `canReleaseMachine` gate, written reason still required; nothing auto-releases) (`holdPartArrived.js`, `PartArrivedHoldLine.jsx`, `mtPremiumLive.css`). Guards: `tests/e2e/mt-premium-live.mjs` (390 / 1366 / 1920, admin + staff), `tests/mtPremiumLive.test.mjs`.
101. A11y floor (2026-12-17, owner 16:40, hunt items 7, 8, 9, 10, 12; sizes, spacing, aria and loading order only — nothing removed, hidden or renamed): Audit Trail and Item Master sort headers are real buttons inside the `<th>` with `aria-sort` (`SortTh` in `AuditHistoryPage.jsx`, defined once outside the page); the phone bar's "More" is named "More pages" (`data-nav-more`; was "All pages", WCAG 2.5.3) and the Order Pipeline phone stage tabs are named by their visible words (full name as tooltip); page toasts of Inward, Outward, Pending Stock, Vendors, Item Master and `PurchasePage` sit in an always-present polite live region (`PageToastLive`, `src/shared/ui/PageToast.jsx`) and above the phone bottom bar (`.page-toast`); `src/shared/ui/a11y-floor.css`: no app-shell text under 12 px (sidebar ⌘K / Collapse / counts / Search / sections, bottom bar, Dashboard line chip, User Management avatar + "You") and 44 px phone targets (Audit pager / Rows per page / sort headers, Outward BOM ⋮ + Clear, Vendors card icons, Settings fields, WhatsApp tabs / icons / search, User Management search field fills its box). Sort header buttons inherit the `<th>`'s case, weight and spacing (Audit Trail stays normal case, Item Master uppercase, as before). Outward BOM card head on a phone: 8 px gaps and the ⋮ reaches into the card padding, so the BOM name stays on one line next to the 44 px ⋮. Speed: the login card fades in from opacity .01 (not 0) so the card text is the login's LCP instead of the build badge; the Dashboard festive snow is drawn with CSS gradients (same dots; the SVG tiles are gone, one colour variable per theme, file smaller than before) so it is never the LCP image. Guards: `tests/a11yFloor.test.mjs`, `tests/e2e/a11y-floor.mjs` (every non-Machine-Tracker page, admin / store / staff, 390 · 1366 · 1920).
102. Scale to 200 users, phase 1 (2026-12-17, owner 16:45 / 18:22; client side only, same screens, §2 Live updates): realtime reconnect jitter, catch-up 0–5 s jitter + 60 s gap (pull-to-refresh runs at once), per-refetch 1–2 s coalescing, a tab hidden 2 min leaves the channel and rejoins + catches up, idle cache writes, settings `updated_at` probe, account focus re-check throttled to 5 min while every visible 5-min timer tick still checks (deactivated user out within 5 min). `realtime/scale.js`, `utils/idleCache.js`, `utils/settingsStamp.js`, `auth/sessionDecisions.js`; tests `tests/scale200Phase1.test.mjs`, e2e `hidden-tab-catchup`.
103. Self-healing errors (2026-12-17, owner 16:29 / 16:32; UI / infra only, PR #698): the one stale-build reload never runs while a dialog / sheet / drawer is open or typed input is on screen ("New version ready — tap to refresh" instead), at most once per 5 min per tab, then "Updated to the latest version"; `vite:preloadError` is handled too; a page render crash shows "Fixing this page…" and remounts once after 1 s; waking after > 2 min hidden or "online" reconnects a dropped realtime socket (same channel; the catch-up is also the pull-to-refresh refresher of #100); every heal is reported to Sentry tagged `self_heal=true` (info level; `realtime_reconnect` is a breadcrumb only for the EXPECTED rejoin after #102's hidden-tab pause — `isExpectedRealtimeRejoin` — and otherwise at most one event per tab per 10 min, `reconnectReport`). Details under "Crash safety" above. Guards: `tests/selfHeal.test.mjs`, `tests/e2e/self-heal.mjs`, `tests/e2e/self-heal-dialog.mjs`.
104. Machine Tracker "My work today" per role (2026-12-17, owner 16:34; §9, display + navigation only, no store call, no DB change, sections never reordered): a compact panel is the first block of the page (`MyWorkToday.jsx`, `myWorkToday.js`, styles at the end of `src/world-ui.css`, `mwtBuild.js` `buildMyWorkToday` / `goMyWorkRow`, `MachinePage` `mwtData` / `goMyWork`). Admin / Super Admin: Awaiting accept ("can be pulled back"; the jump button never says "Pull back") · On hold · Late ("Late in my departments" when an admin head views his departments) · Pending jobs · Racks to fill — each opens its list (new list filters `held` / `late`, labels "On hold" / "Late") and lands the first card under the header. Department worker: Waiting for you to accept · On the rack for you · In your department now — N late · Checklists to fill · Pending jobs for your department, each landing on the exact card (the late one first); several departments → one group per department. Production Head: Assembled — send from rack + pending jobs grouped per department (+ Racks to fill only with the BOM permission). A login whose departments are off the line (Stores): Parts owed to machines. A department head gets the rows INSIDE the existing "My work today" panel (one panel; its "Nothing needs your department right now." line is skipped while rows list work). Rows with 0 never show; nothing to do → "Nothing waiting for you right now ✓" (muted). Phone: one sideways-scrolling line of 44 px chips per group (standalone panel: one 44 px line, the title a small label on its left; never pushes the admin cards down). Guards: `tests/e2e/mt-my-work-today.mjs` (390 / 1366 / 1920; admin, Mechanical worker, Production Head, zero state, store), `tests/myWorkToday.test.mjs`.
105. Dashboard v2: summary sentence, one count selector (`dashCounts.js`) behind every Dashboard number, Owner Brief 7-day lines from real history, Production line track with a subtle glow (paused when the tab is hidden), cards with their KPI tiles inside, movements table / phone cards; guarded by `tests/e2e/dashboard-v2.mjs` (2026-12-17, owner; §1); the 3D view's 8 s "took too long" clock starts only once the 3D area is on screen (on a phone the v2 layout can open 3D below the screen edge; `Line3DView.jsx`, guarded by `tests/dashboard3dQuality.test.mjs` and `tests/e2e/dashboard-3d-phone.mjs`). Dashboard text never goes under 12 px (hints, codes, tags, counts were 11.5 px; `dashboard-v2.mjs` checks every width and role).
106. Optional photo at Finish & Transfer (2026-12-18, owner item 4, 11:13 IST: "optional, never mandatory"; §9). The Finish & Transfer sheet has "Add photo (optional)" (`FinishPhotoPicker` in `machine-tracker/FinishPhoto.jsx`; camera on a phone, file picker on a laptop; compressed with the existing `shrinkImageFile`; thumbnail + Remove). Confirm works exactly as before without a photo. After a successful send `saveFinishPhoto` saves it through the existing `handleUploadAttachment` (local first, Supabase `machine_attachments` + bucket `machine-attachments` when enabled, audit `attachment_uploaded`; no new table or bucket) linked to machine, department, stage and hand-over (file name `finish-photo-h<handoverId>`, `finishPhoto.js`); a failed photo shows "Photo not saved" and never undoes the transfer. The next department sees "Photo from <Dept>" (`FinishPhotoThumb`) on its incoming card and in the Accept sheet; tap opens it larger in a simple dialog. Every finish photo is listed under Stage History (`FinishPhotoHistory`) and in the machine's Attachments. Tests: `tests/finishPhoto.test.mjs`, `tests/e2e/mt-finish-photo.mjs`.
107. Called items on the card's View pending sheet (2026-12-18, owner 10:59: "पर्टिकुलर वही मशीन के पेंडिंग जॉब्स होंगे ना, वो ऊपर जो कॉल वाला है वो, तो वो अच्छे से काम कर लो"; display only, nothing removed): the sheet (`MachineJobsSheet`) opens with **Called for this machine** (`CalledInSheet.jsx`, `data-sheet-called`, rows `data-sheet-called-item`, "Called: <Dept> — <text>"). One selector for both places, so the counts never drift: `calledJobsForMachine` + `calledScopeDepartments` (`modules/pending-jobs/calledForMachine.js`) = the Called button's `calledJobsFor` (same open rule, same scope: admin `scopeMine ? myDepartments : null`, staff assigned + headed departments) narrowed to the machine with `sameId`. Actions stay where they were: **Mark done in the jobs list** opens the existing jobs drawer (same handlers, same `canDo` gates); **Show all called** (admin only, like the Called button) opens the existing Departments called panel. Guards: `tests/mtCalledInPending.test.mjs`, e2e `mt-called-in-pending` (390/1366/1920, Super Admin + Mechanical head).
108. Machine Tracker "machine journey" and internal History PDF (2026-12-18, owner 11:13 item 1 / 11:22 item 15; §9, display only, no rule or write changed): every Active Builds card on a laptop / desktop (≥ 768 px) shows ONE compact line; on a phone the line and History PDF sit inside the opened History panel instead, so phone card heights stay as on main (option B, 2026-12-18, owner decision delegated to the coordinator; `placement="history"`) — a thin strip in the department colours plus "Assembly 3 days · Mechanical 5 days" with the department icons (`machineJourney` in `machine-tracker/journey.js`, `JourneyRow` in `JourneyBar.jsx`, `journey.css`). Durations come only from recorded hand-overs (`sentAt` / `acceptedAt`, the Finish & Transfer `actualDurationMinutes`) and `departmentEnteredAt`, in working time; unknown data gives no segment (history dates are day-only and never used for a duration). Hover / tap shows the exact entered / left dates in IST. Beside it, "History PDF" (`data-card-history-pdf`; Admin, Super Admin, Production Head and department heads — `isAdminUser || isDeptHead || canDo("machines", "release")`; staff never see it) opens `HistoryPdf.jsx` (loaded on tap, portalled sheet, browser Print / Save PDF, body class `print-mt-history`): "Internal — not for customer" on every page, machine, serial, customer (trial certificate), every department step with entered / left IST, time, accepted by / finished by + signatures and over-time narration, holds with reasons (`collectHoldEvents`, now re-exported by `reports/index.js`), pending jobs and calls, checklist results, stage notes, photo thumbnails and files. It sits on the journey line, not in the records row, so Customer report · Edit serials · History · Delete stay one phone row. Tests `tests/mtJourney.test.mjs`, `tests/e2e/mt-journey-pdf.mjs`.
109. Machine Tracker quick reason chips + 🎤 (2026-12-18, owner 11:04; §9, ADD only): the same 44 px `.mtx-chip` row the Hold sheet has, now on the Release ON HOLD reason (Material arrived · Part replaced · Power back · Worker back · QC done — one answer per Hold chip; green when picked), the late Finish & Transfer "Delay reason" (Parts missing · Worker on leave · Other machine first · Took longer than planned · Part defective · No power — the first four are the labels the "Why machines got delayed" card already counts), the pending job "Completion remark" of ✓ Work completed (Fitted and tested · Part replaced · Wiring fixed · Adjusted and tested · Welding done; green) and Report an issue "What is wrong" (Part missing · Part defective · Wrong fitting · Noise or vibration · Wiring fault · Leak). A tap writes the chip into the existing free-text box (empty → the chip; text already written → "<chip> — <text>"; another chip swaps it; the same chip again takes it off), so the saved reason is plain text and every required-reason rule is unchanged (Release 3+ letters, delay reason required, remark required, issue description required). The Release box gains the same small 🎤 (`VoiceNoteRecorder` place "Release reason") the other three boxes already had. Lists in one file: `machine-tracker/reasonChips.js` (`RELEASE_REASON_CHIPS`, `FINISH_LATE_REASON_CHIPS`, `WORK_DONE_CHIPS`, `ISSUE_REASON_CHIPS`, `applyReasonChip`, `activeReasonChip`); row: `machine-tracker/ReasonChips.jsx` (`data-reason-chips` / `data-reason-chip`; the Hold sheet's own `data-hold-chip` chips are unchanged). Guards: `tests/mtReasonChips.test.mjs`, `tests/e2e/mt-reason-chips.mjs` (390 / 1366 / 1920, admin + staff).
110. Staff "Your machines" top card actions (2026-12-18, owner 11:04, Machine Tracker, phone): under the primary next step the top card shows the same buttons the full "In your department" card shows for that machine — Finish → next, Checklist, Report Issue, Mark jobs done · N, Certificate, Put on hold — in one wrapping row of icon + label buttons (44px; primary 48px; no "More" menu). Same gates (`topActs` in `MachinePage` = the full card's own expressions) and the same openers (`openFinishModal`, `openDuringWorkModal`, `setHoldModal`, the Report Issue sheet, `setJobsDrawer`, `setTrialCertModal`); `topActionsFor` (`src/modules/machine-tracker/mtTopActions.js`) decides which show, `MtTopActions.jsx` draws them. The full card further down is unchanged. Tests: `tests/mtTopActions.test.mjs`, `tests/e2e/mt-staff-top-actions.mjs` (390 + 360, Mechanical + Electrical worker, held machine).
111. One "late" count on Machine Tracker (2026-12-18, owner 11:04; §9, counts only): `lateMachines.js` is the one late list. The Today "late" chip (now `data-mt-today-chip="late"`, filter `late` = exactly these machines, header "Late"; it used to count and open the On HOLD list), the Today line, "Late right now" on the delay card, the My work summary and "My work today" (#104: its admin "Late" row and "held"/"late" filters — `mwtBuild.js` `lateList` now delegates to `lateMachines`; the staff "In your department now · N late" uses it too) all read it. The Today chip uses the same `late` filter as #104. A single card's late rule is unchanged (accept deadline passed, else over the department target); a machine on a manual ON HOLD is counted as "on hold", not late; a department counts a machine when it must act now (the receiver while a hand-over waits). The On HOLD count box is unchanged. Guards: `tests/mtLatePartsChecklist.test.mjs`, `tests/e2e/mt-late-parts-checklist.mjs`.
112. "Parts machines are waiting for" (2026-12-18, owner 11:14, finder item 7; read only): `PartsBlockingPanel.jsx` + `partsBlocking.js` on Machine Tracker — one row per part from the open owed / not-issued lines (`owedPartLines`, same as the Part arrived bell), most machines first: "Gearbox — 2 machines waiting · 1 in stock". Admin, department / production heads and Stores (`inward.submit`) see it; collapsed on a phone; tapping a part lists exactly those machines (admin filter `partWait`, "Waiting for a part") or scrolls to the first one (heads).
113. Checklist progress on the card (2026-12-18, owner 11:14, finder item 10; read only): "Fill checklist · 6/8" inside the existing Fill checklist button (the button already says "Fill checklist", so only the numbers are added) — ticked points of the latest During-Work response in the current department since the machine arrived (`checklistProgress.js`, `CkProgress.jsx`); nothing before the first response (the button already says "N left"). No new row, card height unchanged.
114. Machine Tracker phone speed (2026-12-18, owner 11:04; §9, speed and plumbing only — no rule, button, label or saved data changed): (1) the board redraws only when something it shows changed — `boardStamp.js` tracks every `useState` of `MachinePage.jsx` and the page props, and leaves out only the sheet-only states (open Finish / Accept / Hold / Pending / report sheets and their busy flags), so opening or closing a sheet no longer redraws ~1,170 components; (2) Finish & Transfer, Accept and Put / Release ON HOLD paint "Please wait…" / "Saving…" first and run the same save one frame later (`mtPaint.js` `waitForPaint`, ends after 120 ms even in a hidden tab); (3) the Active Builds list mounts 8 cards first and 12 more as the list nears the screen (was 24 / 48; search, filters, counts, the "Machines (N)" chip, Show all, Print and jump-to-machine still cover every machine); (4) each admin card has its own minute tick (`MtCardTick.jsx` + `cardClock.js`: one shared 60 s timer tells the cards 4 per task; a card is never behind the page clock), so the page minute no longer redraws every card in one go (the staff board keeps the page minute). Guards: `tests/mtPhoneSpeed.test.mjs` (incl. "the boards never read a sheet-only state"), `tests/e2e/mt-phone-speed.mjs` (render counts at 390 / 1366: ≤ 8 cards on open, a sheet open renders only the sheet, a "Saving…" frame before the hold closes with the same saved hold, no minute-tick commit redraws the whole board).
115. Machine Tracker Dispatch + gate pass (2026-12-18, owner 11:18 IST item 11: "11 NUMBER WALA KAM KAR DO … PROFESSNOL KI TARAH OPRATE HO"; §9): a Ready card has **🚚 Dispatch** (`DispatchButton`, `DispatchControls.jsx`; `canDo("machines","dispatch")`, ON by default for Super Admin, Admin, Production Head, a switch in Role Management). The Dispatch sheet (`DispatchSheet.jsx`): Customer (read-only when the Trial Certificate has it, else typed), Dispatch date (today, no future), Vehicle number (required, upper case, hint "e.g. GJ 05 AB 1234"), Driver name / phone, Transporter, Invoice / challan no., Delivery address (prefilled from the certificate's location), Machine photo (compressed, ≤ 1280 px), Notes, signature; a mistake = only that box red + shake. Confirm → the machine is **Dispatched**: it keeps status completed / stage Ready (no stage rule changed) and carries `machine.dispatch` {gatePassNo GP-<year>-NNNN, all fields, dispatchedAt, dispatchedBy}; it leaves the Active / Ready lists (`startedAll` skips `isDispatched`) and shows in the **Dispatched (N)** section (collapsed, search by customer / serial / vehicle / gate pass; `DispatchPanel`), with Print gate pass, Photo and **↩ Undo dispatch** (Admin / Super Admin, reason required, number never reused). The Production Head's staff board gets **Ready to dispatch (N)** + Dispatched. Gate pass print (`gatePassPrint.js`, A4, company letterhead from `printFormat.js` / `rptCompany`, same print-window method as the Trial Certificate): number, date, customer, address, model, serial(s), vehicle, driver, transporter, invoice, notes, signature, Prepared by; offered right after confirm and again on the dispatched card. Writes: `handleDispatchMachine` / `handleUndoDispatch` (`dispatchHandlers.js`), audit `machine_dispatched` / `machine_dispatch_undone`. Supabase: migration 114 (`machine_log.dispatch`, `machine_dispatches`, `gate_pass_counters`, `dispatch_machine` / `undo_machine_dispatch` with row lock + atomic per-year counter, guard trigger `machine_log_dispatch_guard`); local mode: `stores/dispatchStore.js` + `erp_gate_pass_seq`. Tests: `tests/mtDispatch.test.mjs`, `tests/db/114_mt_dispatch_tests.sql`, `tests/db/114_concurrent_gate_pass.sh`, `tests/e2e/mt-dispatch.mjs`.
116. Paired BOMs + join any Active Build (2026-12-21, owner 2026-12-18 19:08 "बाद में जाके एक ही मशीन बनते, TM और TR, वो अलग से ट्रायल में मर्ज होके जाना चाहिए" and 2026-12-21 11:38 "एडिट BOM में अगर मैंने ज्वाइन किया है तो ऑप्शन नहीं होना चाहिए। अगर नहीं ज्वाइन किए हुए ना तो वो मैं एक्टिव बिल्ड वाला कोई भी मशीन ज्वाइन कर सकता हूँ"; §8 BOM, §9): (1) **Always joins with BOM** on BOM Create and BOM Edit → Linked machines (`BomJoinPairSelect`, `BomJoinPairStep`, "Save pairing"; `handleSetBomJoinPair`, RPC `bom_set_join_pair`, audit `bom_join_pair_updated`, column `bom_definitions.join_pair_group`, same id on both BOMs). Machines of two paired BOMs with the SAME serial (trim, any case) are joined automatically — at issue (rack machines too) or as soon as the second machine exists / the pairing is set later: `PairedAutoJoin` (mounted once in `App.jsx`, `pairedAutoJoinPlan`, each pair tried once per session) → `handleAutoJoinPaired` (local write first, then RPC `auto_join_paired_machine`, idempotent, audit `machine_pair_auto_joined`). Their cards show NO "Join machine" / "Unjoin" (`data-paired-join-pending` "Joins <BOM> automatically" until the partner exists); to separate them remove the pairing in BOM edit first. (2) **Join any unpaired Active Build**: "Join machine" (`TrialGroupControls.jsx`, `canShowJoinMachine`; the button sits on a machine accepted in Trial — the same card as before — and on a joined machine while its group has room and an eligible machine exists, so busy phone cards do not grow a row) lists every OTHER Active Builds machine (started, not BOM Issued / Ready / sent on to Ready) whose BOM is not paired and which is not joined, in ANY department, with its department (`data-trial-join-dept`); max 3 kept; `handleJoinMachines` uses the old Trial join (`handleJoinTrialGroup`, migration 104) when every machine is accepted in Trial, otherwise RPC `join_machine_group` (audit `machine_pair_joined`, details.anyDepartment); **Unjoin** `handleLeaveMachineGroup` (Trial rules first, else RPC `leave_machine_group`) until a machine is sent on to Ready. Who: unchanged (`canJoinTrialGroup`: Finish & Transfer in Trial, Admin, Super Admin). **Safe behaviour across departments:** the group still shares ONE Trial Certificate and goes to Ready together, so Trial → Ready of a joined machine is refused with the reason ("<model> is still in Mechanical … finish it and accept it in Trial first", `joinedGroupWaitMessage`, in `openFinishModal` before the certificate opens; `finishTrialWithGroup` keeps its own unchanged refusal as the safety net) until every machine of the group is accepted in Trial. Finish / Accept in every other department and for a single machine are unchanged. (3) **Which machine it is joined with** (owner 2026-12-21 13:36 "इफ मशीन ऑलरेडी जॉइन है तो वो कार्ड में शो होना चाहिए कि कौन से मशीन के साथ जॉइन है"): every joined machine card outside a merged card (department staff cards, My work cards via `MyWorkPanel renderJoined`, a member filtered alone) shows one line per partner **"Joined with: TM15 · THEPLA MAKING MACHINE (SZTM6000625) — now in Electrical"** (`TrialGroupBadge`, `machineJoinLabel`, `joinedWhere` in `machineJoinView.js`; 12px+, 44px tap target, full card width); a tap scrolls to and highlights the partner card (`joinedJump.js`, presses "Show all" once), or says where it is when that card is not on the screen. Join / Unjoin are 44px tall. (4) **One merged card per join group in Active Builds** (owner 2026-12-21 13:42 "aapke hisab se jo best of the best he vo karo easy to oprate or easy view hona chahie or professinol hona chahie"): `JoinedGroupCard.jsx` (`joinedCardReducer` / `joinedCardElement` chained after the unchanged card `.map`; `joinedCardRows`, `mergedGroupOf` in `machineJoinView.js`) draws one card per group: 🔗 "TM15 + TR15", every member's model name and S/N; all in one department → the normal step bar, else one line per member "M-10: Mechanical"; ONE **Finish → Ready** (`data-mt-group-finish`, the existing `openFinishModal` → shared Trial Certificate → every member to Ready), enabled once every member is accepted in Trial and otherwise saying what it waits for. Below, each member keeps its own card body as a member row (same code: own Finish / Accept for its own department, Hold, Report Issue, Serials, History, History PDF, Customer report, View pending, Unjoin; only its own Finish → Ready is not drawn — `memberHidesReadyFinish`; Join shows once). Unjoin splits the card back. Rendering only: the list, counts (machines, not cards), filters, search, print and jump-to-machine are unchanged. **Safety in the database (watcher on #717):** department RLS hides a partner in another department from a scoped user, so the database itself refuses a Trial → Ready hand-over (and a stage / status change to Ready) of a joined machine while any other member is neither accepted in Trial nor already sent on (`joined_group_ready_guard` on `handover_events` and `machine_log`, 55000 "Joined machines go to Ready together: …"); scoped users read the whole group through `trial_group_members(machine_id)` (SECURITY DEFINER, caller active + `machine_in_scope`) — `groupMembersCache.js` (`useGroupMembers`, `ensureGroupMembers`, `withGroupMembers`) feeds the "Joined with: … — now in …" line and the wait check before the certificate opens. A group of ONE (partner deleted / taken off the rack) is not joined (`effGroupOf`, DB `machine_join_eff_group`): a re-issued partner joins its survivor. Without migration 115 the join calls say "This needs a database update. Ask the admin." (`needsDbUpdate`). Local mode works fully (localStorage); Supabase: migration **115** (NOT applied by the PR). Tests: `tests/mtBomJoin115.test.mjs`, `tests/db/115_mt_bom_join_pair_tests.sql`, `tests/e2e/mt-bom-join.mjs` (390 + 1366).
117. Replace a wrong trial video (2026-12-21, owner 15:09: "जो वीडियो अपलोड कर रहे हैं उसको अगर गलती से दूसरा अपलोड कर दिया हो तो वो हटाने के बाद दूसरा उसकी जगह पे अपलोड करने का ऑप्शन होना चाहिए"; §9 Trial video): "Replace video" → in-page confirm ("Yes, replace" / "Keep this video") → record or choose the correct video. Before Ready: the users who could upload (Finish & Transfer) or Admin; after Ready: Admin / Super Admin with a reason. The old Drive file is kept (listed under `trialVideo.superseded`), never shown again; the QR and print point to the new video. Audit `trial_video_replaced` with old + new names (`ReplaceVideo`, `tvReplaceGate`, `tvSupersede`, `handleSaveTrialVideo`). No migration.
118. Atomic stock saves with a retry key (2026-12-21, owner 18:36 "सब आप कर दो … जो भी करना पड़े यार प्लीज", weak point 1; behaviour and screens unchanged). With Supabase and migration 116, **Inward** (`handleInwardSave` in `inward/handlers.js`, called by `InwardPage` through `onInwardSave`), **BOM issue** (`handleAddOutwardAtomic` in `outward/handlers.js` ← `handleBOMIssueAtomic` in `OutwardPage` ← `BOMDrawer` prop `onIssueAtomic`, BEFORE its one-by-one moves) and **Give Material** on a saved Pending Stock row (`fulfilRowAtomic` inside `handleFulfillPending` / `handleFulfillGroup`, one save per row) each make ONE database call that moves the stock AND writes the register row(s) (inward_log / outward_log + pending_log shortfall rows / pending_log update or delete) in one transaction (`inward_save_atomic`, `bom_issue_atomic`, `pending_fulfil_atomic`; `stores/atomicStockStore.js`). Every call carries a fresh key (`newStockSaveKey`); a lost answer is retried up to 3 times with the SAME key, and the database returns the first answer (`duplicate`) instead of moving stock twice (`stock_save_requests`). A refusal means nothing was saved (no rollback needed; the BOM drawer still takes the new machine back out, except after a lost answer, where it asks to reload and check). The screen stock is set from the database answer (`applyServerStock`, shell key, SHELL_API 9). Same audit rows as before (`inward_manual`, `outward_bom`, `pending_fulfilled`). Local mode and a database without 116 (PGRST202) run the old path unchanged. Tests: `tests/db/116_117_weak_points_tests.sql`, `tests/atomicStockSaves.test.mjs`.
119. Audit rows cannot be forged; permission helpers closed to anon (2026-12-21, owner 18:36, weak point 4; migration 117). A signed-in caller's `audit_log` row always gets the real `user_id`, name and role from `users` ("Unknown user" when there is no users row) and the server time (`ts = now()`; the app never sends `ts`); rows without a user JWT (service role, restore tool) are kept as given. `has_permission`, `is_active_user`, `is_super_admin`, `can_view_page`: no EXECUTE for anon / PUBLIC (signed-in users and SECURITY DEFINER functions unchanged). Item-media photos: overwrite / delete already need Item Master edit (102 C), re-checked by the 116/117 DB tests.
120. Daily-sweep fixes (2026-12-21, owner 17:53; display / state only, no DB change): Machine Tracker Late list filter and the admin "My work today" Late row show `lateNow`, the exact list the Late chip counts; the Accept sheet's "already saving" answer and Take from Rack always clear their busy state (`mtReliability.js` `acceptBusyAnswer` / `withBusy`); Pending Stock failure toasts ("urgent" / "warning" / "error", e.g. "Could not issue") are red (`pending-stock/toastTone.js`); phone "My work today" strip shows a "+N ›" scroll cue (`MyWorkToday.jsx` `hiddenRight`); Dashboard 3D legend has Timer / AlertTriangle icons on Near limit / Late (colours unchanged). Guard: `tests/sweep1221.test.mjs`.
121. Phone Active Build cards (2026-12-21, owner 18:21; ≤ 767 px only, laptop unchanged): each admin Machine Tracker card is compact by default — identity, status, the ON HOLD banner, remarks and EVERY card button stay visible (owner 12-17); the stepper's circles / words open with the card's own Details toggle, rendered on phones only (`MachinePage` `cardDetails` / `toggleCardDetails`, `usePhoneWidth.js`, styles at the end of `src/world-ui.css`); the stepper's "N pending" button stays. No "More" menu. Guard: `tests/e2e/mt-phone-cards.mjs` (390 / 360 / 1366: no overlap, ≥ 2 cards in the first screen, 44 px toggle, no card button hidden, no toggle on a laptop).
122. Easy Trial Report on a phone + faster trial video + QR top-right (2026-12-21, owner 18:15 / 18:18; §11; layout, flow and upload size only — no rule, field, permission or saved shape changed; results never auto-filled): keyboard Next walks boxes and steps, login name offered as main signer, phone draft, progress bar, review list, inline errors (`TcPhoneEasy.jsx`); big clips made smaller on the phone before the Drive upload (`trialVideoShrink.jsx`); the certificate QR moved to the top-right of the details (`TcHeadQr`).
123. One Ready count everywhere + organised Active Builds (2026-12-23, owner 18:22 "14 इम्प्लीमेंट में से आपको सब जो सबसे जरूरी लगे उन्हें इम्प्लीमेंट करके लाइन में डाल दो"; MT end-to-end audit fixes 1–8, 10, 12, 13): Ready = finished and not dispatched (`utils/readyRule.js` `isReadyNow`) on the Dashboard KPI / stage chip / Production line Ready column (big number = all Ready, "N ready today" and "N dispatched" small lines), the bell, Reports ("Ready now" KPI) and the Machine Tracker Ready tile / list; an admin who is also a department head sees the factory's Ready; one Ready date "20 Dec 2026" on the admin card (`utils/readyDate.js`); Ready popup "N new Ready machine(s)"; re-tapping the selected tile keeps its list; item 3 (rack wording) dropped — owner 18:59 "do not touch the Rack View", Rack View unchanged; Ready worker sees a grey "Waiting for admin to accept" (not "for you"); card stepper starts at Assembly (5 steps, `cardSteps.js`); Active Builds card rows: one main action, work buttons, grey "Records" row (`src/mt-rows.css`) — nothing hidden; Active Builds under department headings with All / department buttons (`activeGroups.js`, stable, not a late-first reorder). Tests `tests/readyRule.test.mjs`, `tests/mtActiveGroups.test.mjs`.
124. Stock save retry key = one attempt (2026-12-24, owner 10:07 "8 no k alava jitna bhi pending kam baki he vo sab 1 hr me karo"; fix/stock-retry-keys-1224, follow-up to #118 / fix/atomic-retry-key; client only, no migration; screens unchanged). **BOM issue**: the key is built from the drawer's attempt (`bomSaveAttempt` in `bom/atomicIssue.js`: attempt id from `bomAttemptId`, kept in memory AND in localStorage per user + BOM + serial + destination so a reload / reopen of the same unsaved issue keeps it (the lost-answer hint says reload), dropped by a confirmed save incl. "Already saved" or a day old, BOM, units, serial, destination / rack slot, the user's ticked / skipped lines, required and TYPED qty) — never the issue / pending qty worked out from live stock, so a press after a lost answer and a stock reload sends the SAME key and stock is never issued twice. **Inward**: the key belongs to one form-fill attempt (`inward/inwardAttempt.js`, `InwardPage` `saveAttempt`): reused only for retries of that unsaved entry (also after a reload with the restored draft); a new attempt after a confirmed save (also "Already saved"), Clear, or an emptied form, so a genuine second identical inward is never skipped. `saveOnce` `stable` in `stores/stockSaveAttempt.js`. Tests `tests/stockRetryKeys1224.test.mjs`.
125. Ready leftovers (2026-12-24, owner 10:07 "8 no k alava jitna bhi pending kam baki he vo sab 1 hr me karo"; display / counting only): Dashboard "N ready today" = made Ready today and not dispatched (`productionLine.js`); Ready popup leaves out dispatched machines (`newReadySince`); bell Ready date "20 Dec 2026" (`bellReadyDate.js`, NotificationPanel lazy in `lazyPages.js`); Ready worker's route Accept / "to accept" leave out admin-only Trial → Ready hand-overs (`isAdminOnlyAccept`); "Active Builds N = working · to accept · on hold · waiting release" line (`activeBreakdown`); Ready card: one Ready line, done steps one green, grey row named Documents. Rack View untouched. Test `tests/readyLeftovers1224.test.mjs`.
126. Leftovers 1224b (2026-12-24, owner 10:07 "8 no k alava jitna bhi pending kam baki he vo sab 1 hr me karo"; fix/leftovers-1224b; client only, no migration): (1) Ready card — the "History PDF" button sits in the grey "Documents" row (`JourneyRow placement="docs"` in `machine-tracker/JourneyBar.jsx`; same handler, same admin / heads / release gate, 44 px on a phone; the card line on a Ready card has `noPdf`; Active Builds cards and the phone History panel unchanged); (2) Ready department login header counts the machines in Ready with `isReadyNow` ("2 machines · 1 coming"; `mtUx.js` `machinesInReady` / `readyLoginSummary`); (3) Owner Brief "machines made Ready today" = the Dashboard rule, made Ready today AND not dispatched (`ownerBrief.js` `readyNowOnDay`; the 7-day history line keeps `readyOnDay`); (4) BOM issue attempt kept 30 min (`BOM_ATTEMPT_MAX_AGE_MS`), and a normal drawer close (✕ Close / Cancel / phone Back) with no serial drops it (`closeBomAttempt`); reload-retry protection kept; (5) Live CI guards: `tests/backupDrill.test.mjs` skips the drive-backup workflow check where that workflow is absent, `tests/ownerRules.test.mjs` reads `scripts/logic-lock.mjs` only where it exists (both fully active in Trial). Rack View untouched. Tests `tests/leftovers1224b.test.mjs`, `tests/stockRetryKeys1224.test.mjs`.
127. MT bugs B (2026-12-24, owner 15:40 "जो गलती है वो ठीक भी करते जाओ बैक में"; fix/mt-bugs-b-1224; client only, no migration, no counting rule change): (1) loading cards until the first load (`dataReady`, `MtLoadingCards`); (2) Dashboard filter one-shot (`keepMtFilterRequest`); (3) Pending Jobs tile → job board (`data-pending-view`); (4) empty Active Builds "No machines in production right now · N Ready" / "No machine matches 'x'" + Clear the search; (5) banner queue (`pushBanner`, `shiftBanner`); (6) phone banner fixed above the tab bar; (7) sheet text boxes 16 px on a phone. Rack View untouched. Test `tests/mtBugsB.test.mjs`.
128. Machine Tracker bug fixes A (2026-12-24, owner chat ~15:40 "जो गलती है वो ठीक भी करते जाओ बैक में"; fix/mt-bugs-a-1224; client only, no migration; nothing hidden for any role; Rack View untouched; rule 33 wording unchanged): (1) **Finish → Ready opens the saved certificate** — the Trial Certificate modal gets `certModalSeed` (`machine-tracker/mtBugsA1224.js`): a send pre-fills `machine.trialCertificate` (else a joined partner's shared certificate, `finishCertSeed`), a new fill only when none; editOnly stays false for a send, so the video gate, over-target reason and new-fill template rule are unchanged; the "Certificate" correction is unchanged. (2) **Part received on a part already in stock** — `partReceiveRoute` (`pending-jobs/partFromStore.js`): when Item Master stock covers the owed qty (never received yet), the Part received dialog issues it with the existing Issue now handler (`handleIssuePendingPart`: stock −qty once, outward row, job completed) instead of `receive_pending_part` (which booked it into stock again, migration 058); a user who cannot issue stock (`outward.bom`) gets "already in the store — ask Stores to press Issue now"; on the store routes the receipt form (quantity box, verification, signature) is replaced by the read-only line **Issues N from stock** (`data-receive-issue-line`); tick **Came straight from the supplier** (`data-receive-from-supplier`) for a genuine new delivery → the normal Part received form, which adds only the received quantity to stock. E2e `tests/e2e/mt-part-from-store.mjs` (1440 + 390). (3) **BOM issue with a serial: Units fixed at 1** — `issueUnits` (`bom/issueUnits.js`) in `OutwardPage` and `BOMDrawer` (required = qty × units): with a serial the stepper is replaced by "Units 1 · 1 serial = 1 machine" (`data-bom-units-fixed`); planning without a serial keeps the stepper; rack sets unchanged. (4) **Card timer = the Late list rule** — the admin card timer is read at the hand-over's send time (`cardTimerAt`) and is red whenever `cardTimerLate` says so (an accept-overdue machine under its target reads "· accept late") — the same branches as the page's `todayLate` (pending hand-over: accept overdue and not waiting rack release; else over the department target); `data-card-timer-late` / `data-card-timer-sent`. (5) **Pull-back / Undo closes the cancelled send's jobs** — `handlePullBackHandover` → `closePullBackJobs`: the owed and checklist ✗ jobs with `raisedInHandoverId` = the cancelled hand-over that are still open and untouched (`pullBackJobsToClose`) are resolved with the note "Closed: the hand-over was pulled back — the next Finish & Transfer asks again" (kept in history, never deleted), audit `pending_item_closed_by_pullback`; a job with a part already received is left alone. Test `tests/mtBugsA1224.test.mjs`.
129. Machine Tracker world-class P1 (2026-12-24, owner 16:30 "पूरा मशीन ट्रैकर मुझे ए टू जेड बना के दो, इसमें बहुत ज़्यादा इम्प्रोवाइज़ कर दो, ऑपरेशन स्मूथ से लेके सब कुछ"; feat/mt-world-class-p1; client only, no migration, no rule change): Factory line (`FactoryLine`), Needs action (`NeedsAction`), card status band (`CardBand`), one page order for every role, "+N coming" on department headings, visible 12 px reasons under greyed card buttons, worker phone first-screen order, motion held while a finger is down or a sheet is open (`handsBusy`). Production Rack View untouched (position only). Tests `tests/mtFlow.test.mjs`, `tests/e2e/mt-factory-line.mjs`; the batch-3 section-order guard now pins the new order.
130. Machine Tracker structure kept + live-vision look (2026-12-25, owner 10:37 "BOM मुझे ऊपर से ही बनाना है, रैक मुझे इसके नीचे ही देखना है, वैसे ही करना है"; fix/mt-structure-vision-1225; client only, no migration, no rule change): original page order restored (Issue a BOM above the Production Rack View), Factory line + Needs action one block above the list, station circles + conveyor, `LineSummary`, `stationCaption`, `TimeRing`, Next job hero on the worker phone, heads see the block.
131. Machine Tracker polish round 2 (2026-12-25, owner 11:52 "मैकेनिकल पे क्लिक कर रहा हूँ तो नीचे का कार्ड बदल रहा है... थोड़ा कुछ जो भी हो रहा है वो अच्छे से हो, उसमें ध्यान दो आप" + "professionalism is lacking"; fix/mt-polish-1225; client only, no migration, no rule change): the selected Factory line station is filled with a bar under its name (`aria-pressed`), the Active Builds department button stays in sync both ways, a filter bar right above the cards (`FilterBar`, `filterBarView`, `MtFilterBar.jsx`) reads "Showing Mechanical · 3 machines" with ONE "Show all ×" (= tap the selected station again), same height in every state (no layout jump), the card list cross-fades (opacity, 180 ms; none under reduced motion); polish styles `mtPolish1225.css`: one 18 px section-head size, Needs action names wrap to 2 lines (no "HKM-15 · HKM…"), KPI tiles equal height with aligned label / number / caption, 8 / 12 / 16 radius scale, 44 px taps. Production Rack View untouched. Test `tests/e2e/mt-factory-line.mjs` (filter bar, sync, Show all, reduced motion).
132. Bug hunt A fixes (2026-12-25, owner 14:50 "... सब कुछ A to Z मुझे पूरी ईआरपी बढ़िया चाहिए ... कोई लॉजिक चेंज ना हो"; fix/erp-hunt-a-1225; UI / telemetry only, no rule, count, permission or saved data changed): (A1) the admin Machine Tracker "Today:" row no longer says the late count twice — "late" is left out of the TodayLine while the tappable "● N late" chip shows it (`MachinePage.jsx`, display only); (A4) self-heal reports go to Sentry Logs (`logger.info`, attributes `self_heal=true` + `self_heal_kind`, scrubbed by `scrubLog`) plus the breadcrumb, never a Sentry Issue (`shared/sentry.js` `selfHealLog`); (A5) a "Failed to fetch dynamically imported module" error is held for `CHUNK_RELOAD_GRACE_MS` only when the self-heal has just scheduled its reload (`utils/selfHealReport.js` `markChunkReloadScheduled`, set in `decideUpdateReload`) and is reported, tagged `self_heal_reload_failed`, if the page is still there after it (`beforeSendEvent`); (A6) the BOM card ⋮ (Outward + Machine Tracker "Issue a BOM") is 40 × 40 on a laptop and 44 × 44 at phone width; (A7) `window.confirm` / `alert` replaced by the in-app `ConfirmDialog` (`shared/ui/ConfirmDialog.jsx`, lazy via `ConfirmDialogLazy.jsx`: named title, red action verb, Cancel focused, Esc closes; the browser confirm is the fallback only if its chunk cannot load) for Delete company (PO settings), Switch off / Restore checklist, Remove employee — same condition, same handler — and by toasts for the Item Master / Inward / Reports / Roles messages; (A8) the Machine Tracker phone build tag moved from the card gutter to under the bottom tab bar. A3 (timeline "N pending" chip) already had a 44 px tap area (tests/e2e/mt-card-guards*.mjs), so it is unchanged. Tests: `tests/huntA1225.test.mjs`.
133. Machine Tracker Factory line v2 (2026-12-25, owner 14:48 "जो फैक्ट्री लाइन बनाई है बहुत गंदी दिख रही है" + "ये इससे नेक्स्ट लेवल हो सकता है" + "लॉजिक को ही मत बदलना"; 14:49 "इसको थोड़ा और इजी टू यूज़ बनाना"; fix/mt-factory-line-v2; client only, no migration, no rule change, same counts / lists / tap): the hollow circles + dashed conveyor became ONE solid segmented track (`mtl-track`, `src/modules/machine-tracker/mtLine2.css`, loaded with the Factory line chunk): six equal stations joined edge to edge with a chevron between them, each = name · big tabular count · amber "+N coming" beside the count · ONE status row on one baseline (red "N late", red-outline "N on hold" — every non-zero one, so a station with both shows both — else one quiet word from `stationCaption`); Ready is the green end; the selected station is tinted + ringed + a top bar (`aria-pressed`, synced with the filter bar / department buttons as before); a soft green light runs along the bottom rail (`mtl-rail`) only while machines are in production, the line is on screen (`useInView`) and the tab is visible; none under reduced motion. Phone 390: 3 × 2 grid, no arrows, status rows aligned, no sideways scroll. Two variants compared (with / without per-station load bars); the simpler one shipped. Since 15:04 (owner "decision aap lo" on "every count shows in ONE place — one clean band, then what to do, then the machines; no work or button disappears; BOM and Rack as they are"): the six summary boxes (Pending Acceptance · On HOLD · Waiting release · Active Builds · Ready · Pending Jobs) are ONE calm tappable summary line in the band (`NavSummary` → `MtNavSummary.jsx`, `mtNavCards` / `mtNavTap` in `MachinePage.jsx`; same counts, same taps, same hooks `data-mt-nav` / `data-summary-card` / `data-ready-count` / `data-active-breakdown`; the Active Builds breakdown is its tooltip); the stations ARE the Active Builds department buttons (`data-dept-chip`, `aria-pressed`, same `setDeptPick`) — the old button row is drawn only when a department has no station. Issue a BOM, Production Rack View, Today and the worker phone unchanged. Tests `tests/mtFlow.test.mjs`, `tests/e2e/mt-factory-line.mjs` (equal widths, one baseline, both chips, 44 px taps, reduced motion, flow paused off screen, 390 no overflow).
134. App-like feel, phase 1 (2026-12-25, owner 16:49 "ऐप वर्क करता है वैसे वर्क करना चाहिए, फटाफट एकदम प्रोफेशनली होना चाहिए"; 24 Dec 16:30 "लॉजिक चेंज नहीं हो रहा है तो ऐसे कर ही देने का"; feat/app-feel-1225; client only, no handler / data / permission change; measured first in /home/claude/notes/app-feel-1225.md): `src/shared/appFeel/appFeel.js` (+ `appFeelCore.js` pure helpers, `appFeel.css`), loaded lazily by `App.jsx` (`appFeelNav` ref, `startAppFeel`, `onPage(activePage)`). (1) **Back works like an app**: every page switch adds one history entry (no URL change), so the phone / browser Back goes to the previous page (Forward too) instead of leaving the ERP; a page this login cannot open is stepped over (a department login's refused "dashboard" entry is replaced). (2) **Back closes the top sheet / dialog / phone menu** (same path as Escape) and never leaves the page — opening one adds a spare entry; Machine Tracker popups and the BackGuard entry screens keep their own Back (their entries are tagged with the page: `tagState`); a spare entry left by a closed sheet is reused by the next page switch, so one Back is always one page. (3) **Scroll memory**: each page's main list keeps its scroll; coming back (Back or tab) restores it, stopping as soon as the user touches/scrolls. (4) **Instant press**: `[data-af-press]` on pointerdown (cleared on release / scroll) shows the existing press scale in the first frame (phones delay or skip `:active`), `touch-action: manipulation` on controls (no double-tap zoom), zero-specificity CSS, reduced motion = opacity dip. (5) **Installable**: `public/manifest.webmanifest` (standalone, "Shantaz ERP", 192 / 512 / maskable icons in `public/icons/`), apple-touch-icon + iOS web-app tags in `index.html`; no service worker (would fight the stale-bundle self-heal). Tests `tests/appFeel.test.mjs`, `tests/e2e/app-feel.mjs`.
135. Machine Tracker — faster open, no layout jump, view remembered (2026-12-26, owner 2026-12-25 16:49 "ऐप वर्क करता है वैसे वर्क करना चाहिए, फटाफट एकदम प्रोफेशनली होना चाहिए"; 24 Dec 16:30; 26 Dec 11:27; fix/mt-speed-cls-1225; display / perf only, no count, list rule, handler or permission change). (1) **No layout jump** (CLS at 390 / 4× CPU: Head 0.52 → 0, admin 0.075 → ≤ 0.007, worker sign-in 0.048 → 0): the header Live pill and compact-header ⋯ are placed before the first paint (`mtMotion.js` layout effects), "My work today / Your machines" (`MyWorkPanel`) is drawn with the first paint instead of joining a beat later above the board, and the "Parts machines are waiting for" (`PartsBlockingLazy.jsx`) and Dispatched (`dispatchLazy.jsx`) chunks are warmed up in the first idle moment after the Machine Tracker chunk loads, so they render with the page (chosen once per mount; the on-demand path with its reload-once guard stays). (2) **Faster open**: `liveChrome.js` writes `--mtl-head-h` only when the header height changed and a beat after the first frame (each write restyled every card). (3) **View remembered for the session** (`src/utils/mtViewMemory.js`, sessionStorage per login, try/catch): tab, list filter, department / station button, search text and a picked "My department / All departments" scope come back when you return to Machine Tracker in the same browser tab (works with the app-feel scroll memory); a one-shot Dashboard / Ready-popup request (`mtFilterRequest`) still wins; the default view stores nothing. Tests `tests/mtViewMemory.test.mjs`, `tests/e2e/mt-open-stable.mjs`.
136. A transferred machine belongs to the receiving department (2026-12-31, owner 10:13 "एक डिपार्टमेंट अगर ट्रांसफर कर दिया है तो जिसने ट्रांसफर कर दिया उसकी जिम्मेदारी खत्म हो गई है"; owner rule 53; feat/mt-receiver-owns-1231; client only, no migration): `src/utils/ownerDept.js` (`ownerDeptOf`, `pendingHandoverOf`, `sentAwayFrom`, `ownerDeptResolver`) is the one owner-department rule. Machine Tracker department buttons / headings / Factory line (count and ON HOLD dot) / Needs action / On HOLD (department login) / Today line / "In your department" use it, so Electrical → Trial waiting to accept is Trial's incoming and, past the accept window, Trial's ON HOLD (rule 33 kept), never Electrical's. Rack-parked hand-overs unchanged; admin pull-back returns it to the sender. Already following it: `lateMachines.js`, Dashboard `productionLine.js`, the bell. Tests `tests/ownerDept.test.mjs`, `tests/e2e/mt-receiver-owns.mjs`.
137. Mobile-friendly operator screens, phase 1 (2026-12-31, owner 09:46 "मोबाइल से भी ऑपरेट करेंगे हमारे कई ऑपरेटर ... इजी टू ऑपरेट मोबाइल फ्रेंडली"; 24 Dec 16:30 "लॉजिक चेंज नहीं हो रहा है तो ऐसे कर ही देने का"; feat/mobile-friendly-1231; UI only, phone below 768 px, desktop unchanged, nothing hidden for any role, Production Rack View and Machine Tracker untouched): (1) **BOM issue / Fill Rack / Direct Production drawer** — each component line is a card (tick with a 44 x 44 hit area, name + code, pending on top; Have / Need labelled; the Issue box with big **− / +** steppers that go through the same `applyIssueQtyInput` as typing, so the same checks, stock cap and messages apply); the column header row gives way to the card labels; the sticky footer is two short rows (note + Add Pending Item; Cancel + a full-width 48 px Issue Stock / Keep editing + Confirm Issue) and sits at the bottom of the screen — 4-5 lines visible while issuing instead of 1 (`src/modules/bom/bomIssuePhone.css`); (2) **Inward Log, Outward History and Pending Stock missing items** — table rows are cards with labelled values, nothing scrolls sideways (`src/shared/ui/mobileStack.css`, class `m-stack`); Pending Stock machine name gets its own row and Give All / View BOM / Give Material are 48 px full-width buttons; (3) **Item Master** — the five summary tiles are compact (three per row) so the list and search start on the first screen; (4) **phone bottom bar** — when it shows fewer than 4 page tabs, the spare places are filled with Items / Inward / Pending for pages the login may open (`withSpareTabs`, `src/app/layout/mobileTabs.js`; a store login gets Home, Outward, Items, Inward, More; a bar with 4+ tabs is unchanged); tab labels 12 px. Guard: `tests/e2e/mobile-operator.mjs` (360 / 390 / 1366). Measurements: `/home/claude/notes/mobile-1231.md`.
138. Store desk in Machine Tracker + "To give" list (2026-12-31, owner 10:16 "मशीन ट्रैकर के एक्सेस में ... डिपार्टमेंट पे क्लिक करके देख सकते हैं कितने कितने मशीन है ... कर कुछ नहीं सकता ... इफ कोई मशीन में उसको बात देना बाकी है तो उसको शो होना चाहिए" and 10:25 "उसको रैक व्यू भी होना चाहिए, उसमें फिल रैक वो भी कर सकना चाहिए ... 90% तो वही भरेगा"; feat/store-mt-view-1231; **rule 44 reworded**, owner-approved-logic): a store login given Machine Tracker in Role Management (as on Live: accept / finish / send-off-rack off) — `isStoreDesk` = may issue a BOM, no department, not a floor login — sees `StoreDeskView` instead of "No department assigned yet": **To give** on top (every open part owed by Stores on a machine, oldest first; in stock → the existing **Issue now** with a confirm step, else "Waiting for stock"; Open Pending Stock), then **Machines by department** (Assembly / Mechanical / Electrical / Trial / Ready with counts by the rule-53 owner; tap to list, view only). The **Production Rack View** shows for the store desk too (Fill Rack / Direct Production behind `canDo("outward","bom")`; Send / Remove keep their own permissions; machines.release not needed). **Pending Stock** shows the same To give list (`StoreToGive`, `storeToGiveList` in `src/modules/pending-stock/`). The built-in Store Manager default and migration 092 are unchanged. Tests: `tests/storeToGive.test.mjs`, rule 44 in `tests/ownerRules.test.mjs`, `tests/e2e/store-desk.mjs`.
139. Department phone screens (2026-12-31, owner 11:30 "मोबाइल से ... थोड़ा इजीली ऑपरेटेबल हो", 11:31 "किधर भी ग्लिच या फिर रेंडर नहीं होना चाहिए", 11:32 "उसको उसके डिपार्टमेंट का ही दिखेगा कि मेरे में कितने ऑन होल्ड है, मैंने कितने ट्रांसफर किए हैं और मेरे कितने पर काम चल रहा है ... कमेंट देखना है ... अच्छे से देख रखना चाहिए", 11:41 "JISKO JO KAM HE VO AASANI SE KAR PANA CHAHIE"; feat/dept-phone-1231; display only, phone only ≤ 767 px, laptop unchanged): a department login (worker and department head) sees big **my department** tiles — **On hold** · **Working** · **Sent by me** (+ a wide **To accept** / **On rack** row when any) — built only from the board's own lists (rule 53 / rule 33 untouched: a late accept counts as On hold, a sent machine is the receiver's). A tap shows only those machines ("Showing On hold · 1 — Show all"); the Rack · Accept · Work · Send strip rests on the phone (each number is a tile). Every To accept / working / rack card gets a big icon + one word for its state (On hold / Working / Working · late / To accept / On rack) and a **Remarks / Problems** block in plain words — the hold, Report Issue problems, work owed, missing parts and checklist remarks with who + when — whose **Open details** / **See all** opens the machine's existing Pending jobs sheet; the old hold badge and checklist-remarks box rest on the phone (Release hold line and every button stay). A department head gets the tiles first on the phone. Code: `src/modules/machine-tracker/deptPhone.js` (`deptTileSets`, `filterCss`, `deptRemarkRows`, `cardStateOf`, `agoText`), `DeptPhone.jsx` (`DeptTiles`, `DeptCardHead`, `DeptRemarks`), `deptPhoneLazy.jsx` (own chunk, warmed at once), `deptPhone.css`. Tests: `tests/deptPhone.test.mjs`, `tests/e2e/dept-phone.mjs` (360/390/412 worker + head: counts = cards, remarks, CLS ≤ 0.02 on open / tile tap / sheet / refresh, frames ≤ 300 ms, 1366 unchanged).
140. "What to do now" for Admin / Production Head (2026-12-31, owner 15:08 "थोड़ा एडमिन के लिए भी थोड़ा अच्छा कर दो। अगर कोई होल्ड में है तो ... कहाँ पे मुझे कौन सी मशीन पे एक्शन लेना है, क्या करना है, थोड़ा मुझे अच्छे से प्रीव्यू मिल जाए ना, तो मैं हर बटन पे दबा के अच्छे से ऑपरेट कर पाऊँ"; feat/admin-action-preview-1231; display only, laptop 1366 and phone 390): Machine Tracker shows Admin / Super Admin and a Production Head a **What to do now** block above Issue a BOM — six big boxes in the department-tile style: **On hold** · **Accept late** · **On rack** · **Problems** · **Parts missing** · **Late**, header = machines needing action (each once). Every box is built only from the page's own lists (the On HOLD list split into manual hold and accept past its window — rule 33 wording "ON HOLD · not accepted in time by …", rule 53 receiver; the rack machines waiting for Send; the one late list minus ON HOLD; open pending jobs on the listed machines), so a box number = the rows its tap lists. A tap opens the list under the boxes: each machine with what (reason / problem / part × qty), who / where (by whom, department, sent from), since when ("since 31 Dec 2026, 12:08 pm · 3h") and in plain words what to do, plus ONE main button that runs the page's own opener behind the same gate as Needs action (**Release hold** → Release ON HOLD sheet · **Accept into …** → Accept sheet · **Finish & Transfer** · **Show jobs** → Pending jobs sheet · **Go to rack** → the rack's Send button); a greyed button says why. The machine name jumps to its card (or opens its Pending jobs sheet when the page has no card for it). Department logins keep their own tiles (#139). Code: `src/modules/machine-tracker/adminPreview.js` (`adminPreviewLists`, `adminPreviewTotal`, `sinceLine`), `AdminPreview.jsx`, `adminPreview.css` (own chunk via `mtFlowLazy.jsx` `AdminPreview`, same-size placeholder `.adp-wait` in `src/mt-flow.css`). To keep the Machine Tracker chunk inside its budget (no budget raised) the Ready popup now loads as its own chunk (`src/app/lazyPages.js`). Tests: `tests/adminPreview.test.mjs`, `tests/e2e/admin-action-preview.mjs` (admin + production head at 1366 / 390: counts = rows = page counts, each button opens the existing sheet, CLS ≤ 0.02 on open / tap / refresh, ≥ 44 px, ≥ 12 px).
141. Bug-hunt batch 31 Dec (2026-12-31, owner 15:08 "15-20 एजेंट लगा दो काम पे, वो गलती ढूंढ के ठीक करे"; fix/bughunt-1231): (A) Machine Tracker's one late list (`lateMachines.js`) uses the rule-53 owner (`ownerDeptOf`): a late Trial → Ready hand-over is Trial's late machine (no longer counted for "Ready"); the Dashboard counts its hold / attention row under Trial too (Ready keeps "+1 coming"), so the Today line, `todayCounts` and the Dashboard agree. (B) Pending Stock shows a Stores-owed part once: To give (`StoreToGive`) is its home, Parts arrived leaves out those jobs (`partsArrivedExcept`); "Nothing is owed to any machine" only when nothing is owed (`toGiveEmptyText`). (C) Whole numbers for "Nos" (`qtyRules.js`): BOM issue default rounded down (`wholeDefaultQty`), BOM line step 1 + Add / Save refuse a decimal (`bomLineQty.js`), PO Receive goods row message + Confirm off (`receiveQtyCheck.js`), Item Master ＋/－ stock box (whole number + 1,000,000 cap), Super Admin Correct stock (`stockCorrectionPreview` unit). (D) BOM edit / create (`bom/handlers.js`): `canDo("outward","editBOM")` inside the handler; a failed Supabase save rolls the screen back and writes no success audit (audit after the save). (E) Store desk: rack machines (BOM Issued) count under Assembly; a rack-parked hand-over reads "On rack — waiting to be sent" (`storeDeskRows.js`). (F) Build tag hidden at ≤600 px (Settings keeps its badge); sidebar menu fades at the bottom while more entries are below (`nav[data-more-below]`); the open page survives a refresh for this tab and user (`src/app/openPageMemory.js`, sessionStorage, permissions still apply). Tests: `tests/bughunt1231.test.mjs`, `tests/bomSaveRollback.test.mjs`.
142. Sonu (Assembly) rack + Direct Production accept + one card per joined set for Trial logins (2026-12-31, owner 14:16 "सोनू असेंबल करके रैक में रखना चाहिए तो वो फिर से रैक में डाल सकना चाहिए, फिर मैकेनिकल वाला वहां से उठा जाएगा", 16:53 "सोनू का काम वो कैसे इजी कर सकता है ... मोबाइल फ्रेंडली", 16:56 "स्टोर वाला डायरेक्ट प्रोडक्शन में करता है ना ... असेंबली में ... एक्सेप्ट करने आना चाहिए ... एक जॉइंट हो गई मशीन का एक ही कार्ड होना चाहिए"; feat/sonu-rack-direct-trialjoin-1231): (1) **Ready to assemble** — an Assembly floor login (`isAssemblyFloor`) sees the rack machines waiting for Assembly (stage BOM Issued, no hand-over) as cards on the FIRST screen, above To accept, each with ONE **Start assembly** (`RackStart` in `SonuStaff.jsx`, `rackStartList` in `sonuRackCards.js`): the SAME handler + permission as the rack crate's Assemble (`startWithChecklist` → Before Starting Work checklist when the BOM has one → `onStartProduction`; `canStartAssembly`); material still to collect or ON HOLD keeps it off with the reason in words. 1 tap after login. (2) A rack machine in Assembly: the card's finish reads **"Done — put back on rack <slot>"** (`rackBackStep` / `rackBackLabel` in `sonuStaffView.js`; same `openFinishModal`, the popup keeps "Finish Assembly · Return to Rack <slot>"). (3) The sender's **Sent on** row for a rack-parked hand-over reads **"On rack <slot> — waiting for Mechanical"** (`sentOnText`); Mechanical's rack note: "Waiting for your head to take it — your head or admin sends it from the rack". (4) **Badge** on every Assembly card (To accept + In your department): "Rack <slot>" / "Direct — no rack" / "Direct from Stores — no rack" (`RackBadge`, `rackBadgeOf`); the To accept line names the store's issue "from Stores" (`fromDeptWord`). Store's destination popup in plain words: **Put on rack** / **Start now (no rack)** with "Direct Production" kept under it (no Active Builds / R&D text; SVG icons, ≥ 12 px, 44 px taps). (5) **Direct Production waits in Assembly's To accept**: the issue (`handleCreateMachine`, direct) opens a pending hand-over **BOM Issued → Assembly** (no rack release; `sendDirectToAssembly` in `outward/directIssue.js`, `createDirectIssueHandover` in `stores/handoverStore.js`; audit `handover_sent` with details.directIssue); the machine is not workable until Assembly accepts it (the same Accept: people, signature, 2-hour accept clock); Accept skips only the stale-department check for that hand-over (`isDirectIssueAccept` in `utils/directIssue.js`). Supabase: migration **118** (`mt_direct_issue_handover`, SECURITY DEFINER: caller with outward.bom who issued it or unscoped; fresh Direct machine only; NOT applied by the PR); without it the machine is workable at once as before. The rack flow is unchanged. (6) **Trial logins: a joined set is ONE card** with one Finish → Ready — the staff "In your department" list goes through the same `joinedCardReducer` / `joinedCardElement` as Active Builds (members keep their own card body without their own Finish → Ready, `memberHidesReadyFinish`); the certificate's Details step lists every joined machine, one block each — BOM, serial, where it is, Trial time target (`JoinedDetails` in `trial-certificate/TcJoinedDetails.jsx`, loaded on demand with the joined banner `JoinedBanner`). Size: `SonuStaff.jsx`, `StaffMyDashboard.jsx` (My Dashboard now on demand), `TcJoinedDetails.jsx`, `SrmCertFields.jsx` (SRM form now on demand) are own lazy chunks; no budget raised. Tests: `tests/sonuRackDirect.test.mjs`, `tests/db/118_direct_issue_handover_tests.sql`, `tests/e2e/sonu-rack-direct.mjs`, `tests/e2e/trial-join-card.mjs` (360 / 390 / 1366).
143. Stores as an assignee + who wrote each pending job + BOM "why not issued" (2026-12-31, owner 17:04 "स्टोर मैनेजर ... मशीन ट्रैकर में कौन से डिपार्टमेंट में कौन से मशीन है वो देख सकता है ... एक पार्ट पेंडिंग है तो पार्ट वहाँ पे डाल सकना चाहिए ... बीओएम आउट ... अगर आइटम नहीं है ... रीजन मांग सकता है", 17:21 "उसमें स्टोर का नाम भी डाल दो ... तो वो सबको दिखे", 17:23 "एड पेंडिंग में हम कुछ डालते हैं तब स्टोर का भी ऑप्शन अंदर रख दो ... किसने ये पेंडिंग डाला है उसके डिपार्टमेंट को, वो अच्छे से देखना चाहिए"; feat/pending-stores-whowrote-1231, owner-approved-logic, **no database / RLS change**): **Report an issue** and Finish & Transfer **Add pending** offer "Who must do it": the other production departments + **Stores (part needed)** (`AssigneeOptions`, `assigneeChoices`); "part missing" wording or an Item Master code picks Stores; Report an issue loads on demand (`raiseIssueLazy.jsx`), the row picker is `PendingWho` (lazy). A Stores call **with** an item code shows on the store's **To give** with Issue now (`isStoresOwedPart` accepts kind fault); **without** a code it shows under "Part missing — no item code" (`StoreFreeParts`, `isStoresFreeTextJob`) with **Give / Close** = the existing Part received (`handleReceivePendingItem`; read-only note for critical / nameless rows). One line says who put it: "From Mechanical · Ravi · 31 Dec 16:40 · S/N 1234" (`jobByLine`, `jobForText`) on the bell, department job cards, the Pending Jobs sheet (`JobDetailLines`), To give and **Work to complete** (`WorkToComplete`: For me / I raised / On my machines, owed included, duplicates once — `workToComplete`, `dedupeJobs`). The **bell** includes owed work; audience = assigned department + the raiser + Stores (Stores job / part missing) + admins (`bellSeesJob`). The **store desk** shows open jobs per machine and an Issue button on the machine row when its part is in stock. **BOM Outward**: when a machine is created, each short or unticked line needs a reason — Not in stock / Ordered / Wrong part / Other (+ words) — in `BomWhyAsk` (lazy) before any stock moves; it is added after the old remark (`bomWhy.js`). Plan B (database, not done): let a store login resolve a nameless free-text Stores job. Tests: `tests/pendingStoresWhoWrote.test.mjs`, `tests/mtCallDepartment.test.mjs`, `tests/e2e/pending-stores.mjs`, `tests/e2e/bom-unselected.mjs`, `tests/e2e/fill-rack-shortage.mjs`, `tests/e2e/direct-production-rack-full.mjs`.
144. Store desk — Work to complete + department dashboard (2027-01-01, owner 09:54 "वर्क कंप्लीट लिस्ट दे दो ना उसको, और उसको हर डिपार्टमेंट का उसके डैशबोर्ड को होना चाहिए ... वो मशीन कहाँ पे है ... सीरियल्स का ऑप्शन देंगे, ऐड पेंडिंग और जो काम बाकी वो दिखेंगे, और पार्ट पेंडिंग"; feat/store-desk-depts-0101, owner-approved-logic, **no database / RLS change**): below **To give**, the store desk (`StoreDeskView` → `StoreDeskMore`, loaded in parallel by `storeDeskLazy.jsx`) shows **Work to complete** (For Stores / I raised, with "For … · From <dept> · <name> · <time> · S/N …" from `jobByLine`; each row offers the EXISTING To give action — Issue now (its confirm step), Give / Close (Part received) or "Waiting for stock" — `storeWorkAction`) and **Machines by department**: one tile per department — Rack, Assembly, Mechanical, Electrical, Trial, Ready — with working / to accept / on hold / late / parts pending (`storeBoardGroups`, `storeTileCounts`; rack machines now have their own Rack tile instead of counting under Assembly; late = the page's own late rule). Tap a tile: each machine shows Where / Now (department + working time) / Hold reason / Late (`storeMachineState`), its open jobs with who raised them and for whom, **Serials** (the existing `MachineSerialsButton`, passed in as a prop with no correct / add / change handler = read-only), **Add pending** (the existing Report an issue popup raised from "Stores", any department or Stores may be called): a Stores-side login goes through the SECURITY DEFINER function `store_raise_pending_item` (migration 121 — no Change stage grant, no RLS change; `storeRaisePendingItem`, handler `viaStore`), an unscoped login through the old insert; never on a held machine; until 121 is applied the reason "Add pending is off until the database is updated — ask the admin." shows (`storeAddPendingState`) and Issue now for a part in stock. No accept / finish / hold / send / stage button. **Serials edit for the store** (owner 10:34 "सीरियल में एडिट भी कर सकना चाहिए ... वो पुराने गलत डाले थे ना, वो नए वाले उनसे डलवाऊंगा"): the same serial sheet lets a store login (`isStorePartSerialEditor`: outward.bom + inward.submit or the Stores department — Store Manager by default, not Production) correct a PART serial (pencil) and add a missing one (`handleCorrectCriticalSerial` / `handleAddCriticalSerial`, audit "by Stores"); never the machine's main serial. Database: **migration `121_store_part_serial_edit.sql`** (additive, NOT applied — the owner runs it): `store_part_serial_editor()` + `store_raise_pending_item()` + **three SELECT-only policies** (`machine_log_store_read`, `handover_events_store_read`, `pending_handover_items_store_read` — owner 12:11: on Live a Store Manager saw assembled rack machines as EMPTY because machine / hand-over reads are department-scoped; read access widened for store logins only, no write right) + `correct_critical_serial` / `add_critical_serial` also accept that login, every duplicate / stale / reason check and the audit row kept; `change_machine_serial` untouched; rollback file + `tests/db/121_store_part_serial_edit_tests.sql`. Until 121 is applied the store desk asks `storePartSerialEditReady()` and keeps the sheet view only with "Serials are view only until the database is updated — ask the admin." Tests: `tests/storeDeskDepts.test.mjs`, `tests/db/121_store_part_serial_edit_tests.sql`, `tests/bughunt1231.test.mjs`, `tests/e2e/store-desk-depts.mjs`, `tests/e2e/store-desk.mjs`.
145. Joined machines are ONE card in Trial and Ready (2027-01-01, owner 13:13 "जब हम जॉइन करते हैं मशीन, ठीक है, वो बाद में रेडी होने के बाद ट्रायल जब चाहते हो उसका एक ही कार्ड बना दो ... रेडी में भी वैसे ही कर दो, साथ में ज्वाइन होकर रेडी हुए तो ऐसा करो, अलग ज्वाइन नहीं किया तो उसको अलग रखना"; feat/joined-one-card-0101). DISPLAY ONLY — no rule, handler, count or data change. (1) **To accept** (department logins, laptop + phone — Trial accepting a joined set, and every other department): two or more machines of one join group handed to the SAME department are ONE `JoinedGroupCard` ("M-10 + R-10", every model and S/N) through the same `joinedCardReducer` / `joinedCardElement`; the list comes from `joinedAcceptList` (`machineJoinView.js`: one entry per hand-over, a display-only key "<group>><department>", copies only); each member keeps its own card body with its own **Accept into <department>** (`data-staff-accept`), hold, remarks, photo; no Finish → Ready on an accept card; a joined machine alone in the list or going to another department stays its own card. (2) **Ready** (admin / Production head board, Ready box): a joined set that went to Ready together is already one merged card (#116); it is now more compact — when every member is in ONE department (`data-mt-group-same`), the header step bar is the card's step bar and each member's repeated step bar rests (CSS, only a bar with no button, no open-jobs tap, no hold / stuck pill); every member keeps Dispatch, Company / Customer report, History PDF, Edit serials, History, View pending, Delete. Machines not joined stay separate cards. Tests: `tests/mtJoinedOneCard.test.mjs`, `tests/e2e/joined-one-card.mjs` (360 / 390 / 1366, admin Ready + Trial To accept).
146. Production Head desk + who called / completed every job + Dispatched at the top (2027-01-01, owner 18:37 "production head me rack view sab me he vesa hi hona chahie or jo bhi jaga missing he kuch info ya kuch bhi vo correct karo", 18:39 "मशीन ट्रैकर के अंदर 100 जॉब्स क्लिक कर रहा है तो 100 जॉब ... वो किसने बाय डिफॉल्ट कॉल वे असेंबली और वो कोड बराबर किसने करेक्ट किया वो भी आना चाहिए", 18:41 "dispatch hue machine kaha show honge", 18:54 "dispatched k button ki placement upar rakhho jisme me dekh saku ki kitne machine dispatched hua he"; feat/prodhead-full-mt PR 1, owner-approved-logic, **no database / RLS / permission change**). DISPLAY ONLY. (1) **Operate any department** (Production Head; Admin / Super Admin get the same block as "Find a machine, job or dispatch", closed until a tab is tapped) under "What to do now": a how-to line ("1. Pick a department. 2. Find the machine. 3. Tap its button — the same popup the department uses opens. Every action is saved with your name as Production Head."), three tabs — **By department** (chips Rack · Assembly · Mechanical · Electrical · Trial · Ready with counts; each machine with its state in words — Working / Waiting to be accepted · sent from … / ON HOLD: reason / Assembled on the rack / Ready — and ONE main button through the page's OWN opener and gate: Accept into … · Finish & send to … · Release hold · Go to rack · Dispatch, plus **Jobs (N)** = the machine's Pending jobs sheet; a button the login may not use stays greyed with its reason), **Pending jobs** (Open / Completed / All, by department, search by machine / serial / part / name; every row: "Called by <name> · <department> · <time>" and "Completed by <name> · <department> · <time>" or "Not done yet") and **Dispatched** (search by customer / serial / vehicle / gate pass; "Open the full Dispatched list"). Lists come only from the page's own lists (`active`, `completed`, `onRackMachines`, rule-53 owner department, open jobs) — `mtDesk.js` (`deskRows`, `deskCounts`, `deskJobs`, `deskDispatched`), `MtDesk.jsx`, `mtDesk.css` (own chunk, loaded from `AdminPreview.jsx`). (2) **Who called / who completed** on every job row: `machine-tracker/jobWho.js` (`jobRaisedLine`, `jobDoneLine`, `jobWhoLines`; person first, department only when no name is known, IST time) in the desk jobs list, the machine's Pending jobs sheet (parts, issues, owed work — `data-sheet-who`), "Called for this machine" (`data-sheet-called-who`) and the Departments Called **Issue Detail** popup ("Raised by: …", "Completed: … / Not done yet"; `IssueDetailSheet` in `MtRareSheets.jsx`, `users` prop). (3) **Dispatched (N)** at the end of the top summary line (Pending Acceptance · On HOLD · … · Pending Jobs) on every tab for Admin / Super Admin (`NavDispatched.jsx`, own chunk from `MtNavSummary.jsx`): a tap opens the Dispatched list in a pop-up (`DispatchedDialog`) with search; "Open the full Dispatched list" switches to the Production tab and opens the existing bottom section (`DispatchControls.jsx` listens to `mt-open-dispatched`); that section is unchanged. The Production Head sees the same list in the desk's Dispatched tab. Production Rack View: the same crates and states for every login (checked); Fill Rack for the Production Head comes with PR 2 (authority). No budget raised; new chunks budgeted with `--add-new`. Tests: `tests/mtDesk.test.mjs`, `tests/e2e/prodhead-desk.mjs` (1366 + 390).
147. Production Head — full Machine Tracker authority (2027-01-01, owner 18:39 "ये सब तो वही करेंगे कंप्लीट और इश्यू डिपार्टमेंट में जो काम करते हैं, बट एक अथॉरिटी भी होनी चाहिए ... प्रोडक्शन हेड के पास सारी अथॉरिटी रहनी चाहिए मशीन ट्रैकर की ... अच्छे से ऑर्गेनाइज हो", 18:37 "production head me rack view sab me he vesa hi hona chahie"; feat/prodhead-authority PR 2, owner-approved-logic, **migration 124**). Departments keep doing their own work; ONLY "who may" widens for the role Production Head: **Accept**, **Finish & Transfer**, **Part received / Work completed / Close job**, **Fill Rack / Direct Production** (`outward.bom`), **Start assembly** and **ON HOLD** for ANY department (a received part is fitted to the machine for him too — `fitAllowedByDb` `unscoped`, review B1; no department chips for the role in User Management, L3), from "Operate any department" (#146) or the same cards / sheets — every popup, signature, checklist and hold rule unchanged, every row saved with the head's own id (sent_by / accepted_by / resolved_by / received_by) and the audit log names him. Not given: stage jump (`updateStage`), department set-up / admin pull-back (`configDept`), Accept into Ready (`acceptReady`, owner rule 15 — greyed with its reason). The head's page is never locked to departments (`isFloorLogin` excludes the role) and its heading says **All departments**. Client: `DEFAULT_ROLES["Production Head"]` (`src/auth/authStore.js`), `canStartAssembly` (department-less release + Finish & Transfer, `src/utils/handoverLogic.js`), `MachinePage.jsx`; User Management job card text. Database: `supabase/migrations/124_prodhead_full_mt.sql` (roles row — accept, finishTransfer, outward.bom; NOT pending.fulfill (L2) — + one added OR branch in `fit_pending_part()` for an unscoped caller with NO department (L1); no policy changed; rollback file kept). Tests: `tests/db/124_prodhead_full_mt_tests.sql` (22), `tests/prodheadAuthority.test.mjs`, `tests/db/053_role_tests.sql` / `055_hold_receive_tests.sql` (the Production Head lines now prove the new right, rolled back), `tests/handover.test.mjs`, `tests/readyAcceptPermission.test.mjs`, `tests/userJobPresets.test.mjs`, `tests/e2e/prodhead-authority.mjs` (1366 + 390: accept into Mechanical, finish Electrical → Trial, Work completed on Assembly's job, Dispatch, Fill Rack like Admin, Accept into Ready stays admin-only).
148. Joined machine = ONE card with the photos SIDE BY SIDE, in Trial and Ready (2027-01-02, owner 10:57 "ट्रायल में भी वैसा ही होना चाहिए, रेडी में भी ... एक मर्ज होके एक मशीन बन गई है तो ठीक है, तो उसके फोटो होंगे, उसके बाजू बाजू में ऐसे रख देना। देखिए उसकी डिटेल एक ही कार्ड से मिल जानी चाहिए"; feat/joined-one-card-2). DISPLAY ONLY — no rule, handler, count or data change; builds on #145. (1) `JoinedGroupCard` header: the members' BOM photos stand side by side in ONE row (`data-mt-group-photo-row`, columns = `joinedPhotoCols(members)` in `machineJoinView.js`, 2 → 2, 3 → 3), each tile with model, name and S/N (`data-mt-group-serial`, the old serial list re-laid out); on the staff screen (`photo3d`) each top photo is the member's 3D photo button, with its time ring in "In your department" (`ringOf: deptTimerOf`); on the admin board a plain photo (no 3D on board cards). Each member's own photo below rests (CSS; the 3D button / time ring moved to the top photo, no other element hidden). All members in one department → the staff row's repeated "Step n of 5" line rests too. (2) Laptop: a joined card in a 2-column staff grid spans the row, and a wide card (container ≥ 660 px) puts its members side by side. (3) The Ready department login's **Ready machines** list now merges a joined set into ONE card too (`joinedCardReducer(inReady)`; each member keeps its own Dispatch). Every member button stays (Accept, Finish & Transfer / one Finish → Ready, Report Issue, Put on hold, Jobs, Dispatch, reports, serials, history, Unjoin…). Not-joined machines stay separate. Tests: `tests/mtJoinedOneCard2.test.mjs`, `tests/e2e/joined-one-card-2.mjs`.
149. Paper trial certificate format per BOM (2027-01-02, owner 11:32 "आप भी ऐसा फॉर्मेट बना दो जिससे वो फिनिश ट्रायल होकर फिनिश पे दबाए, ट्रायल का सर्टिफिकेट पड़े तो ऐसा फॉर्मेट में आए, और ऐसा फॉर्मेट का एडिट और चेंज वो सब वो बीओएम से ही करेगा" + 11:41 self-serve editor; feat/bom-trial-cert-format, owner-approved-logic, NO migration). M-20 / R-20 seeded with the staff's paper "MACHINE TRIAL CERTIFICATE — Khakhra Making Machine" format; BOM edit → Trial report → Paper certificate format (`BomPaperFormat`) edits it (sections / rows / columns / header fields, Numbers / Text / Yes / No, copy from another BOM, Undo, Cancel changes, live preview), stored as `trialTemplate.paper`; Finish Trial → Ready opens it (`TcPaperFields`: laptop tables, phone per-row cards on one page); joined set fills ONE certificate; prints like the paper (`TcPaperSheet`). See "Paper certificate format per BOM" above. Tests: `tests/trialPaperFormat.test.mjs`, `tests/e2e/bom-paper-format.mjs`.
150. Trial video AFTER the report + paper-format filling help + BOM Preview (2027-01-02, owner 13:36 "पहले ट्रायल रिपोर्ट भरेगा उसके बाद वो वीडियो अपलोड करेगा, देन सर्टिफिकेट जनरेट होगा। वैसा करने का है, पहला वीडियो मांग ले तो वैसा नहीं है", 13:46 "फटाफट, अच्छे से, बिना गलती के", 12:30 Preview; feat/bom-trial-cert-preview, owner-approved-logic). `TrialCertificateModal` stages edit → video → preview: "Preview Certificate" (`toPreview`) opens the SAME `TcVideoGate` (`after`: "Step 2 of 3 · Trial video", "Check certificate →", ← Back to report) while the video is due, then the preview + Confirm; every video rule unchanged (Drive skip never blocks, joined set once, Replace video, Confirm still refuses without a video or a recorded skip); `tcJourney` `videoLast`. Paper format: `TcPaperAssist` (on demand) sticky "N of M filled", Show empty + tap-to-jump (`tcpJump`), "N boxes are empty" before Confirm (warn only); `pfHint` warn-only ranges (frequency 0–100, thickness 0–50, numbers only); sticky section headers on a phone; the phone draft (TcPhoneEasy) keeps paper values. BOM editor "Preview" (`BomPaperPreview.jsx` `FullPreview`) = the real sheet with the unsaved edits. Tests: `tests/trialVideo.test.mjs`, `tests/tcPhoneEasy.test.mjs`, `tests/trialPaperFormat.test.mjs`, `tests/e2e/trial-video.mjs`, `tests/e2e/bom-paper-format.mjs`.
151. Production Head top tidy + self-explanatory "Ready to dispatch" sheet (2027-01-02, owner 13:32 "प्रोडक्शन हेड को ऊपर क्यों दिखाई दे रहा है कि मशीन ट्रैकर में ऑल सेंड टू मैकेनिकल वाला, वो रैक से कर ही सकता है, तो ऊपर क्यों दे रखा है हमने सेंड टू मैकेनिकल ब्लू वाले आइकन सब ... सब अच्छे से ऑर्गेनाइज करके दो"; feat/prodhead-tidy-0102). (1) The Production Head's top area no longer draws the "Awaiting release from rack" cards with their blue "→ Send to Mechanical" buttons (kept in `MachinePage.jsx` behind `PH_TOP_RACK_SEND` in `prodHeadTidy.js` — ADD and GUARD); he sends from the Production Rack View below (crate `data-rack-send` + rack panel "→ Transfer to Mechanical", same handler `onReleaseHandover`, same gate `canReleaseFromRack`, unchanged). My work today keeps "Assembled — send from rack (N)" and its tap now lands on that machine's rack crate (`phRackTarget`: its crate, or the Rack View for a machine with no slot). What to do now, Operate / Jobs / Dispatched unchanged. Other roles unchanged (the section was only ever drawn for the Production Head). (2) In **Ready to dispatch** (staff board, a login with `machines.dispatch`) the machine name opens `ReadyInfoSheet` (`data-ready-info-sheet`): title "Ready to dispatch", the line "This machine passed Trial and is in store, ready to dispatch.", BOM, serial, in store since, trial (date · signed by · certificate on file) and Joined with (`readyInfoFacts.js`), ONE primary "🚚 Dispatch" (opens the existing Dispatch sheet, same gate) plus "View report" (company / customer report when the Report Master allows the role) or else "View trial certificate" (existing certificate viewer) — no permission widened. The row's own Dispatch button stays; the Dispatch sheet now says what it is (`data-dispatch-explain`). Tests: `tests/prodHeadTidy.test.mjs`, `tests/e2e/prodhead-tidy.mjs` (+ `mt-my-work-today.mjs`, `go-live-workflows.mjs` updated for the rack path).
152. Joined card COMPACT on a phone (2027-01-02, owner 14:35 "वो थोड़ा सॉर्ट करके एक ही बॉक्स के अंदर ये सब चीज़ हम पिक कर पाए ... एक ही मशीन पे दबा के वो सब ऑपरेट कर सकते हैं, या फिर नीचे उसका डिटेल बटन वो सब अच्छे से ऑर्गेनाइज्ड हो"; feat/joined-card-compact): below the shared top (photos side by side, step bar, ONE Finish → Ready) a joined card shows ONE row per member on a phone — small photo, model + S/N, a status chip (`joinedMemberChip`: On hold / Late / Near limit / Ready / department) — all closed; tapping a row opens that member's full card (the same element: Accept, Report Issue, Hold, Jobs, Dispatch, report, serials, history), one member at a time. Laptop (>= 1024 px) keeps every member open side by side. Review lows of #778: the Finish → Ready wait line says what each member really waits for (`joinedWaitText`), and "Join machine" shows on the first member that has it (no longer lost when member 1 is on hold). `JoinedGroupCard`, `machineJoinView.js`. Display only. Tests: tests/mtJoinedCompact.test.mjs, tests/e2e/joined-one-card-2.mjs.

**No placeholder buttons remain on pages in the menu** (2026-12-06): AI "Auto-create all POs", "WA alert to vendors", "Email daily report",
"Generate analytics PDF", "Reset", "Generate Report", Analytics "All time" / "Email Report" / "Download PDF" and the Dashboard
"WhatsApp Alert" / "Send Report" had no click action and are hidden or removed. They are NOT features. `PurchasePage` (not in the menu,
§7) still has two buttons with no click action: "WA Reminder" (`PurchasePage.jsx:110`) and "⚡" (`:181`). `tests/deadButtons.test.mjs`
still allow-lists the old AI and Dashboard labels (`tests/deadButtons.test.mjs:66-72`), although those buttons are gone.
There is **no automatic PO creation**, no physical stock-count screen, and `handleOverrideRating` has no button (`handleInventoryCorrection` now has **Correct stock**, §21).

---

## 23. Owner decisions: wanted later / NOT wanted

From the project docs `owner-profile.md` and `project-handler.md` (owner and handler, Nov–Dec 2026).

**Wanted, but later (do not build until asked):**

* Head's dashboard per worker; assign a machine to a worker.
* WhatsApp alert to heads (max one per head per day + one daily overview to the owner); "Part arrived" alert.
* Photo proof on checklist points / at transfer (dropped for now: no storage).
* Dispatch step after Ready.
* Material planning: how many machines can be built from stock + what to order.
* Full offline queue (needs DB change + owner's yes).
* Drive backup phase 2: PDFs of reports and trial certificate per machine.

**NOT wanted:**

* Search on staff phones.
* "?" help animations; A+ button.
* QR stickers on machines.
* "More" menu on machine cards.
* Trial certificate auto-fill.
* Weekly Monday report.
* TRIAL badge.
* ETA date on machines (no for now).
* One-tap machine history (the machine report covers it).
* Factory TV mode.
* Hindi/Devanagari text on ERP screens (English only).
* Store keeper seeing Machine Tracker (the built-in default `Store Manager` role in `auth/authStore.js:42` no longer lists `machines`; roles already saved in the database still decide, so an admin unticks Machine Tracker there if a saved Store Manager role still has it).

**Standing rules for ideas:** read this map and the code first; bring only ideas verified as missing; one idea at a time, short, wait for the answer.

---

## 24. Stores, utils and migrations (names and purpose)

**Stores (`stores/`):** `itemsStore` items + stock engine calls · `stockMovementsStore` movement ledger · `inwardStore` inward log ·
`outwardStore` outward log · `pendingStore` Pending Stock · `pendingItemsStore` machine pending jobs + receipts · `posStore` POs ·
`followupsStore` PO follow-ups · `vendorsStore` vendors · `bomsStore` BOMs · `machinesStore` machines + history append ·
`handoverStore` Finish/Accept hand-overs · `checklistsStore` checklist templates/responses · `ratingsStore` department ratings ·
`attachmentsStore` machine files/voice · `signaturesStore` signatures · `settingsStore` org settings · `rolesStore` roles ·
`adminApi` admin Edge Function calls · `localDate` IST dates.

**Utils (`utils/`):** `handoverLogic` departments, timers, calendar, undo · `rackSlots` rack layout · `checklistLogic` · `ratingLogic` ·
`delayReasons` · `departmentHeads` · `bomCost` · `bomPaste` · `gst` · `poTemplate` · `priceHistory` · `vendorOnTime` · `whatsapp` ·
`archive` · `modules` · `adminSettingsKeys` · `readyPopup` · `dataHealth` (show-only data self-check) · `teamMemory` (remembers last team) · `voiceNote` / `voiceSearch` ·
`idleStock` (no movement 90d+) · `pendingOrderStatus` (order chip on Pending Stock) · `poReceive` (partial receive / short lines) ·
`preferredVendor` (vendor pre-fill) · `roleEditor` (role grid) · `stockEntryUndo` (admin Undo entry) · `workDays` (working-day overrides) ·
`failMessage` (plain-English failure text) ·
`imageResize` · `storage` (uploads) · `fetchAll` (paged loads + retry) · `inFlight` · `lazyImport` · `online` · `haptics` · `worldMotion` ·
`parseDate` · `brandLogo` · `safeList` (`safeList` / `cleanRows`: null and non-object rows dropped once where the stores load, 2026-12-09).

**Shared helpers added by hardening H2 (2026-12-09):** `shared/rowKeys.js` (`useRowKeys`: stable React keys for removable rows without an id) ·
`stores/localDate.js` `parseLocalDay` / `parseLocalDayEnd` (an `<input type="date">` value read as a LOCAL day, never UTC midnight).

**Migrations (`supabase/migrations/`, additive, in number order):** 001-007 schema, master, transactions, audit, helpers, RLS, seed ·
008 history + soft delete · 011-014 stock engine + movements · 015/018-020 PO template, GST, default rate · 016-017 item media ·
021-023 department workflow, checklists, pending jobs · 024 attachments · 025 ratings · 026 critical items · 027/041 durations ·
028 BOM checklists · 029-031 employees, roster, accept team · 032 trial certificate · 033-034/039-040/042-043/052/054/056 pending-job rules ·
035 machine permissions · 036/038 rack release · 037 check points · 044 admin pull-back · 045/047-049 rack slots + guards ·
046 BOM archive · 050 main employee · 051 admin cleanup · 053 go-live security · 055 hold · 057 accept signature · 058 department RLS ·
059 service caller + dept staff · 060 delete machine · 061 BOM photo · 062 indexes · 063 history append · 064/067 realtime ·
068 attachments bucket · 069 RLS speed-up · 070 no hard delete · 071 Drive backup · 072 admin settings save · 073 security ·
074 stock permission check, one-transaction PO receive, DB PO numbers, inward auto-fill RPC, stock guard · 075 partial PO receive (inward row =
received qty) · 076 POs and vendors readable only by roles whose pages need them (RLS) · 077 Outward pending-job insert limited to own
departments (RLS) · 078 `fit_pending_part` (Part received = fitted) · 079 receive_po inward row = arrived qty · 079b two advisor indexes ·
080 DB hardening (received-PO status guard, no duplicate inward fulfilment, no direct stock_movements insert, qty ≥ 0 checks,
admin cleanup Super Admin only) · 082 `machine_release_hold` (release ON HOLD: any active user who can see the machine,
reason 3+ letters (tabs / newlines trimmed), not Ready, only the hold columns + one history line + audit; the store `releaseMachineHold` falls back to 063 until it is applied).
· 083 `machine_hold_block_write` (a machine ON HOLD also refuses, in the database, a Report Issue / Before-Starting job (`pending_handover_items` INSERT with no hand-over and no source),
the During-Work / Before-Starting checklist (`checklist_responses` INSERT with no hand-over) and file upload / delete (`machine_attachments` INSERT / DELETE):
'Machine is on hold — release it first'; hand-over rows, BOM Outward jobs, every UPDATE and Release are not touched).
· 085 Machine Tracker Google Sheet mirror (`sheet_sync_clients` RLS on / no grants, `mt_sheet_auth` internal, `mt_sheet_version` + `mt_sheet_export`
the only functions anon/authenticated may call, only for a hash-approved Sheet; index `audit_log_module_id_idx`) · 085d `mt_sheet_export` adds the `recent` part.
Trial also had one-off 085b (revoked the draft `mt_sheet_pair`) and 085c (export replaced), folded into 085; see `docs/MT-SHEET-SYNC.md`.
· 087 stock goes up only through Inward / PO / Super Admin / adjust or an undo of the caller's own issue (`stock_movements_increase_guard`)
· 088 Production Head reads only his departments' audit rows (restrictive `audit_select_production_head_scope`)
· 089 Store Manager BOM issue: `machine_select_bom_issuer` policy, `created_by` stamp, DB serial-duplicate guard (`machine_log_serial_guard`).
· 090 `receive_pending_part_once` (2026-12-11, E3): Part received with a per-dialog key; a retry of the same dialog returns the first
receipt (`duplicate`), no second receipt and no second stock-in. Keys in `pending_receipt_requests` (RLS on, no grants; kept out of the backup).
· 096 PO partly received: status `partial` in the CHECK, `receive_po` receives the rest (row lock, `before` check, saves `receivedQty`, returns `po_status`), status guard + `purchase_orders_received_qty_guard`.
· 097 `mt_sheet_export_recovery(p_key, p_table, p_after, p_limit, p_since)` (Sheet v5 recovery copy): SECURITY DEFINER, `search_path` '', same `mt_sheet_auth` key check as 085,
writes nothing; internal helpers `mt_recovery_catalog` / `mt_recovery_scrub` have no grants; credential, mobile and phone keys are scrubbed. `mt_sheet_export` / `mt_sheet_version` unchanged.
· 116 atomic stock saves (2026-12-21): `inward_save_atomic`, `bom_issue_atomic`, `pending_fulfil_atomic` — stock movement(s) + register row(s) in ONE
transaction through the unchanged `record_stock_movement`; per-save client key in `stock_save_requests` (RLS on, no grants; `stock_save_claim` /
`stock_save_finish` internal) — a retry returns the first answer (`duplicate`). Permission per function = the insert policy it replaces.
· 117 `audit_log_stamp_user` also forces `ts = now()` (and "Unknown user" without a users row) for a user JWT; anon / PUBLIC lose EXECUTE on
`has_permission`, `is_active_user`, `is_super_admin`, `can_view_page`.
(`*_rollback.sql` files are never applied.)

**Edge Functions (`supabase/functions/`):** `admin-create-user`, `admin-deactivate-user`, `admin-delete-user`, `admin-reset-password`,
`ai-assistant`, `drive-backup`, `voice-transcribe`, `whatsapp-agent`, `whatsapp-send`.

---

## 25. Index of every page component and handler

Generated with `node scripts/feature-map-check.mjs --index` (first definition of each name), refreshed 2026-12-07 at `4047e47`.
Page components point to the file that defines them (the script's first hit for most pages is the lazy import in
`src/app/lazyPages.js` or `src/app/App.jsx`). Several screens use the same local
name (`handleSave`, `handleDelete`, `handleSubmit`…); the sections above say which button each one belongs to.
`computeBOMDeletionInfo`, `raiseNotIssuedJobs`, `acceptHistoryEntry` are not `handle*` names but are listed above too.

| name | defined at |
|---|---|
| `AccessDeniedPage` | `src/shared/components/AccessDeniedPage.jsx:3` |
| `AIPage` | `src/modules/ai-assistant/AIPage.jsx:14` |
| `AnalyticsPage` | `src/modules/analytics/AnalyticsPage.jsx:51` |
| `ApprovalsPage` | `src/modules/order-pipeline/ApprovalsPage.jsx:10` |
| `AuditHistoryPage` | `src/modules/audit-trail/AuditHistoryPage.jsx:150` |
| `DashboardPage` | `src/modules/dashboard/DashboardPage.jsx:68` |
| `handleAbortMachineCreate` | `src/modules/outward/handlers.js:310` |
| `handleAcceptHandover` | `src/modules/machine-tracker/handlers.js:798` |
| `handleAddItem` | `src/modules/item-master/InventoryPage.jsx:642` |
| `handleAddOutward` | `src/modules/outward/handlers.js:18` |
| `handleAddVendor` | `src/modules/vendors/handlers.js:12` |
| `handleAdjust` | `src/modules/item-master/ItemDetailModal.jsx:75` |
| `handleAdminCleanupDone` | `src/modules/settings/handlers.js:58` |
| `handleApprove` | `src/modules/order-pipeline/ApprovalsPage.jsx:15` |
| `handleApproveAll` | `src/modules/order-pipeline/ApprovalsPage.jsx:17` |
| `handleAssignRackSlot` | `src/modules/machine-tracker/handlers.js:243` |
| `handleBackup` | `src/modules/settings/SettingsPage.jsx:169` |
| `handleBOMIssue` | `src/modules/outward/OutwardPage.jsx:186` |
| `handleBulkAddItems` | `src/modules/item-master/handlers.js:158` |
| `handleBulkAddVendors` | `src/modules/vendors/handlers.js:64` |
| `handleClearPending` | `src/modules/pending-stock/handlers.js:25` |
| `handleConfirm` | `src/modules/order-pipeline/OrderPipelinePage.jsx:138` |
| `handleConfirmDelete` | `src/modules/item-master/InventoryPage.jsx:674` |
| `handleConfirmOrder` | `src/modules/order-pipeline/handlers.js:568` |
| `handleCorrect` | `src/modules/item-master/ItemDetailModal.jsx:85` (Correct stock → `handleInventoryCorrection`) |
| `handleCreateBOM` | `src/modules/bom/handlers.js:29` |
| `handleCreateChecklistTemplate` | `src/modules/settings/handlers.js:86` |
| `handleCreateItemRow` | `src/modules/item-master/handlers.js:14` |
| `handleCreateMachine` | `src/modules/outward/handlers.js:194` |
| `handleCreateMachineFirst` | `src/modules/outward/OutwardPage.jsx:168` |
| `handleCreatePO` | `src/modules/order-pipeline/handlers.js:41` |
| `handleDelete` | `src/modules/users-roles/RoleManagementPage.jsx:131` |
| `handleDeleteAttachment` | `src/modules/machine-tracker/handlers.js:1386` |
| `handleDeleteBOM` | `src/modules/bom/handlers.js:125` |
| `handleDeleteChecklistTemplate` | `src/modules/settings/handlers.js:119` |
| `handleDeleteItemRow` | `src/modules/item-master/handlers.js:77` |
| `handleDeleteMachine` | `src/modules/machine-tracker/handlers.js:1304` |
| `handleDeletePO` | `src/modules/order-pipeline/handlers.js:370` |
| `handleDeleteRequest` | `src/modules/item-master/InventoryPage.jsx:666` |
| `handleDeleteVendor` | `src/modules/vendors/handlers.js:32` |
| `handleDuplicateBOM` | `src/modules/bom/handlers.js:69` |
| `handleEditVendor` | `src/modules/vendors/handlers.js:20` |
| `handleExportExcel` | `src/modules/settings/SettingsPage.jsx:200` |
| `handleFillRack` | `src/modules/machine-tracker/handlers.js:223` |
| `handleFinishTransfer` | `src/modules/machine-tracker/handlers.js:297` |
| `handleFollowUpDone` | `src/modules/order-pipeline/handlers.js:608` |
| `handleFuDone` | `src/modules/order-pipeline/OrderPipelinePage.jsx:144` |
| `handleFulfillGroup` | `src/modules/pending-stock/handlers.js:146` |
| `handleFulfillPending` | `src/modules/pending-stock/handlers.js:63` |
| `handleImport` | `src/modules/item-master/ItemImportModal.jsx:68` |
| `handleInventoryCorrection` | `src/modules/item-master/handlers.js:257` |
| `handleAddInward` | `src/modules/inward/handlers.js` |
| `handleInwardComplete` | `src/modules/inward/handlers.js:14` |
| `handleInwardSave` | `src/modules/inward/handlers.js` |
| `handleAddOutwardAtomic` | `src/modules/outward/handlers.js` |
| `handleBOMIssueAtomic` | `src/modules/outward/OutwardPage.jsx` |
| `handleIssuePendingPart` | `src/modules/pending-jobs/handlers.js:292` |
| `handleKeyDown` | `src/app/layout/GlobalSearch.jsx:161` |
| `handleLogoUpload` | `src/modules/settings/SettingsPage.jsx:87` |
| `handleLowStockDraftsDone` | `src/app/App.jsx` |
| `handleManualSubmit` | `src/modules/outward/OutwardPage.jsx:225` |
| `handleOverrideRating` | `src/modules/machine-tracker/handlers.js:1402` |
| `handlePullBackHandover` | `src/modules/machine-tracker/handlers.js:1174` |
| `handleRaisePendingItem` | `src/modules/pending-jobs/handlers.js:24` |
| `handleReceive` | `src/modules/order-pipeline/OrderPipelinePage.jsx:150` |
| `handleReceivePendingItem` | `src/modules/pending-jobs/handlers.js:108` |
| `handleReceivePO` | `src/modules/order-pipeline/handlers.js:145` |
| `handleRegisterSignature` | `src/app/App.jsx:1197` |
| `handleReject` | `src/modules/order-pipeline/ApprovalsPage.jsx:16` |
| `handleReleaseHandover` | `src/modules/machine-tracker/handlers.js:1330` |
| `handleTakeFromRack` | `src/modules/machine-tracker/takeFromRack.js:17` |
| `handleRemoveRackMachine` | `src/modules/bom/handlers.js:16` |
| `handleRenameBOM` | `src/modules/bom/handlers.js:203` |
| `handleReserveRackSlot` | `src/modules/machine-tracker/handlers.js:216` |
| `handleReset` | `src/modules/users-roles/RoleManagementPage.jsx:144` |
| `handleResetPassword` | `src/modules/users-roles/UserManagementPage.jsx:406` |
| `handleResolvePendingItem` | `src/modules/pending-jobs/handlers.js:103` |
| `handleRestoreBOM` | `src/modules/bom/handlers.js:182` |
| `handleRestoreItemRow` | `src/modules/item-master/handlers.js:94` |
| `handleRestoreVendor` | `src/modules/vendors/handlers.js:50` |
| `handleReverseReceive` | `src/modules/order-pipeline/handlers.js:411` |
| `handleSave` | `src/modules/item-master/AddItemModal.jsx:186` |
| `handleSaveBomChecklist` | `src/modules/bom/handlers.js:261` |
| `handleSaveBomTrialTemplate` | `src/modules/bom/trialTemplateHandlers.js:21` |
| `handleSetBomTrialLinks` | `src/modules/bom/trialTemplateHandlers.js:41` |
| `handleSetBomJoinPair` | `src/modules/bom/bomJoinPairHandlers.js:21` |
| `handleJoinMachines` | `src/modules/machine-tracker/machineJoinHandlers.js:32` |
| `handleLeaveMachineGroup` | `src/modules/machine-tracker/machineJoinHandlers.js:67` |
| `handleAutoJoinPaired` | `src/modules/machine-tracker/machineJoinHandlers.js:96` |
| `handleSaveEdit` | `src/modules/item-master/InventoryPage.jsx:694` |
| `handleSaveModules` | `src/modules/settings/handlers.js:25` |
| `handleSaveSettings` | `src/app/App.jsx:394` |
| `handleSaveUserDepartments` | `src/modules/settings/handlers.js:124` |
| `handleSetItemDefaultRate` | `src/modules/item-master/handlers.js:117` |
| `handleSetMachineHold` | `src/modules/machine-tracker/handlers.js:1239` |
| `handleSetWorkingDay` | `src/app/App.jsx:1000` |
| `handleStageUpdate` | `src/modules/machine-tracker/MachinePage.jsx:1653` |
| `handleStartProduction` | `src/modules/machine-tracker/handlers.js:145` |
| `handleSubmit` | `src/app/LoginPage.jsx:167` |
| `handleSubmitDuringWorkChecklist` | `src/modules/machine-tracker/handlers.js:1116` |
| `handleTest` | `src/modules/whatsapp/WhatsAppPage.jsx:236` |
| `handleToggleStatus` | `src/modules/users-roles/UserManagementPage.jsx:358` |
| `handleUndoStockEntry` | `src/modules/inward/handlers.js:102` |
| `handleUpdateBOM` | `src/modules/bom/handlers.js:21` |
| `handleUpdateChecklistTemplate` | `src/modules/settings/handlers.js:99` |
| `handleUpdateItemRow` | `src/modules/item-master/handlers.js:44` |
| `handleUpdateMachineStage` | `src/modules/machine-tracker/handlers.js:42` |
| `handleUpdatePO` | `src/modules/order-pipeline/handlers.js:89` |
| `handleUpdateStock` | `src/app/App.jsx:1023` |
| `handleSaveTrialVideo` | `src/modules/trial-certificate/handlers.js:79` |
| `handleSkipTrialVideo` | `src/modules/trial-certificate/handlers.js:125` |
| `handleUpdateTrialCertificate` | `src/modules/trial-certificate/handlers.js:15` |
| `handleUploadAttachment` | `src/modules/machine-tracker/handlers.js:1367` |
| `HistoryPage` | `src/modules/reports/HistoryPage.jsx:208` |
| `InventoryPage` | `src/modules/item-master/InventoryPage.jsx:433` |
| `InwardPage` | `src/modules/inward/InwardPage.jsx:29` |
| `LoginPage` | `src/app/LoginPage.jsx:134` |
| `MachinePage` | `src/modules/machine-tracker/MachinePage.jsx:124` |
| `OrderPipelinePage` | `src/modules/order-pipeline/OrderPipelinePage.jsx:23` |
| `OutwardPage` | `src/modules/outward/OutwardPage.jsx:29` |
| `PendingPage` | `src/modules/pending-stock/PendingPage.jsx:31` |
| `PurchasePage` | `src/modules/order-pipeline/PurchasePage.jsx:15` |
| `ReportCenterPage` | `src/modules/reports/ReportCenterPage.jsx:19` |
| `RoleManagementPage` | `src/modules/users-roles/RoleManagementPage.jsx:35` |
| `SettingsPage` | `src/modules/settings/SettingsPage.jsx:35` |
| `UserManagementPage` | `src/modules/users-roles/UserManagementPage.jsx:31` |
| `VendorsPage` | `src/modules/vendors/VendorsPage.jsx:21` |
| `WhatsAppPage` | `src/modules/whatsapp/WhatsAppPage.jsx:25` |

* **Item Master — no Export / Import for a store login** (2027-01-01, owner 09:57 "स्टोर वाले से ऑथोरिटी ले लो कि वो इंपोर्ट एक्सपोर्ट नहीं कर सकता है"):
  `src/modules/item-master/itemMasterAccess.js` `itemMasterTransferAllowed(canDo)` hides the Export and Import (formerly Import Items) buttons for a
  login that issues BOMs but cannot approve purchases or add items. Every other login keeps them. Test: `tests/storeNoItemExport.test.mjs`.
149. Scout bug fixes (2027-01-02, fix/scout-bugs-0102; owner standing yes for bug fixes + the 2027-01-01 16:08 fast-button approval for the MT guard). (1) Machine Tracker background saves: tab-close "Leave site?" guard + Sign Out waits up to 10 s ("Saving… please wait") then asks (`src/utils/backgroundSaves.js`, one added subscribe line in `fastCore.js`, `UserProfileMenu.jsx`). (2) BOM drawer "Issuing N units" / pending / over-issued totals go through `roundQty` (no more 0.30000000000000004). (3) Item Master edit: a thrown save (network drop) gives the red "Not saved" path like create (`itemUpdateSafe`), and an edit racing an Archive of the same item is refused ("Already saving") instead of putting the archived item back on screen (edit also holds `item-archive-state:<code>`). (4) Pending Stock: the "To give" line says "No hand-over part to give. N missing item(s) listed below." when the Missing Items tiles count rows (`toGiveEmptyText(jobs, rows, shortfallN)`); green Ready text (All Ready / Ready / stock number) uses `--ps-ready-ink` (#166534 light ≈ 7:1, #4ade80 dark). (5) Settings at 390: the company "Editing" name wraps (was cut to 31 px) and the page subtitle wraps. (6) `tests/e2e/page-smoke.mjs` waits for the real signed-in / staff-card signal instead of fixed sleeps (assertions unchanged). Tests: `tests/scoutBugs0102.test.mjs`, `tests/scoutBugs0102ItemMaster.test.mjs`.

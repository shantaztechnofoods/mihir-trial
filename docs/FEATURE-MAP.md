# SHANTAZ ERP (MIHIR TRIAL): feature map

**Read this before you propose a new idea.** It lists what the ERP already does, module by module,
with a `file:line` for each point. If an idea is already here, it is not new.

* Snapshot: Trial `main` at `0882cff` (PR #362), 2026-12-05.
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

* **Login** (`LoginPage`, `app/LoginPage.jsx:120`): username/password sign-in (`handleSubmit` `:134`),
  Show/Hide password `:297`, Retry when the server cannot be reached `:249`, and a cinematic 3D logo intro
  (`shared/components/LoginBrand3D.jsx`, `shantazLogoScene.js`). "Sign in again" banner when the session expires `app/App.jsx:802`.
* **Sidebar** `app/layout/Sidebar.jsx`: 16 pages in sections (`app/layout/navItems.js:17`), collapse/expand `:135`,
  Search button `:55`. On a phone, a bottom bar with "More" / "All pages" `app/App.jsx:1586`.
* **Global search** `app/layout/GlobalSearch.jsx`: search items, POs, vendors and machines (each type only for roles that
  can open its page, `app/layout/notifAccess.js`), with keyboard navigation
  (`handleKeyDown` `app/layout/GlobalSearch.jsx:161`), **voice search** (mic) `:182`, Clear `:181`, Show all `:253`.
* **Notification panel** `app/layout/NotificationPanel.jsx`: Dismiss one `:63`, Clear all `:37`. Shows (and the bell badge counts)
  only notifications for pages the role can open; dismissed ids are kept per user in localStorage (`app/layout/notifAccess.js`),
  and cleared from memory on logout / user change. Search and the panel trap focus (`useDialogFocus`, `aria-modal`).
  **Off-day reminder** (Super Admin / Admin only, 2026-12-06): 2 days before, 1 day before and on a Tuesday / holiday —
  "Tue 9 Dec is a holiday — tap to make it a working day"; after an off day with hand-over activity — "Was Tue 9 Dec a working day?".
  Tap → `WorkDaySheet` (`app/layout/WorkDaySheet.jsx`: Make working day / Keep holiday) → `handleSetWorkingDay`. Dismissed per date
  per user (localStorage, `readWorkDayDismissed`).
* **Profile menu** `shared/components/UserProfileMenu.jsx`: edit own name/details (`handleSave` `:308`),
  change own password (`handleSave` `:427`, Update Password `:552`), Light/Dark theme switch (`shared/ui/ThemeSwitch.jsx`).
* **Access denied page** (`AccessDeniedPage`, `shared/components/AccessDeniedPage.jsx:3`): "Go to Home" when a role may not open a page.
* **Crash safety**: error boundaries with Reload / "Sign out and reload" (`shared/components/AppErrorBoundary.jsx:65`),
  automatic reload when a new build's files are missing (`utils/lazyImport.js:39`).
  Big popups (PO wizard, Receive Goods, Item import, Vendor import) sit in their own `SafeBoundary`
  (`shared/components/SafeBoundary.jsx`, `message` prop): a crash shows "Something went wrong, close and try again"
  with a Close button instead of a blank page.
* **Offline banner** (`shared/components/OfflineBanner.jsx`, `utils/online.js`): shows "no internet", and buttons
  marked `data-needs-net` refuse to save while offline (no offline queue; owner decision 3 Nov).
* **Sentry** error reporting (`shared/sentry.js`), **haptic tap** (10 ms vibration, can be switched off; `utils/haptics.js:43`),
  **motion** (count-ups, view transitions, celebrate tick; `shared/motion/*`, `utils/worldMotion.js`).
* **Ready machines popup** for Super Admin/Admin: new Ready machines since the last visit
  (`modules/machine-tracker/ReadyMachinesPopup.jsx`, mounted `app/App.jsx:1391`, rules `utils/readyPopup.js`).

**Shell write paths (shared by several modules):**

* `handleUpdateStock` `app/App.jsx:1023`: the single stock engine call (+/− qty with an event label → `itemsStore.updateStockAndHistory`
  → RPC `record_stock_movement`). Every stock change in the ERP goes through it.
  **Cross-device guard** (2026-12-07, data safety C-8 / R-F1): when the screen's stock would shrink a stock-out (or clamp it to 0),
  it re-reads the live stock first (`itemsStore.fetchItemStock`, rule `utils/stockClampGuard.js`): enough → the FULL qty moves;
  still short → refused with "only N in stock, M requested — nothing was changed". Never sends less than asked. Supabase mode only.
* `handleSaveSettings` `app/App.jsx:394`: saves org settings (Settings, WhatsApp, Department Workflow).
* `handleRegisterSignature` `app/App.jsx:1195`: saves a user's drawn signature (used at Accept and in Settings).
* `logAudit` `app/App.jsx:993`: appends to the audit log (append-only).
* `reconcileItems` `:447`, `flashStockError` `:457`, `flashSaveError` `:478`: re-read DB truth, show a clear error when a save fails.
* `notifyMachineComplete` `app/App.jsx:1115`: when the last shortfall of a BOM issue is filled, adds "All materials issued" to that machine's history.
* `guarded` `app/App.jsx:1275`: double-click guards (one save at a time; `utils/inFlight.js`, "Already saving — please wait a moment.").

**Cross-module rules:**

* **Permissions per role.** `canDo(module, action)` hides buttons (`app/App.jsx:1087`), `canView(page)` hides pages.
  Default roles in `auth/authStore.js`: `Admin` `:10` (all pages, all actions), `Purchase Manager` `:26`
  (pipeline create/approve/reject/ordered/receive, inward), `Store Manager` `:41` (stock adjust, inward, outward, pending),
  `Production` `:69`, `dept_staff` "Department Staff" `:85` (own department only). `super_admin` passes every check.
  The database (RLS, migrations 006, 035, 053, 058, 073) is the real enforcer.
* **Archive instead of delete.** Items, vendors, BOMs and checklist templates are archived and can be restored
  (`utils/archive.js`, `shared/components/ArchivedSection.jsx` Restore `:61`). The database blocks hard deletes
  (migration `070_no_hard_delete`). The only real deletes: Super Admin "Delete machine" and "Delete PO record" (test records).
* **Module on/off switch.** Whole modules can be switched off (Settings → Modules, super admin), capped per deployment
  by `VITE_ENABLED_MODULES` (`utils/modules.js:24`, `effectiveEnabledModules` `:63`). Settings/Users/Roles are always on.
* **Every mutation writes an audit event** (types listed in `tests/regression.test.mjs` `AUDIT_EVENT_TYPES`).
* **Live updates (realtime):** other users' changes appear without reload (`src/realtime/`, migrations 064, 067).
* **Local mode:** every store also works on localStorage when Supabase is off (`config/env.js` `isSupabaseEnabled`).
* **Dates are IST** (`stores/localDate.js`, `utils/vendorOnTime.js:20`).
* **ERP screens are English only** (`tests/englishOnlyUi.test.mjs`).

---

## 1. Dashboard (`modules/dashboard/`)

**Purpose:** a one-screen overview of stock, purchase and production, with links into each module.

* Greeting header + "+ New PO" (opens Order Pipeline) `DashboardPage.jsx:184-187`.
  The old "WhatsApp Alert" / "Send Report" placeholder buttons (no click action) were removed on 2026-12-06.
  Every Dashboard link is role-aware: a link to a page this role can't open is hidden, and the PO tiles and
  the Pending PO Approvals card show only for roles that can open Order Pipeline. Counts come from
  `modules/dashboard/dashboardStats.js` (Delayed excludes machines on hold / waiting to accept; On Hold counts each
  machine once; Materials Blocking adds up pending qty per item code, rounded with `roundQty`).
* **Nine KPI tiles**, each tile opens its page `:153-161`, `:199`: Total SKUs, Critical Stock, Pending POs, Open PO Value,
  In Production, Machines Ready, Pending Materials, Pending Approvals, In Follow Up.
* **Production overview** tiles `:243-246`: Delayed machines, On Hold, Awaiting acceptance, Open pending jobs.
* **Actionable lists** `:302`: (1) Critical stock needing purchase, (2) PO approvals pending, (3) pending materials blocking production,
  (4) machines ready for the next stage. Each has an empty state with a link.
* **Recent stock movements** (live ledger feed from `stock_movements`) `:527`.
* **Data health** card (show-only, never fixes or blocks; owner approved 5 Dec 2026; **Super Admin / Admin only**, same gate as the
  Ready popup `utils/readyPopup.js` `isReadyPopupRole`): "All good ✓" or "N things to check"; tap opens a sheet with each problem's
  plain-English title, count, up to 5 examples and "Open <page>" (Item Master / Order Pipeline / Machine Tracker). Card
  `shared/components/DataHealthPanel.jsx`, mounted right after the Production line panel `DashboardPage.jsx:204`; computed client-side in `app/App.jsx:755` (`useMemo`, re-runs
  when items / POs / machines / hand-overs / pending jobs / settings change). Rules `utils/dataHealth.js` (`runHealthChecks`; tests
  `tests/dataHealth.test.mjs`). Checks: negative or non-number stock; item codes that differ only in capitals/spaces; items with no
  name or unit; approved/ordered/received PO lines with qty ≤ 0 or no rate; received PO with no received date; two machines with the
  same BOM + serial; a waiting hand-over for a machine that does not exist; a Ready machine with an open pending job; a machine in one
  department for over 3× its target (working time, `handoverLogic.computeElapsedMinutes`; skips On Hold and machines waiting on a
  hand-over). Not checked on purpose: inward rows with unknown item codes (archived items load later, so it would false-alarm).
* **Production line today** (`ProductionLinePanel.jsx:141`, only for logins that may open Machine Tracker): Rack → Assembly → Mechanical →
  Electrical → Trial → Ready with counts, On time / Near limit / Late / On hold in words + icons, "Ready today: N",
  "Needs attention" list (late or on hold, max 5), department head name under each stage, Hide/Show, "See all in Machine Tracker" `:202`.
  Tapping a stage opens Machine Tracker on the matching filter. Rules: `productionLine.js`.
* **3D view** of the production line (optional tap, opens on Line by default, not remembered, hidden below 420 px):
  real BOM photo cut-outs, info tags, previous/next department `Line3DView.jsx:164-166`, "Open in Machine Tracker" `:384`.
  Device check before three.js loads (`gpuCheck.js`: WebGL, failIfMajorPerformanceCaveat, deviceMemory /
  hardwareConcurrency) → full, safe (DPR 1, no shadows / env map / blur; only for a software / blocklisted GPU,
  so 4 GB laptops and tablets keep the full scene) or Line with an English note; no first frame within 8 s
  AFTER the photos and three.js have downloaded, or WebGL context lost → back to Line with a note
  (`tests/dashboard3dSafe.test.mjs`, `tests/dashboard3dQuality.test.mjs`). Late words: Delayed list and
  Production Line say "Late by 3h", same as the Machine Tracker card (`tests/lateByWording.test.mjs`).

**Data flow:** reads items, POs, follow-ups, pendingLog, machineLog, handovers and stock_movements. Writes nothing.

---

## 2. Item Master (`modules/item-master/`, page id `inventory`)

**Purpose:** the list of all items with stock, minimum, status, rates, vendor and location.

* **Item table/cards** (`InventoryPage`, `InventoryPage.jsx`) with search by code, name, vendor and **location** `:598`, category filter `:888`,
  sortable columns incl. Location `:738`, Clear filters `:904`.
* **Metric cards** `:779-797`: Total SKUs, **Critical**, **Low Stock**, Safe, **Idle stock**.
* **Idle stock** (show-only, never blocks anything; owner approved 5 Dec 2026): an item with stock > 0 and **no inward or outward
  movement for 90+ days** (never moved → counted from its created date, `items.created_at`). Rule in `utils/idleStock.js`
  (`idleStatus`, `lastMovementByCode`, `idleSummary`; tests `tests/idleStock.test.mjs`); movement = App's `inwardLog` + `outwardLog`
  (no extra query). Grey chip **"No movement 90d+"** on the row and phone card (`InventoryPage.jsx:361`); **Idle stock** card shows
  the count and value (stock × last purchase rate, else default rate; "—" when no rate) and taps to filter (`:789`); **Idle** filter chip too (`:879`).
* **Quick Add Stock / Remove Stock** per row `:400`, `:406` (needs `inventory.adjust`); Edit `:412`; More (opens detail) `:418`.
* **Add Item** (`AddItemModal.jsx`, `handleSave` `:186`; page `handleAddItem` `InventoryPage.jsx:650`): code, name, category, unit,
  opening stock, **minimum stock**, **Storage Location** (e.g. "Rack M-2, Bin 4") `AddItemModal.jsx:335`, purchase rate, GST rate,
  vendor, **critical item flag** + how it is checked at outward (checkbox or serial numbers; migration 026), check points, photo/drawing upload `:642`.
* **Edit item** (`handleSaveEdit` `InventoryPage.jsx:702` → `handleUpdateItemRow` `handlers.js:44`): rename, change category, min, vendor, rates.
  Editing **never changes stock** (`stores/itemsStore.js:359`; DB trigger `items_stock_guard`, migration 074).
* **Item detail** (`ItemDetailModal.jsx`): stock bar, value, history of every movement, **price history** (`shared/components/PriceHistory.jsx`),
  Add/Remove stock with a confirm step (`handleAdjust` `:71`, Confirm `:300`), Edit `:782`, Archive `:783`.
* **Archive item** (named confirm modal "Archive item", no typing) `InventoryPage.jsx:1060`; `handleDeleteRequest` `:674`, `handleConfirmDelete` `:682`
  → `handleDeleteItemRow` `handlers.js:77` (archives, never deletes). **Restore** from the Archived section → `handleRestoreItemRow` `:94`.
* **Import Items from Excel** (`ItemImportModal.jsx`, `handleImport` `:68`) → `handleBulkAddItems` `handlers.js:158` (new + update, failures listed).
* **Export** the table as it is filtered/sorted to Excel `InventoryPage.jsx:750`.
* **Price changes report** (purchase/admin roles: `pipeline.approve`) `:748`, `PriceChangesSheet.jsx`: the biggest rate rises/falls over a period, tap opens the item.
* **Default purchase rate**: "Save as Default Rate" in the PO wizard → `handleSetItemDefaultRate` `handlers.js:117`; the next PO line auto-fills it.
* **Clear Demo Data** (Trial and Live, Super Admin / Admin only via `canClearDemoData={isAdminUser(currentUser)}` + `inventory.delete`) `InventoryPage.jsx:767` (typed ARCHIVE confirm `:285`), `ClearDemoDataModal` `:174`: archives (restorable, never deletes) demo items and BOMs together; BOMs box starts unticked; already-archived rows are skipped.
* `handleCreateItemRow` `handlers.js:14` (create), `handleInventoryCorrection` `handlers.js:257` (Super Admin correction, see §21; wired to the **Correct stock** button in the item detail, `ItemDetailModal.jsx:759` → `handleCorrect` `ItemDetailModal.jsx:81`).

**Business rules:** status is computed from stock and minimum (`shared/format.js:21` `recomputeStatus`):
stock ≤ 0 → **critical**; stock ≤ min and below 15 % of min → **critical**; stock ≤ min → **warning ("Low")**; otherwise **safe**.
**Data flow:** items feed Outward/BOM issue, Pending Stock, Order Pipeline (Low Stock column), Dashboard, Analytics, AI Assistant, Reports.

---

## 3. Inward (`modules/inward/`)

**Purpose:** receive goods into the store by hand (goods receipt), outside a PO.

* Entry form: item, quantity, vendor, notes / invoice number (`InwardPage`, `InwardPage.jsx:101`, `handleSubmit` `:52`), Clear `:229`.
* **Remembers the vendor** (2026-12-05): after a save only item, qty and notes clear; the vendor stays for the next line until changed
  (Clear still clears all). Choosing an item while the vendor is empty pre-fills its preferred vendor (`utils/preferredVendor.js`:
  `vendorLinks` Preferred → `vendorId` → `item.vendor`). Test `tests/rememberLastChoice.test.mjs`.
* Inward log list `:229` and **Export Log** `:90`.
* Saves the stock (`handleUpdateStock`) and the log row (inline `onAddInward`, `app/App.jsx:1206`).
* **Automatic fulfilment of Pending Stock on inward** → `handleInwardComplete` `inward/handlers.js:14`: open shortfalls for that item are
  filled from the new stock, oldest first; with Supabase this is one transaction (RPC `fulfil_pending_on_inward`, migration 074).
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

* **BOM cards** `OutwardPage.jsx:843` with a ⋮ menu `:868`: Open BOM (Issue) `:885`, Edit BOM `:889`, Duplicate BOM `:894`, Archive BOM `:923`,
  "Check points for this BOM" `:712`. Create new BOM dialog `:648` (BOM key, model name, lines, durations, photo, checklist slots).
* **BOM issue** (`handleBOMIssue` `:164`): issue a whole BOM for N units; choose destination **Rack** or **Direct Production**
  (`bom/BOMDrawer.jsx:1593`). Creates the machine first (`handleCreateMachineFirst` `OutwardPage.jsx:159` → `handleCreateMachine` `handlers.js:194`),
  then moves stock (`handleAddOutward` `handlers.js:18`). If a later stock move fails the machine is removed again
  (`handleAbortMachineCreate` `handlers.js:310`).
* **Shortfall → Pending Stock**: lines without enough stock become Pending Stock rows (no stock moves for them).
  Since 2026-12-07 (owner) this applies only to a non-serial issue. A machine issue (Rack, Fill Rack or **Direct Production**, also with a full rack)
  is never blocked by short parts: the shortfall becomes the same "Part not issued at BOM Outward" pending job (Stores, owed;
  `shortToPending` in `BOMDrawer.jsx`, `raiseNotIssuedJobs`) and NO Pending Stock row, so nothing is counted twice. It shows as
  "Missing: <part> × qty" on the rack face and the production card and is received later via Part received
  (e2e `direct-production-rack-full.mjs`, `fill-rack-pending-item.mjs`).
* **Issue aborted** (`handleAbortMachineCreate`): rack machine → `rack_remove_machine`; Direct production (or refused) → put
  on hold "ask Super Admin to delete <serial>" (`abortMachine.js`); local state changes only after the database confirms.
  BOM rollback names any part that was NOT returned to stock.
* **"Not issued" parts → pending jobs owed by Stores** (`raiseNotIssuedJobs` `handlers.js:114`): a part the operator did not issue
  (with a reason) becomes a pending job of kind *owed* on the machine. The machine can move through departments but **cannot become Ready** until it is received.
* **Critical items at issue**: a critical item needs a tick or serial numbers at outward (migration 026, 056).
* **Pending Stock banner** linking to Pending Stock `:1037`.
* **Manual Outward** `:1055` (`handleManualSubmit` `OutwardPage.jsx:203`): item, qty, department/machine, notes, Issue Stock `:1130`.
  The department/machine stays selected after each issue (2026-12-05); only item, qty and notes clear.
  2026-12-07: a burst of Issue Stock clicks issues once and the stock is re-checked inside the lock; max 1,000,000 and whole numbers for Nos.
* **BOM issue safety** (2026-12-07): a burst of Rack / Direct Production clicks commits once (`BOMDrawer` sync lock) and the serial is checked
  again right before the machine is created (`outward/issueGuards.js` via `handleCreateMachineFirst`). A negative / decimal-Nos issue
  quantity shows an inline error under the box (it used to become 0 silently). Phone Back asks "Discard this entry?" in-page.
* **Outward history** list `:1143`. Manual rows have an admin **Undo** (same handler as Inward, `handleUndoStockEntry`).
* `handleRemoveRackMachine` `handlers.js:383`: Remove from rack returns that machine's issued materials to stock (only while still on the rack).
* Permissions: `outward.bom`, `outward.manual`, `outward.editBOM`, `outward.delete`.

---

## 5. BOM (`modules/bom/`, opened from Outward and Machine Tracker)

**Purpose:** the bill of materials for each machine model, plus its targets, photo and checklists.

* **BOM drawer** (`BOMDrawer.jsx`): lines with item search, quantities, **critical items** section `:870`, **BOM cost panel**
  (component rates from the last received PO / default rate) `:766`, `utils/bomCost.js`, check points `:984`, Checklist `:1088`, Discard Changes `:1155`.
* **Paste from Excel** (`BOMPasteLines.jsx:54`, `utils/bomPaste.js`).
* **Department target durations per BOM** (`bomDurations.js`, migration 041); **BOM photo** upload (`BomFields.jsx:40`, migration 061).
* **Per-line check points** (`BomLineCheckPointsModal.jsx`, migration 037).
* **BOM checklists** per department × stage: make a list, add/edit/move/remove points, Copy to another slot (`BomChecklistsPanel.jsx:202-246`)
  → `handleSaveBomChecklist` `handlers.js:261` (an emptied list is switched off, never deleted).
* Create `handleCreateBOM` `:29`, edit `handleUpdateBOM` `:21`, **Duplicate** `handleDuplicateBOM` `:69` ("-COPY", new colour),
  **Rename** `handleRenameBOM` `:203`, **Safe archive** `handleDeleteBOM` `:125` with `computeBOMDeletionInfo` `:115`
  (shows what uses it; rack machines are cleared through `handleRemoveRackMachine` `:16`), **Restore** `handleRestoreBOM` `:182`.
* Physical rack layout per BOM family (M/R tiers, slots, pairs; `utils/rackSlots.js:27`).
* **Trial certificate form** per BOM (2026-12-07): Details → dropdown Standard (default) / SRM (`TrialCertFormField`, `BomFields.jsx`);
  stored as `trialCertForm` in `bom_definitions.dept_durations._trialCertForm` (`stores/bomsStore.js`, no migration); copied by Duplicate.

---

## 6. Pending Stock (`modules/pending-stock/`)

**Purpose:** material shortfalls left when a BOM was issued without enough stock.

* List grouped by BOM issue with three summary tiles (`PendingPage`, `PendingPage.jsx:495`), live stock beside each line `:47`.
* **Give one line** → `handleFulfillPending` `handlers.js:63`; **Give All (n)** for an issue `:600` → `handleFulfillGroup` `handlers.js:146`.
* **Critical item confirmation** (tick or serials) before giving a critical item `:651`.
* View BOM `:606`; **Clear All** `:540` → `handleClearPending` `handlers.js:25` (`pending.clear`).
* Automatic fill on Inward and on PO receive (see §3, §7). When the last shortfall is filled the machine gets "All materials issued".
* **Order status chip** on every short line (read-only, never blocks; owner 5 Dec 2026): "On PO-123 · due 12 Dec",
  "PO-123 · 2 days late" (red), "In draft PO-123" (amber), "Not ordered yet" (red), or "On PO-123 · no date".
  Logic in `utils/pendingOrderStatus.js` (newest open PO with that item code; received/rejected/cancelled ignored; late by local IST date),
  `pos` passed in read-only from `app/App.jsx` (`OrderChip` in `PendingPage.jsx`). Tests: `tests/pendingOrderStatus.test.mjs`.
  Not shown in Machine Tracker yet.
* Permissions `pending.fulfill`, `pending.clear`.
* **Give one line** reduces that line's own row (by id) when a machine has two lines with the same item code (2026-12-07 bug hunt;
  before, the first line was saved and both were reduced on screen). Tests `tests/inwardPendingHunt.test.mjs`.
* **Two devices, one line** (2026-12-07, data safety C-6): Give one line / Give All save the pending row only while its qty is still
  the qty the screen read (`updatePending` / `deletePending` with `expectedPendingQty`, no migration). Zero rows → the stock goes
  back and "Already given on another device". Tests `tests/dataSafetyHandlers.test.mjs`, `tests/dataSafetyStores.test.mjs`.

---

## 7. Order Pipeline (`modules/order-pipeline/`, page id `pipeline`)

**Purpose:** one board from low stock to received purchase orders.

* **Low Stock column** `OrderPipelinePage.jsx:302`: every critical/warning item **without an active PO** (`:100-113`), critical first,
  shortage and **recommended order qty = max(2×min − stock, min)** `:317`. An item leaves the column when a PO covers it and
  **returns automatically when that PO is rejected** `:93`. Collapsed to 10 with "+N more" `:391`.
* **Create PO from a Low Stock card** (qty picker with Current / Min / Shortage / Recommended) `:1032`.
* **Phone Back in the PO popup** (2026-12-07): an untouched PO just closes; with changes an in-page "Discard this entry?" asks first
  (`shared/components/BackGuard.jsx`, also used by the BOM issue screen). It never leaves the ERP.
* **Create Vendor PO wizard** `:271`, `:595`: pick a vendor that has preferred low-stock items, items are pre-filled.
  This is the closest thing to "auto-PO": **no PO is ever created without a person pressing save.**
* **PO wizard** (`POModal.jsx`, `handleSave` `:228`): vendor, lines with item search, GST purchase type (`utils/gst.js`), rate auto-fill
  from default/last rate, price history beside each line, vendor's low-stock items "add all" `:499`, attachments `:625`,
  Save Draft `:708`, Submit for Approval `:712` → `handleCreatePO` `handlers.js:28` / `handleUpdatePO` `:71` (PO number from the DB, migration 074).
* **Approval column**: Approve `:441` / Reject with a reason (`handleReject` `OrderPipelinePage.jsx:133`, Confirm Reject `:953`).
  **Costlier-than-last-time flag** `:430`: one amber line on the approval card when any line's rate is above the last price paid
  ("2 items costlier than last time · up to +32%", hover lists each item) — `costlierLines` / `costlierLabel` in `utils/priceHistory.js`.
  Display only: no confirm, approve stays one tap, no permission change.
* **View PO / PO detail rate column** (`OrderPipelinePage.jsx:787`, `PODetailModal.jsx:109`): `RateDeltaChip upOnly` beside each rate
  ("↑ ₹3 (+23%)"); nothing shown when same, cheaper or first purchase.
* **Order column**: Confirm Order + ETA (`handleConfirm` `OrderPipelinePage.jsx:138`, Confirm & Start Follow-Up `:986`, custom date `:977`) → `handleConfirmOrder` `handlers.js:439`.
* **Follow-ups**: due / overdue list, Follow-Up Done (`handleFuDone` `OrderPipelinePage.jsx:144`) → `handleFollowUpDone` `handlers.js:463`.
* **Mark Received** (`handleReceive` `OrderPipelinePage.jsx:150`) → `handleReceivePO` `handlers.js:116`: stock in, inward rows, **open Pending Stock for those
  items filled automatically**, one DB transaction (RPC `receive_po`). The fill is planned **once per item code** (an item on two
  lines of one PO is added up first; `receiveMath.js`), stock gets received − filled, and each on-screen inward row
  is the qty that actually arrived on that line (owner rule, 075; 0-qty lines skipped, `inward_ids` mapped by line index). The "Received" activity entry keeps `added` + `fills`.
  The page waits for the receive and shows "Received" only when it worked. A PO whose ordered total is 0 can still be closed:
  "Mark received (no quantities)" (`ReceiveGoodsSheet.jsx`).
* **WhatsApp the PO to the vendor** (WA `:452`, `utils/whatsapp.js:78`), **PO PDF** `:686` (`utils/poTemplate.js:308`), View PO / PO detail
  (`PODetailModal.jsx`: Edit, Delete, Approve, Mark Ordered, Mark Received).
* **PO Search Center** (`POSearchCenter.jsx`): search all POs, paged.
* **Super Admin corrections**: **Reverse Receive** `:922` → `handleReverseReceive` `handlers.js:330` (takes back only what the receive added = received − pending filled,
  reopens / re-creates the Pending Stock rows that receive filled, audit `po_receive_reversed` lists `stockTakenBack`,
  `pendingReopened`, `pendingRestored`; POs received before this record existed fall back to the received qty; PO back to ordered);
  **Delete Record** (test/incorrect PO) `:883` → `handleDeletePO` `handlers.js:307`.
* **PO template settings** (`POSettings.jsx`, shown in Settings): several companies, active company, logo, T&C, declaration, reset to default.
* Older screens kept but not in the menu: `PurchasePage` (`PurchasePage.jsx:14`), `ApprovalsPage` (`ApprovalsPage.jsx:10`, `handleApprove` `:15`,
  `handleReject` `:16`, `handleApproveAll` `:17`).
* Permissions `pipeline.create/approve/reject/ordered/receive/delete`.

---

## 8. Vendors (`modules/vendors/`)

**Purpose:** the supplier list.

* List with search and metric cards: Total, Preferred, Under Review, Poor (`VendorsPage`, `VendorsPage.jsx:192-210`).
* **On-time % and stars from real PO deliveries** (`utils/vendorOnTime.js:41`, shown `VendorsPage.jsx:248`).
* Add / edit (`VendorModal.jsx`, `handleSave` `:28`) → `handleAddVendor` `handlers.js:12`, `handleEditVendor` `:20`.
* **Archive vendor** `:176` → `handleDeleteVendor` `handlers.js:32`; **Restore** → `handleRestoreVendor` `:50`.
* **Import from Excel** `:196` (`VendorImportModal.jsx`, `handleImport` `:49`) → `handleBulkAddVendors` `handlers.js:64`.
* WhatsApp the vendor (WA) `:282`. A vendor marked *preferred* on an item drives the Vendor PO wizard.
* Permissions `vendors.add/edit/delete`.

---

## 9. Machine Tracker (`modules/machine-tracker/`, page id `machines`)

**Purpose:** follow every machine from BOM issue through Rack, Assembly, Mechanical, Electrical, Trial to Ready.
Stages: `shared/machineStages.js:7`; department order: `utils/handoverLogic.js:6`.

**Screens and buttons** (`MachinePage`, `MachinePage.jsx`):

* **Issue a BOM** section embedded at the top (Show/Hide) `:1741`, `:1749`.
* **Summary boxes = filters** (On rack, Active, Ready, On hold…) `:2625`, clickable cards `:2301`, search machines `:1689`, which-screen bar `:3226`.
* **"Today" line and near-limit strip** (MT UX pack): what was sent/accepted/late today (`mtUx.js:165`), a small dismissible
  warning when a machine has used 80 % of its department time (`NEAR_LIMIT_SHARE`, `mtUx.js:66`; `MachinePage.jsx:1114`),
  and a "next step" button per card (`nextStepFor`, `mtUx.js:24`).
* **Time ring around the machine photo** (staff "In your department" cards, owner option A, 2026-12-06): `TimeRing.jsx`
  draws an SVG ring showing how much of the department target time is used, from the same `deptTimerOf` timer the chip uses
  (`timeRing.js`: `ringTimerInput` is the one place that reads the timer; `ringTone` uses the chip's own `deptTimerOf` level, so ring and chip
  always agree: green normally, amber from 80 %, red + gentle pulse when late, grey on hold; `timeRing.css`, reduced-motion safe). UI only; the "left / late" chip stays the text.
* **My work / All machines** switch `:2346`, `:2354`; My Work buckets "Go and fix / Take in / Working on / **Still owed**" `:2410`;
  **My department / All departments** (`MyWork.jsx:85`). Staff **My Dashboard** (own departments only) `:1915`, `:4107`, `StaffMyDashboard.jsx`.
* **Pending acceptance** section at the top `:2211`; **Departments that have been called** `:2470`; **released off the rack, waiting to be picked up** `:2376`.
* **Pending Jobs** section `:2176` and the issue detail popup `:2573`.
* **Delay reasons card** "Why machines got delayed" (period filter; `DelayReasonsCard.jsx:40`, `utils/delayReasons.js`) `:2674`.
* **Arrival alert sound** on/off `:1890`.
* **Production Rack View** `:2677`: physical racks by tier/family/column with crate faces `:2768`; each crate shows whether the BOM
  **can be filled** — since 2026-12-07 Fill Rack is never hidden because of stock: `bomFillCheck(...).fillable`; short / unknown parts are issued as far as stock goes and the rest become "Part not issued at BOM Outward" pending jobs (Stores, owed, `raiseNotIssuedJobs`), shown as "Missing: <part> × qty" on the rack face (`data-rack-missing`) and the production card (`data-card-missing`), received later through Part received (`bomFillCheck`, `utils/rackSlots.js:245`, `MachinePage.jsx:2732`); **Fill Rack** on an empty unit `:2728`
  → `handleFillRack` `handlers.js:219` (reserve that unit, open that rack's BOM; `handleReserveRackSlot` `:212`);
  **Assign here** (pin a machine to a slot) `:4883` → `handleAssignRackSlot` `:237`; **Remove from rack (restore materials to stock)** `:4974`;
  R-crate "Issue now (received)" `:2993`; "BOM Ready · N Pending" chip `:2816`.
* **Start Production** modal `:4835` → `handleStartProduction` `handlers.js:141` (serial-based: only the chosen rack machines move to Assembly),
  with the Assembly **"Before Starting Work" checklist** `:5570` and "Save · Next machine" `:5616`.
* **Machine card** `:3274`: stage, timers (working minutes only), open issues, assigned team, history (Hide/History `:3675`), attachments and
  **voice notes** (upload/delete `:4019`, `:4034` → `handleUploadAttachment` `handlers.js:1328`, `handleDeleteAttachment` `:1347`).
* **3D view of the machine** (owner approved 2026-12-06, display only): tap the machine photo on a staff card (small "3D" badge) or
  "3D view" on a board card (`Machine3DButton.jsx`) → sheet with the BOM photo first (`Machine3DSheet.jsx`); "View in 3D" (phone) or
  the open tap (laptop) lazy-loads three.js and the procedural model (`machine3dScene.js`, model in `machine3dModel.js`, part names in
  `machine3dParts.js`: Hopper, Body, Motor, Control panel). Turn only ±90° left/right with a small tilt, gentle spring back, no zoom
  (`machine3dControls.js`, tested in `tests/machine3d.test.mjs`); frames only while moving; DPR capped; reduced motion respected;
  no WebGL / context lost → the picture with one line; everything disposed on close. Checklist answers are not linked to parts, so
  labels show part names only. A real CAD/GLB can replace `machine3dModel.js` later.
* **Finish & Transfer** modal `:5083` → `handleFinishTransfer` `handlers.js:291`: before-transfer checklist, **narration is required when the
  department is late**, team picker, "work this department still owes" rows `:5203`. Haptic tap on save.
* **Accept** modal `:5261` (`acceptHistoryEntry` `handlers.js:703`, `handleAcceptHandover` `:765`): **signature** (re-sign `:5425`), optional
  password at accept, accepting team snapshot, before-accept checklist, "Verify & Accept" `:5505`; then the department rating is computed
  (`utils/ratingLogic.js:13`).
* **During-Work Checks** `:2083`, `:5519` → `handleSubmitDuringWorkChecklist` `handlers.js:1116` (a ✗ point needs a reason, saved with the checklist; since 2026-12-07 it no longer raises a pending job — restored as before 6 Dec, owner).
* **Report Issue** (call a department back to a machine) `:3491`, modal `:4717` → `handleRaisePendingItem` (§10).
* **Pending job actions**: Part received / Work completed `:1205`, `:4465`.
* **ON HOLD / Release ON HOLD** with reason chips + "Other" `:3520-3527`, `:4304` (`mtUx.js:48`) → `handleSetMachineHold` `handlers.js:1201`.
* **Pull back** (sender undo within 5 minutes, before accept) `:4397` → `handlePullBackHandover` `handlers.js:1136`; **Admin pull back** `:4114`.
* **Release from rack** (`handleReleaseHandover` `handlers.js:1291`).
* **Change stage (admin correction)** `:3440` (`handleStageUpdate` `MachinePage.jsx:1668` → `handleUpdateMachineStage` `handlers.js:38`).
* **Delete machine** (Super Admin only) `:3538`, `:4295` → `handleDeleteMachine` `handlers.js:1265` (migration 060).
* **Certificate** buttons on Trial machines `:2094`, `:3644`, `:3652` (§11).
* **Reports** chooser `:1617`, `:4149`: Company report `:3660`, Customer report `:3668`, On hold, Pending jobs; viewer with Print / PDF `:4130`.
* **Rating override** (admin) → `handleOverrideRating` `handlers.js:1363` (**defined but no button passes it on**).
* **Appreciation moment** (owner approved 2026-12-06): after a **successful** Finish & Transfer, Trial → Ready send or Accept, a non-modal
  card for < 1.2 s — check badge (gold medal for Ready) turns and settles, light confetti, "Great work, <first name>!" + "Sent to Electrical ✓"
  / "Accepted into Trial ✓" / "Machine is Ready ✓", and "On time" when the department / acceptance timer was met. Never on a failed save,
  taps pass through, reduced motion = static badge (`shared/motion/appreciation.js` `appreciate`, `appreciation.css`; confetti shared with
  `utils/worldMotion.js` `addConfetti`; test `tests/appreciation.test.mjs`).
* **Offline draft** of an open Accept / Finish popup is kept on the device so a reload loses nothing (`mtDraft.js`, `MachinePage.jsx:332`);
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
* **Acceptance timeout** (default 120 min, `handoverLogic.js:40`): a machine not accepted in time is shown **ON HOLD (overdue)** (`isHoldOverdue` `:239`).
  The acceptance clock starts at `handoverClockStart(h)` = `releasedAt || sentAt`; on a rack hop it does not run while the machine
  waits on the rack (migration 036), so a released rack machine is not "Late" at once (2026-12-06).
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
  wherever the machine is (`handlers.js:531-557`, "Still owed" bucket).
* **Pending jobs are tracking, not gates**, except: **a machine cannot be marked Ready while it has open pending jobs**
  (Dashboard hint "Must close before Ready"; parts owed by Stores block Ready until received).
* **Ready only through the Trial Certificate** (§11).
* **Sender undo window 5 minutes** (`SENDER_UNDO_WINDOW_MS` `handoverLogic.js:353`).
* Rack slots: one machine per slot, a slot belongs to one model family, R units go in pairs (DB guards, migrations 045, 047-049).
* WhatsApp triggers (when WhatsApp is on): deadline exceeded once per handover `MachinePage.jsx:371`, transfer complete `handlers.js:481`.
* Permissions: `machines.updateStage`, `machines.finishTransfer`, `machines.accept`, `machines.configDept`, `machines.release`,
  `outward.bom`, `outward.delete`, `inward.submit`; department staff see only their own departments (migration 058).

---

## 10. Pending Jobs and "Add pending" (`modules/pending-jobs/`)

**Purpose:** jobs and issues on a machine (kinds: *fault* = called back, *owed* = still owed by a department, part jobs).

* "Anything still pending?" rows in Finish & Transfer, Accept and BOM Outward (`PendingJobRows.jsx`): 📦 part rows (item + qty) and
  💬 comment rows; Edit / Remove / Save `:34-95`; per-row check points `:160`.
* **"No pending item"**: when nothing is written, the rows stay empty and nothing is created (`pendingItemsProblem` validation on the forms, `MachinePage.jsx:601`).
* `handleRaisePendingItem` `handlers.js:24`: Report Issue — call any department back to a machine; the machine does not move.
* `handleReceivePendingItem` `:108`: the responsible department records the part arrived; the receipt that completes the qty also completes the job (migration 054).
* `handleIssuePendingPart` `:286`: issue the missing part from stock to that machine (outward under the same serial), then close the job.
* `handleResolvePendingItem` `:103`: mark work completed.
* Job history line inside the machine report.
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

---

## 11. Trial Certificate (`modules/trial-certificate/`)

**Purpose:** the Trial department's certificate; **a machine reaches Ready only through it.**

* Fill-in modal (`TrialCertificateModal.jsx`): steps, speeds, timings, checkpoints, draw signature `:130`, Re-draw `:122`,
  **Confirm & Transfer to Ready** / Save certificate `:373` (`handleConfirm` `:67`), Print / Save as PDF `:360`.
* Complete or correct a saved certificate later → `handleUpdateTrialCertificate` `handlers.js:15` (no stage change; audited).
* Rules (`certRules.js`, tests `tests/trialCertRules.test.mjs`): Trial → Ready over the target needs a typed reason (box on Edit and Preview, Confirm disabled until typed; none for a correction); outside tap never closes the form; signature date = `signedAt` (set once), `updatedAt` separate; a failed correction save restores the old certificate.
* Printable A4 sheet (`TrialCertificateSheet.jsx:485`), also inside the Company / Customer reports. Migration 032.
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

---

## 12. Reports (`modules/reports/`)

**Purpose:** History & Reports page, Report Center, and the four printable machine reports.

* **History & Reports** (`HistoryPage`, nav `history`): tabs Activity Log, Purchase History, Machine History, Inventory Movement,
  Current Stock, **Low Stock report**, Vendor History, Pending History, Reports Dashboard with an auto monthly report
  (`HistoryPage.jsx:180-188`, `:920`); filters; CSV / Excel / PDF `:172-174`; Print / Save as PDF `:114`.
* **Report Center** (`ReportCenterPage`): Production, Owner summary, Department-wise, **Where it sticks** (delays, holds, pending),
  Comments and work jobs, Machine journey, Monthly, Customer (`ReportCenterPage.jsx:47-54`); Reset filters `:453`;
  Excel/CSV download `:485`; Save customer PDF `:491`; department scoreboard (`utils/ratingLogic.js:100`, held time via `reportScoreboard`).
  Who sees what (`reportCenterLogic.js`, restored 2026-12-07): every role that can open Reports sees every tab (Machine journey: admins only);
  Report Master does **not** gate tabs, only the PDF buttons. Department logins see only their departments' rows; admins, Production Head
  and users with no department see all rows. "Open pending" = status open in every table; "Accepted late", Held handovers and the
  scoreboard share one clock (`acceptTiming`: working minutes from the release).
* **Machine reports** (`AtoZMachineReport.jsx` company full report BOM → Ready; `MachineReports.jsx` Customer, On hold, Pending jobs): letterhead with
  the real logo, signatures, full trial certificate, critical serials, comments. What each shows and who can open it = **Report Master** (§17).
* Report language strings `i18n.js` (report output only).

---

## 13. Analytics (`modules/analytics/`)

**Purpose:** charts of purchases, stock and spend.

* Cards: Total PO Spend, Avg PO Value, Inventory Value, Active SKUs (`AnalyticsPage`, `AnalyticsPage.jsx:127-130`) and recharts charts
  (only real data; "Inventory Turnover" is shown honestly).
* Header buttons "All time", "Email Report", "Download PDF" had no click action and are now **hidden** (`tests/deadButtons.test.mjs` keeps them out until a handler exists).

---

## 14. AI Assistant (`modules/ai-assistant/`, nav `ai`)

**Purpose:** ask questions about the ERP data in plain words.

* Chat (`AIPage`, `AIPage.jsx`) sends a snapshot of items/POs/vendors/BOMs/machines/pending + the question to the Edge Function
  `supabase/functions/ai-assistant` (Gemini). Opening message lists critical items, warning items and POs awaiting approval `:17-25`.
* Quick prompts `:148` (each sends its question) and Send `:159`. The header "Reset" / "Generate Report" buttons and the Quick Actions card
  ("WA alert to vendors", "Email daily report", "Generate analytics PDF") had no click action and are **hidden** since 2026-12-06
  (`AIPage.jsx:108`, `:186`), like "Auto-create all POs". No placeholder buttons remain on the page.

---

## 15. WhatsApp (`modules/whatsapp/`, OFF in Live)

**Purpose:** a WhatsApp inbox and alerts through Chakra HQ.

* Sections Chats, Templates, AI Training, Settings (`WhatsAppPage`, `WhatsAppPage.jsx:770-774`).
* Chats: conversation list, search, thread, send text/media, 24-hour window note, approved templates outside it `:843`, `:1001`, `:1136`.
* Templates: create/manage message templates `:641`.
* AI Training: interview, test and rules for the **auto-reply agent** (`supabase/functions/whatsapp-agent`) `:1456-1557`; Test (`handleTest` `:236`).
* Settings: connection keys `:1678`, who gets alerts `:1713`, alert switches Machine issue / Transfer complete / Deadline exceeded `:1788-1790`,
  auto-reply `:1808`; Save (`handleSave` `:184`). Sending via `supabase/functions/whatsapp-send`.
* Owner: head alerts on WhatsApp are wanted **later** (max one message per head per day + one daily overview).

---

## 16. Audit Trail (`modules/audit-trail/`, nav `audit`)

**Purpose:** read-only view of the append-only audit log (who did what, when).

* Search, filters by user, module, action type, PO/ref, vendor (`AuditHistoryPage`, `AuditHistoryPage.jsx:274-308`), CSV / Excel export `:257-262`,
  page size and paging `:422-440`. Audit rows are stamped with the user's name by the DB (migration 074).
* **Audit save safety** (2026-12-07, data safety C-4, `auth/auditStore.js`): an audit row the database refuses (or a full device
  that cannot store it) is the red "Not saved" toast ("Audit", via `setAuditFailListener` in `app/App.jsx`), no longer a console line.
  With Supabase the device copy keeps the newest 2,000 rows (the database is the record); a row not yet confirmed by the database
  (`syncPending`) is never dropped. Local mode is not capped.

---

## 17. Settings (`modules/settings/`)

**Purpose:** company, PO, report, workflow, checklist, employee, notification, module and backup settings.

Tabs (`SettingsPage`, `SettingsPage.jsx:173-183`):

* **Data health** row under the header (Super Admin / Admin only, `SettingsPage.jsx:210`): same summary and sheet as the Dashboard card (§1).
* **Company**: several companies + active one, logo (`handleLogoUpload` `:87`), Save (`handleSave` `:99`).
* **Purchase Order**: the PO template panel (§7).
* **Inventory**: currency only (`:395`). Minimum stock is set per item in Item Master.
* **Department Workflow** `:415`: per-department **work-duration limits** `:443`, **acceptance timeout** `:488`, department-wise employees
  `:521` (→ `handleSaveUserDepartments` `handlers.js:124`), **working calendar: weekly off + holidays** `:576` with the **Upcoming off days** list (one "Working day" switch per date → `handleSetWorkingDay`), **password-at-accept** toggle `:629`,
  **department heads** (display names on the Dashboard; `DepartmentHeadsPanel.jsx:83`, `utils/departmentHeads.js`).
* **Department Checklists** `:669` (`ChecklistAdminPanel.jsx`): edit questions, preview, **switch off / restore** (never delete) →
  `handleCreateChecklistTemplate` `handlers.js:86`, `handleUpdateChecklistTemplate` `:99`, `handleDeleteChecklistTemplate` `:119` (switches off).
* **Employees** `:680` (`EmployeeMembersPanel.jsx`): factory worker names per department, Add, Edit, Activate/Deactivate.
* **Report Settings** `:286`: report logo, company line, PDF language; **Report Master** `:381` (`ReportMasterPanel.jsx`): which sections each report
  shows and which roles may open it (Super Admin + Admin; migration 072).
* **Notifications** `:689`: WhatsApp keys, owner/heads numbers, which alerts (issue raised, transfer complete, deadline exceeded, daily summary), email alerts.
* **Data & Backup** `:802`: Export Excel (`handleExportExcel` `SettingsPage.jsx:200`), backup download (`handleBackup` `SettingsPage.jsx:169`), **Google Drive backup**
  (Back up now, Download latest ZIP, Connect Google Drive; `DriveBackupPanel.jsx:123-133`, migration 071, `supabase/functions/drive-backup`, runs 1 PM and 9 PM IST).
* **Modules** (super admin) `:797` → `handleSaveModules` `handlers.js:25`.
* Admin cleanup panel (disabled) → `handleAdminCleanupDone` `handlers.js:58`; signature registration; build badge.
* Permission `machines.configDept` gates workflow and checklist edits.

---

## 18. Users & Roles (`modules/users-roles/`)

**Purpose:** who can log in and what each role may see and do.

* **User Management** (`UserManagementPage`): create user incl. **Department Staff** with departments (`handleSave` `UserManagementPage.jsx:155`),
  Edit, **Reset PW** (`handleResetPassword` `:369`), **Disable/Enable** (`handleToggleStatus` `:327`), Delete
  (`handleDelete` `:282`). Through Edge Functions `admin-create-user`, `admin-reset-password`, `admin-deactivate-user`, `admin-delete-user`.
* **User Management made robust** (2026-12-07, fix/user-management-pro): the form checks the same login rules as the server
  (`src/auth/userRules.js` ↔ `supabase/functions/*/userAdmin.js`: username 2–30 chars `a-z 0-9 . - _`, password 6–72 chars,
  no leading/trailing space, Department Staff = exactly one department); every action has a one-submit lock and re-reads the
  user list; errors show under the right field / inside the popup in plain English (no raw JSON, no false "not deployed");
  admin calls time out after 30 s. Server: create is all-or-nothing (auth user rolled back if the profile fails; a left-over
  sign-in record without a profile is cleaned up), delete refuses a user with machine-handover history (use Disable),
  a disabled login is told "Account disabled" at sign-in.
* **Edit really saves** (2026-12-06): Full Name, Mobile, Role, Departments → `public.users` via `updateUserProfile` (`auth/authStore.js`,
  0 updated rows = failure); Status → `admin-deactivate-user`; New Password (only if filled) → `admin-reset-password`. Success toast only
  after every part succeeds; a failure shows the real error and keeps the old values. Rules in `auth/userEditLogic.js`
  (`planUserEdit`, `passwordError`: min 6 chars + "Confirm password" on create, error under Password).
  DB: RLS `users_update` = `is_super_admin() OR id = auth.uid()`, trigger `users_update_guard` (053).
* **Super Admin only** (Supabase mode): Add User, Edit, Reset PW, Disable/Enable and Delete are hidden for other roles, with the note
  "Only Super Admin can manage logins" (`canManageLogins`); canDo checks stay. Test `tests/userEditSave.test.mjs`.
* **Role Management** (`RoleManagementPage`): Role editor: one grid (pages as rows, Can open + actions, row All/None) `:347`,
  **Copy from role** `:320`, "Sees N of 17 pages" chip, **Preview as this role** `:327`, unsaved bar, search, phone cards;
  logic `utils/roleEditor.js`. Create Role / Save Changes `:404` (`handleSave` `:110`), Delete Role `:456` (`handleDelete` `:131`),
  **Reset to Defaults** `:177` (`handleReset` `:144`).
* Owner rule: never create users or change permissions without the owner's clear yes.

---

## 19. Login

See §0. Accounts are created in User Management (no sign-up form on the login page).

* **Phone session safety** (`auth/sessionDecisions.js`, used by `auth/AuthContext.jsx`; fix/phone-session 2026-12-06):
  a tab refocus that re-fires SIGNED_IN for the user already on screen is ignored (`authEventAction`); a reload that fails,
  times out or returns empty roles keeps the signed-in worker and retries quietly in the background (`decideSessionLoad`,
  `quietRetryDelay`) — only a deleted profile or a disabled account signs out. "Retry" on the error screen follows the same rules.
  Sign out always clears the stored session (`erp_supabase_session`) on the device, even offline. Sign In and its loads time out
  after 15 s with "Network is slow — please try again" and the button comes back. Tests: `tests/phoneSession.test.mjs`.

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
| Quick **Add Stock / Remove Stock** | +/− any qty, logged as Restock / Usage | `inventory.adjust` (Admin, Store Manager) | `InventoryPage.jsx:400`, `ItemDetailModal.jsx:71` |
| **Inward** (manual receipt) | + qty with vendor/invoice note | `inward.submit` | `InwardPage.jsx:49` |
| **Manual Outward** | − qty to a department/machine | `outward.manual` | `OutwardPage.jsx:198` |
| **Reverse Receive** of a PO | takes back the stock the receive added (received − pending filled), gives the filled Pending Stock rows back, PO back to ordered | Super Admin only | `OrderPipelinePage.jsx:922`, `handlers.js:324` |
| **Delete PO record** | removes a test/wrong PO and its inward rows | Super Admin only | `OrderPipelinePage.jsx:883`, `handlers.js:285` |
| **Undo entry** (Inward / Manual Outward) | reverses one wrong manual entry from the last 24 h (IST) with a required reason (inline confirm); the row shows struck-through "Undone by X · reason". Refused if undoing an inward would make stock negative. Skips PO-receive rows (use Reverse Receive) and BOM / machine-linked outward. Stock moves as `manual_adjustment`; marker = audit event `stock_entry_undone` (ref `inward:<id>` / `outward:<id>`), because the log tables have no UPDATE policy | super_admin / Admin with `inventory.adjust` | `shared/components/UndoEntryControl.jsx`, `utils/stockEntryUndo.js`, `inward/handlers.js:102`; test `tests/stockEntryUndo.test.mjs` |
| **Remove from rack** | returns a rack machine's materials to stock | `outward.delete` | `MachinePage.jsx:4974`, `outward/handlers.js:333` |
| Abort machine create | if a BOM issue fails half way, nothing stays issued | automatic | `outward/handlers.js:303` |
| `handleInventoryCorrection` | set stock to an exact number with a reason (`inventory_correction` audit) | Super Admin | `item-master/handlers.js:257` — called by **Correct stock** (`ItemDetailModal.jsx:789`, `handleCorrect` `:81`; shown only to Super Admin with `inventory.adjust`, `App.jsx:1318`). Since 2026-12-07 (data safety C-2) the delta starts from the stock the database holds now (re-read), the screen is reconciled after, already-equal = "nothing was changed" |
| Edit item | **cannot** change stock (metadata only) | — | `stores/itemsStore.js:341` |

Database rules (migration 074): stock changes only through `record_stock_movement` (trigger `items_stock_guard`), and each movement type is
checked against the user's permission (`stock_movement_allowed`). Stock never goes below 0 in the UI.
There is **no physical stock-count (cycle count / rack-wise count) screen** today; counting is done outside and corrected with Add/Remove Stock.

---

## 22. Things that ALREADY EXIST — do not propose as new

1. Low stock / critical stock status per item from stock vs minimum (`shared/format.js:21`).
2. Minimum stock per item (Item Master form).
3. Critical / Low Stock / Safe / Idle stock (no movement 90d+) counters in Item Master.
4. Critical Stock tile and "critical stock needing purchase" list on the Dashboard.
4a. Data health self-check (Dashboard card + Settings row): flags impossible data (negative stock, duplicate codes/serials, PO lines with no qty/rate, stuck machines…), show-only.
5. Low Stock column in Order Pipeline (items below minimum without an active PO).
6. Recommended order quantity on a low-stock item (max(2×min − stock, min)).
7. Rejected PO puts the item back in Low Stock automatically.
8. Vendor PO wizard pre-filled with that vendor's preferred low-stock items.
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

**Placeholders that look like features but do nothing yet** (AI "Auto-create all POs" and Analytics "All time" / "Email Report" / "Download PDF" are now hidden): "WA alert to vendors", "Email daily report",
"Generate analytics PDF", "Reset", "Generate Report".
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
* Store keeper seeing Machine Tracker (the built-in default `Store Manager` role in `auth/authStore.js:41` no longer lists `machines`; roles already saved in the database still decide, so an admin unticks Machine Tracker there if a saved Store Manager role still has it).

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
`imageResize` · `storage` (uploads) · `fetchAll` (paged loads + retry) · `inFlight` · `lazyImport` · `online` · `haptics` · `worldMotion` ·
`parseDate` · `brandLogo`.

**Migrations (`supabase/migrations/`, additive, in number order):** 001-007 schema, master, transactions, audit, helpers, RLS, seed ·
008 history + soft delete · 011-014 stock engine + movements · 015/018-020 PO template, GST, default rate · 016-017 item media ·
021-023 department workflow, checklists, pending jobs · 024 attachments · 025 ratings · 026 critical items · 027/041 durations ·
028 BOM checklists · 029-031 employees, roster, accept team · 032 trial certificate · 033-034/039-040/042-043/052/054/056 pending-job rules ·
035 machine permissions · 036/038 rack release · 037 check points · 044 admin pull-back · 045/047-049 rack slots + guards ·
046 BOM archive · 050 main employee · 051 admin cleanup · 053 go-live security · 055 hold · 057 accept signature · 058 department RLS ·
059 service caller + dept staff · 060 delete machine · 061 BOM photo · 062 indexes · 063 history append · 064/067 realtime ·
068 attachments bucket · 069 RLS speed-up · 070 no hard delete · 071 Drive backup · 072 admin settings save · 073 security ·
074 stock permission check, one-transaction PO receive, DB PO numbers, inward auto-fill RPC, stock guard. (`*_rollback.sql` files are never applied.)

**Edge Functions (`supabase/functions/`):** `admin-create-user`, `admin-deactivate-user`, `admin-delete-user`, `admin-reset-password`,
`ai-assistant`, `drive-backup`, `voice-transcribe`, `whatsapp-agent`, `whatsapp-send`.

---

## 25. Index of every page component and handler

Generated with `node scripts/feature-map-check.mjs --index` (first definition of each name). Several screens use the same local
name (`handleSave`, `handleDelete`, `handleSubmit`…); the sections above say which button each one belongs to.
`computeBOMDeletionInfo`, `raiseNotIssuedJobs`, `acceptHistoryEntry` are not `handle*` names but are listed above too.

| name | defined at |
|---|---|
| `AccessDeniedPage` | `src/shared/components/AccessDeniedPage.jsx:3` |
| `AIPage` | `src/app/lazyPages.js:48` |
| `AnalyticsPage` | `src/app/lazyPages.js:47` |
| `ApprovalsPage` | `src/modules/order-pipeline/ApprovalsPage.jsx:10` |
| `AuditHistoryPage` | `src/app/App.jsx:95` |
| `DashboardPage` | `src/app/lazyPages.js:39` |
| `handleAbortMachineCreate` | `src/modules/outward/handlers.js:310` |
| `handleAcceptHandover` | `src/modules/machine-tracker/handlers.js:765` |
| `handleAddItem` | `src/modules/item-master/InventoryPage.jsx:650` |
| `handleAddOutward` | `src/modules/outward/handlers.js:18` |
| `handleAddVendor` | `src/modules/vendors/handlers.js:12` |
| `handleAdjust` | `src/modules/item-master/ItemDetailModal.jsx:71` |
| `handleAdminCleanupDone` | `src/modules/settings/handlers.js:58` |
| `handleApprove` | `src/modules/order-pipeline/ApprovalsPage.jsx:15` |
| `handleApproveAll` | `src/modules/order-pipeline/ApprovalsPage.jsx:17` |
| `handleAssignRackSlot` | `src/modules/machine-tracker/handlers.js:237` |
| `handleBackup` | `src/modules/settings/SettingsPage.jsx:169` |
| `handleBOMIssue` | `src/modules/outward/OutwardPage.jsx:164` |
| `handleBulkAddItems` | `src/modules/item-master/handlers.js:158` |
| `handleBulkAddVendors` | `src/modules/vendors/handlers.js:64` |
| `handleClearPending` | `src/modules/pending-stock/handlers.js:25` |
| `handleConfirm` | `src/modules/order-pipeline/OrderPipelinePage.jsx:138` |
| `handleConfirmDelete` | `src/modules/item-master/InventoryPage.jsx:682` |
| `handleConfirmOrder` | `src/modules/order-pipeline/handlers.js:439` |
| `handleCreateBOM` | `src/modules/bom/handlers.js:29` |
| `handleCreateChecklistTemplate` | `src/modules/settings/handlers.js:86` |
| `handleCreateItemRow` | `src/modules/item-master/handlers.js:14` |
| `handleCreateMachine` | `src/modules/outward/handlers.js:194` |
| `handleCreateMachineFirst` | `src/modules/outward/OutwardPage.jsx:159` |
| `handleCreatePO` | `src/modules/order-pipeline/handlers.js:28` |
| `handleDelete` | `src/modules/users-roles/RoleManagementPage.jsx:131` |
| `handleDeleteAttachment` | `src/modules/machine-tracker/handlers.js:1347` |
| `handleDeleteBOM` | `src/modules/bom/handlers.js:125` |
| `handleDeleteChecklistTemplate` | `src/modules/settings/handlers.js:119` |
| `handleDeleteItemRow` | `src/modules/item-master/handlers.js:77` |
| `handleDeleteMachine` | `src/modules/machine-tracker/handlers.js:1265` |
| `handleDeletePO` | `src/modules/order-pipeline/handlers.js:307` |
| `handleDeleteRequest` | `src/modules/item-master/InventoryPage.jsx:674` |
| `handleDeleteVendor` | `src/modules/vendors/handlers.js:32` |
| `handleDuplicateBOM` | `src/modules/bom/handlers.js:69` |
| `handleEditVendor` | `src/modules/vendors/handlers.js:20` |
| `handleExportExcel` | `src/modules/settings/SettingsPage.jsx:200` |
| `handleFillRack` | `src/modules/machine-tracker/handlers.js:219` |
| `handleFinishTransfer` | `src/modules/machine-tracker/handlers.js:291` |
| `handleFollowUpDone` | `src/modules/order-pipeline/handlers.js:463` |
| `handleFuDone` | `src/modules/order-pipeline/OrderPipelinePage.jsx:144` |
| `handleFulfillGroup` | `src/modules/pending-stock/handlers.js:146` |
| `handleFulfillPending` | `src/modules/pending-stock/handlers.js:63` |
| `handleImport` | `src/modules/item-master/ItemImportModal.jsx:68` |
| `handleInventoryCorrection` | `src/modules/item-master/handlers.js:257` |
| `handleCorrect` | `src/modules/item-master/ItemDetailModal.jsx:81` (Correct stock → `handleInventoryCorrection`) |
| `handleInwardComplete` | `src/modules/inward/handlers.js:14` |
| `handleUndoStockEntry` | `src/modules/inward/handlers.js:102` |
| `handleIssuePendingPart` | `src/modules/pending-jobs/handlers.js:286` |
| `handleKeyDown` | `src/app/layout/GlobalSearch.jsx:161` |
| `handleLogoUpload` | `src/modules/settings/SettingsPage.jsx:87` |
| `handleManualSubmit` | `src/modules/outward/OutwardPage.jsx:203` |
| `handleOverrideRating` | `src/modules/machine-tracker/handlers.js:1363` |
| `handlePullBackHandover` | `src/modules/machine-tracker/handlers.js:1136` |
| `handleRaisePendingItem` | `src/modules/pending-jobs/handlers.js:24` |
| `handleReceive` | `src/modules/order-pipeline/OrderPipelinePage.jsx:150` |
| `handleReceivePendingItem` | `src/modules/pending-jobs/handlers.js:108` |
| `handleReceivePO` | `src/modules/order-pipeline/handlers.js:116` |
| `handleRegisterSignature` | `src/app/App.jsx:1195` |
| `handleReject` | `src/modules/order-pipeline/ApprovalsPage.jsx:16` |
| `handleReleaseHandover` | `src/modules/machine-tracker/handlers.js:1291` |
| `handleRemoveRackMachine` | `src/modules/bom/handlers.js:16` |
| `handleRenameBOM` | `src/modules/bom/handlers.js:203` |
| `handleReserveRackSlot` | `src/modules/machine-tracker/handlers.js:212` |
| `handleReset` | `src/modules/users-roles/RoleManagementPage.jsx:144` |
| `handleResetPassword` | `src/modules/users-roles/UserManagementPage.jsx:369` |
| `handleResolvePendingItem` | `src/modules/pending-jobs/handlers.js:103` |
| `handleRestoreBOM` | `src/modules/bom/handlers.js:182` |
| `handleRestoreItemRow` | `src/modules/item-master/handlers.js:94` |
| `handleRestoreVendor` | `src/modules/vendors/handlers.js:50` |
| `handleReverseReceive` | `src/modules/order-pipeline/handlers.js:330` |
| `handleSave` | `src/modules/item-master/AddItemModal.jsx:186` |
| `handleSaveBomChecklist` | `src/modules/bom/handlers.js:261` |
| `handleSaveEdit` | `src/modules/item-master/InventoryPage.jsx:702` |
| `handleSaveModules` | `src/modules/settings/handlers.js:25` |
| `handleSaveSettings` | `src/app/App.jsx:394` |
| `handleSaveUserDepartments` | `src/modules/settings/handlers.js:124` |
| `handleSetItemDefaultRate` | `src/modules/item-master/handlers.js:117` |
| `handleSetMachineHold` | `src/modules/machine-tracker/handlers.js:1201` |
| `handleStageUpdate` | `src/modules/machine-tracker/MachinePage.jsx:1668` |
| `handleStartProduction` | `src/modules/machine-tracker/handlers.js:141` |
| `handleSubmit` | `src/app/LoginPage.jsx:134` |
| `handleSubmitDuringWorkChecklist` | `src/modules/machine-tracker/handlers.js:1078` |
| `handleTest` | `src/modules/whatsapp/WhatsAppPage.jsx:236` |
| `handleToggleStatus` | `src/modules/users-roles/UserManagementPage.jsx:327` |
| `handleUpdateBOM` | `src/modules/bom/handlers.js:21` |
| `handleUpdateChecklistTemplate` | `src/modules/settings/handlers.js:99` |
| `handleUpdateItemRow` | `src/modules/item-master/handlers.js:44` |
| `handleUpdateMachineStage` | `src/modules/machine-tracker/handlers.js:38` |
| `handleUpdatePO` | `src/modules/order-pipeline/handlers.js:71` |
| `handleUpdateStock` | `src/app/App.jsx:1023` |
| `handleUpdateTrialCertificate` | `src/modules/trial-certificate/handlers.js:15` |
| `handleUploadAttachment` | `src/modules/machine-tracker/handlers.js:1328` |
| `HistoryPage` | `src/app/lazyPages.js:50` |
| `InventoryPage` | `src/app/lazyPages.js:40` |
| `InwardPage` | `src/app/lazyPages.js:41` |
| `LoginPage` | `src/app/LoginPage.jsx:120` |
| `MachinePage` | `src/app/lazyPages.js:45` |
| `OrderPipelinePage` | `src/app/lazyPages.js:44` |
| `OutwardPage` | `src/app/lazyPages.js:42` |
| `PendingPage` | `src/app/lazyPages.js:43` |
| `PurchasePage` | `src/modules/order-pipeline/PurchasePage.jsx:15` |
| `ReportCenterPage` | `src/app/lazyPages.js:51` |
| `RoleManagementPage` | `src/app/App.jsx:87` |
| `SettingsPage` | `src/app/lazyPages.js:52` |
| `UserManagementPage` | `src/app/App.jsx:85` |
| `VendorsPage` | `src/app/lazyPages.js:46` |
| `WhatsAppPage` | `src/app/lazyPages.js:49` |

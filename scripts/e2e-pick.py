#!/usr/bin/env python3
"""Pick browser suites (tests/e2e/*.mjs).

  e2e-pick.py --shard K N          functional suites for CI shard K of N (CI uses N=FULL_SHARDS=12; longest-first
                                   into the shard that finishes earliest with E2E_PAR (2) suites at a time, by the
                                   CI-measured seconds in tests/e2e/timings.txt). The PERF suites are never in a shard.
  e2e-pick.py --alone [--from "a b c"]  suites that run ALONE (no second browser beside them): SOLO_SECS+ or ALONE;
                                   scripts/e2e-ci.sh runs the ones in its shard first, one at a time
  e2e-pick.py --perf [--from "a b c"]   the frame-time / INP suites (PERF) for the REPORT-ONLY CI job "e2e perf"
  e2e-pick.py --changed <base>     suites related to files changed since <base> (incl. uncommitted);
                                   reasons go to stderr.
  e2e-pick.py --shard K N --from "a b c"   CI shard K of N of just these suites (same balancing)
  e2e-pick.py --plan <base>        CI plan for a feature-branch push (key=value lines for $GITHUB_OUTPUT):
                                   mode=pick|full, suites, count, shards (JSON list), perf (related PERF suites). "full" when the related
                                   suites are most of the suite time anyway. The FULL suite always runs in CI on
                                   main, batch/**, modules/** and ci/** pushes, and on any branch that touches
                                   a RISKY path (MT folders, src/shared, src/app/App.jsx, src/stores,
                                   src/utils/handoverLogic.js, shared CSS) — see "Plan the suites" in ci.yml.

Changed-file -> suite map: a changed suite runs itself; hunks in the screen code (src/app,
src/modules, src/shared — the former src/App.jsx, split 2026-11-04) are mapped by the top-level
component they sit in; other src files by path. Anything unknown -> SMOKE.
"""
import os
import re
import subprocess
import sys

ROOT = os.environ.get("E2E_PICK_ROOT") or os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
E2E = os.path.join(ROOT, "tests", "e2e")
SMOKE = ["go-live-workflows", "mobile-sweep", "overlap-guard", "visible-ui-guard"]   # whole-app walk-through, phone + desktop; no overlaps at 4 widths; everything visible / named / on screen
# Any UI change (screen code, CSS, the HTML shell) also runs the visible-UI guard: glass, premium,
# motion and folder moves have all turned buttons invisible without touching their module (2026-11-27).
UI_FILE = re.compile(r"^(src/.*\.(jsx|css)$|src/shared/|index\.html$|tailwind\.config|postcss\.config)")
UI_GUARD = "visible-ui-guard"
# 2026-12-07 — role visibility snapshot: what each default role can SEE (key buttons, menus, tiles, bell
# alert types, form sections) at 1366 and 390 must not silently disappear. Any UI change, any role /
# permission code and any change to its snapshot (tests/snapshots/role-visibility.json) runs it.
ROLE_GUARD = ["role-visibility"]
# 2026-12-17 (owner 16:40, "ये ऐसी गलती हो ही ना") — a11y floor: every non-Machine-Tracker page, admin / store / staff,
# 390 · 1366 · 1920: no phone control under 44 px, no text under 12 px, toasts in aria-live and above the phone bar,
# sortable headers are keyboard buttons, nav names start with the visible words. Any UI change runs it.
A11Y_GUARD = "a11y-floor"
# Always-run smoke (owner rule 51, 2026-12-14 14:40): any change to code the browser runs picks these.
ALWAYS = ["page-smoke"]
ALWAYS_FILE = re.compile(r"^(src/|index\.html$|vite\.config|package(-lock)?\.json$|public/)")
ROLE_FILE = re.compile(r"^(tests/snapshots/role-visibility\.json$|src/auth/|src/modules/users-roles/|src/app/layout/(notifAccess|navItems|Sidebar))")
# Frame-time / INP budget suites (p95 frame time, max frame, input-to-paint at 4x CPU throttle). On shared
# GitHub runners they are timing-noisy (frame-budget "1280 page Machine Tracker" p95 33 ms vs 25 ms failed 4 of
# the 20 full runs before 2026-12-05, every time on a re-run-and-pass commit), so CI runs them in their own
# REPORT-ONLY job "e2e perf": results + a warning annotation, never a red "e2e" gate. Functional suites stay blocking.
PERF = ["frame-budget", "inp-guard", "dashboard-3d-phone-4x", "page-speed"]
# 2026-12-17 (owner 16:32: "the ERP must never get slower — if a change makes it slow, it must not go to Live"):
# page-speed is the one GATING suite of the perf job (median time to first usable screen vs
# docs/perf/speed-budget.json, with confirmation rounds); the other PERF suites stay report-only
# (GATED in scripts/e2e-ci.sh). It runs on every change to code the browser runs (see ALWAYS below).
SPEED = ["page-speed"]
SPEED_FILE = re.compile(r"^(docs/perf/speed-budget\.json|scripts/lib/speed-budget\.mjs)$")
FULL_SHARDS = 12           # functional shards on a full run (keep in step with e2e-plan "full()" in ci.yml)
# 2026-12-21 (owner 18:41, "10 मिनट में"; protocol 19:00 "10-12 shards"): 7 -> 12 shards (public repo: free runners, ~20 jobs at
# once per account: 12 shards + plan, build, perf, ci, health leave room for an overlapping run). Same suites, same gates.
SOLO_SECS = 300            # a functional suite this long (timings.txt) runs alone, first in its shard (see shard())
# 2027-01-02: suites that must run alone whatever timings.txt says (timings.txt holds their ALONE time, which is lower):
# mt-premium-live took 202-334 s alone, ~338 s median and up to its 420 s limit beside a second browser.
# login-festival compares tap / keystroke input-to-paint WITH the festival against a control WITHOUT it, in the same
# suite; a second browser on the 2-core runner made both readings swing 104-480 ms (control) and 144-672 ms (festival,
# no long task in any failing run), the cause of all 18 of its CI failures in the last ~200 failed runs. Alone, the two
# readings see the same CPU; the limit it asserts is unchanged.
ALONE = ["mt-premium-live", "login-festival"]
# arrival-alert, bom-photo, offline-draft run on the Machine Tracker page too (added 2026-12-06: affected-only
# runs missed regressions in all three that only the full batch run caught). machine-journey-ready (2026-12-07)
# chains Fill Rack → Assemble → Take from Rack → Accept → Finish & Transfer … → Trial Certificate → Ready.
MT = ["mt-ready-login", "mt-tap-restyle", "go-live-workflows", "pending-part-or-comment", "sender-undo", "staff-hold", "mt-polish", "back-closes-popup", "frame-budget",
      "arrival-alert", "bom-photo", "offline-draft", "machine-journey-ready", "pending-blocks-ready", "mt-pending-hold-keyboard", "mt-pending-sheet", "mt-part-from-store",
      "mt-speed-phone-text", "mt-phone-taps-keyboard", "mt-a11y-touch", "mt-compact-header", "mt-card-guards", "mt-card-guards-3", "mt-layout-batch3", "mt-premium-icons-photo", "mt-premium-live", "mt-my-work-today", "mt-my-work-today-2", "mt-finish-photo", "mt-called-in-pending", "mt-reason-chips", "mt-staff-top-actions", "mt-late-parts-checklist", "mt-phone-speed", "mt-journey-pdf", "mt-dispatch", "mt-fast-buttons", "mt-bom-join", "mt-phone-cards", "mt-factory-line", "mt-receiver-owns", "dept-phone", "admin-action-preview", "sonu-rack-direct", "trial-join-card", "mech-take-from-rack", "joined-one-card", "rack-align", "prodhead-desk", "prodhead-authority", "joined-one-card-2", "dept-phone-simple", "prodhead-tidy"]   # mt-bom-join: owner 2026-12-18 19:08 / 12-21 11:38 paired BOMs + join any Active Build; mt-dispatch: owner 2026-12-18 11:18 Dispatch + gate pass; mt-finish-photo: owner 2026-12-18 11:13 item 4 (optional Finish & Transfer photo); mt-my-work-today: owner 2026-12-17 16:34; mt-card-guards: owner 2026-12-17 11:15 never-again card guards; -3: batch 3 (owner 14:04); premium icons + part photos (owner 16:26)
TIMER = ["arrival-alert", "time-ring"]   # timer / elapsed / date-format helpers feed the arrival alert and the time ring

# (regex on the App.jsx component name OR on a file path, suites). First match wins.
COMPONENT_MAP = [
    # 2027-01-02 (owner 2027-01-01 09:59): Combined report for joined machines (button in the MT report viewers)
    (r"^(JoinedReportButton|CombinedMachineReport|ReportDocSheet|MachineReportSheet|buildCombinedReport|joinedReportMembers|canOpenCombinedReport|combinedCertPlan|combinedReportRef)$", ["combined-report", "reports-pdf", "reports-v2", "trial-signature-report"]),
    # 2026-12-31 (owner 10:13, rule 53): the one owner-department rule feeds Machine Tracker, the Dashboard and the Owner Brief
    # 2026-12-31 (owner 11:32): department phone screens — tiles, card state, Remarks / Problems (display only, own chunk)
    # 2026-12-31 (owner 15:08): "What to do now" for Admin / Production Head (display only, own chunk; Ready popup own chunk)
    # 2027-01-01 (owner 18:39, migration 124): Production Head full Machine Tracker authority (roles, scope, start build)
    (r"^(src/auth/authStore|src/utils/handoverLogic|src/modules/users-roles/(jobPresets|UserMgmtParts)|supabase/migrations/124_|tests/e2e/prodhead-authority)", ["prodhead-authority", "prodhead-desk", "admin-action-preview", "go-live-workflows", "mt-my-work-today", "user-create-guided", "page-smoke"]),
    # 2027-01-02 (owner 13:32): dead / silent buttons per role — Fill Rack for heads (App bomSection), empty route steps, view-only Dashboard tiles, vendor archive Esc, ⋮ BOM menu Esc, AI empty Send
    (r"^(src/modules/machine-tracker/stepEmpty|src/modules/dashboard/DashboardPage|src/modules/vendors/VendorsPage|src/modules/ai-assistant/AIPage|src/modules/outward/OutwardPage|src/app/App|tests/e2e/dead-buttons)", ["dead-buttons", "role-visibility", "page-smoke", "prodhead-authority"]),
    # 2027-01-01 (owner 18:37 / 18:39 / 18:41 / 18:54): Production Head desk, who called / completed each job, Dispatched at the top
    (r"^(src/modules/machine-tracker/(prodHeadTidy|readyInfoFacts|ReadyInfoSheet|DispatchControls|DispatchSheet|mwtBuild|myWorkToday)|tests/e2e/prodhead-tidy)", ["prodhead-tidy", "mt-dispatch", "mt-my-work-today", "go-live-workflows", "prodhead-desk"]),   # 2027-01-02 (owner 13:32): PH top tidy + Ready to dispatch sheet
    (r"^(src/modules/machine-tracker/(MtDesk|mtDesk|jobWho|NavDispatched|MtNavSummary|MtRareSheets|MachineJobsSheet|CalledInSheet|DispatchControls|AdminPreview|mtFlowLazy|MachinePage)|src/modules/pending-jobs/index|tests/e2e/prodhead-desk)", ["prodhead-desk", "prodhead-authority", "admin-action-preview", "mt-dispatch", "mt-called-in-pending", "page-smoke"]),
    (r"^(src/modules/machine-tracker/(adminPreview|AdminPreview)|tests/e2e/admin-action-preview)", ["admin-action-preview", "mt-factory-line", "mt-receiver-owns", "role-visibility", "dept-heads", "mt-open-stable", "page-smoke"]),
    (r"^(src/modules/machine-tracker/(SonuStaff|sonuStaff|sonuRackCards|sonuStaffView|JoinedGroupCard|machineJoinView)|src/modules/outward/directIssue|src/utils/directIssue|src/modules/trial-certificate/TcJoinedDetails|tests/e2e/(sonu-rack-direct|trial-join-card|joined-one-card|joined-one-card-2))", ["sonu-rack-direct", "trial-join-card", "joined-one-card", "joined-one-card-2", "go-live-workflows", "take-from-rack", "dept-phone", "role-visibility", "mobile-sweep", "srm-trial-cert", "mt-bom-join"]),   # 2026-12-31 owner 14:16 / 16:53 / 16:56: Sonu rack + direct accept + joined one card
    # 2027-01-01 (owner 16:08): fast buttons — Accept / Finish & Transfer close on Confirm, save in the background
    (r"^(src/modules/machine-tracker/(fastSave|MtSavingPill)|tests/e2e/mt-fast-buttons)", ["mt-fast-buttons", "mech-take-from-rack", "take-from-rack", "sonu-rack-direct", "go-live-workflows", "machine-journey-ready", "sender-undo", "staff-hold", "dept-phone", "role-visibility", "rack-align", "mt-phone-speed", "offline-draft"]),
    # 2027-01-01 (owner 09:43 / 09:51, migration 119): the receiving department takes its machine off the rack (Accept popup, release on confirm)
    (r"^(src/modules/machine-tracker/(deptTake|takeFromRack)|src/utils/rackTake|tests/e2e/(mech-take-from-rack|rack-align))", ["mech-take-from-rack", "rack-align", "take-from-rack", "sonu-rack-direct", "machine-journey-ready", "go-live-workflows", "dept-phone", "mt-receiver-owns", "role-visibility"]),
    (r"^(src/modules/machine-tracker/(deptPhone|DeptPhone)|src/shared/deptJobsNav|src/app/layout/DeptJobsEntry|tests/e2e/dept-phone)", ["dept-phone", "dept-phone-simple", "mt-card-guards-3", "go-live-workflows", "mt-receiver-owns", "mt-card-guards", "mt-factory-line", "role-visibility", "dept-heads", "mt-open-stable", "mobile-sweep"]),
    (r"^(src/utils/ownerDept|tests/e2e/mt-receiver-owns)", MT + ["dashboard-line", "dashboard-v2", "owner-brief", "dept-heads", "role-visibility"]),
    (r"^(InventoryPage|InwardPage|AddItemModal|ItemImportModal|EditItemModal|QuickStock\w*|Item\w*|ClearDemoDataModal)$", ["ui-polish-phone", "store-audit", "perf-budget", "no-delete", "inward-outward-stock", "stress-fixes", "item-media", "keyboard-rows-cards", "im-rows-load", "vendor-preference", "role-visibility", "item-sheet-io"]),
    (r"^(BomPhoto\w*)$", ["bom-photo", "bom-create-dialog", "settings-bom-organised"]),
    (r"^(TimeRing\w*)$", MT + ["time-ring", "mobile-sweep"]),
    (r"^(ReceiveGoods\w*|\w*Receive(PO|Goods)\w*|receivePo\w*)$", ["po-receive-local", "po-full-cycle", "po-reverse-receive", "part-received-completes", "store-audit"]),
    (r"^(OutwardPage|BOM\w*|Bom\w*|RackFill\w*)$", ["bom-serial-sheet", "mt-bom-join", "bom-trial-phone", "bom-paper-format", "bom-create-dialog", "bom-unselected", "fill-rack-pending-item", "fill-rack-shortage", "direct-production-rack-full", "store-audit", "no-delete", "inward-outward-stock", "machine-journey-ready", "stress-fixes", "keyboard-rows-cards"]),
    (r"^(PendingPage|Pending\w*)$", ["bom-unselected", "part-received-completes", "store-audit"]),
    (r"^(HistoryPage|HR\w*|ReportCenterPage|Report\w*|fmtTs|inDateRange)$", ["reports-v2", "reports-pdf", "perf-budget"]),
    (r"^(VendorsPage|Vendor\w*|OrderPipelinePage|POSearchCenter|PurchasePage|PO\w*|ApprovalsPage|AnalyticsPage)$", ["ui-polish-phone", "perf-budget", "store-audit", "no-delete", "po-receive-local", "po-full-cycle", "po-reverse-receive", "stress-fixes", "item-media", "keyboard-rows-cards", "vendor-preference", "po-zero-rate", "low-stock-drafts", "import-fresh-dedupe"]),
    (r"^(DashboardPage|MyDashboard\w*|dashboardCounts|summaryParts|Spark)$", ["dashboard-line", "dashboard-v4-text", "dashboard-v2", "my-dashboard", "go-live-workflows", "owner-brief"]),
    (r"^(OwnerBrief|computeOwnerBrief)$", ["owner-brief"]),
    (r"^(SettingsPage|Settings\w*|Checklist\w*)$", ["settings-bom-organised", "compact-checklist", "dept-staff-create", "settings-clear-after-save"]),
    (r"^(Machine\w*|MT\w*|Mt\w*|Rack\w*|Trial\w*|Srm\w*|Handover\w*|Accept\w*|Finish\w*|Hold\w*|Ready\w*|Delay\w*)$", MT + ["ready-popup", "delay-reasons", "trial-signature-report", "srm-trial-cert", "trial-cert-phone", "fill-rack-shortage", "trial-video", "trial-video-replace", "trial-report-taps"]),
    (r"^(Voice\w*|Mic\w*)$", ["voice-note", "voice-transcribe", "voice-search"]),
    (r"^(GlobalSearch|createSearchVoice|normalizeVoiceQuery)$", ["voice-search", "part-serial-search"]),
    (r"^(LoginPage|Login\w*|readBootShell|adoptBootAnimations|probeHero|heroMode)$", ["login-speed", "login-ease", "festive-layer", "login-festival"]),
    # 2026-12-09 (H2): the App shell reads every cached list (sidebar badges, local-mode state) -> null-rows too
    (r"^App$", SMOKE + ["null-rows"]),
]
PATH_MAP = [
    # 2026-12-25 (owner 16:49) app-like feel: Back between pages / closes sheets, scroll memory, instant press, manifest
    (r"^(src/shared/appFeel/|public/|tests/e2e/app-feel)", ["app-feel", "back-closes-popup", "stress-fixes", "role-visibility", "visible-ui-guard", "overlap-guard", "mobile-sweep", "page-smoke"]),
    (r"^src/shared/festive/", ["festive-layer", "login-festival", "login-ease", "dashboard-line"]),   # festival decorations (Login + Dashboard header)
    # 2026-12-10 part-serial search in the global search (admin only; read-only over reports rptCriticalItems)
    (r"^(src/app/layout/(partSerialIndex|GlobalSearch)|tests/e2e/part-serial-search)", ["part-serial-search", "voice-search", "role-visibility"]),
    # 2026-12-24 (PR #734) the bell panel loads on demand; its stand-in list (App.jsx BellFallback) when it cannot load
    (r"^(src/app/layout/(NotificationPanel|bellReadyDate)|src/app/lazyPages|src/app/App\.jsx|src/shared/components/OfflineRetry|tests/e2e/bell-offline)", ["bell-offline", "bell-machine-waiting"]),
    # 2026-12-17 (owner 16:40) a11y floor: the shared floor stylesheet + the page toast live region
    (r"^(src/shared/ui/(a11y-floor\.css|PageToast\.jsx)|tests/e2e/a11y-floor)", ["a11y-floor", "mobile-sweep", "big-ui", "overlap-guard", "visible-ui-guard", "shell-guards", "role-visibility"]),
    # 2026-12-17 (owner 14:04, MT layout batch 3): the one toast lane (header re-measure, dialogs, arrival banner)
    (r"^(src/shared/ui/(toastLane|AppToaster)|tests/e2e/mt-layout-batch3)", ["mt-tap-restyle", "mt-layout-batch3", "pending-part-or-comment", "arrival-alert", "mobile-sweep", "role-visibility"]),
    # 2026-12-10 big-ui: Btn heights / Saving… Saved ✓ / text floor / phone header wrap (shared primitives + consistency.css)
    (r"^(src/shared/ui/(primitives\.jsx|consistency\.css)|tests/e2e/big-ui)", ["big-ui", "ui-polish-phone", "role-visibility", "store-audit", "stress-fixes", "inward-outward-stock"]),
    # 2026-12-07 one-submit lock, qty rules, phone-Back guard, issue serial re-check, inward draft → stress-fixes
    (r"^(src/shared/(inFlightLock|qtyRules|components/BackGuard|components/VendorSearchSelect)|src/modules/outward/issueGuards|src/modules/inward/inwardDraft|tests/e2e/stress-fixes)", ["stress-fixes", "store-audit"]),
    # motion / CSS / dialog shells → the ERP-wide frame budget (2026-11-05)
    (r"^(src/modules/machine-tracker/([Tt]imeRing)|tests/e2e/time-ring)", MT + ["time-ring", "mobile-sweep"]),
    # 2026-12-26 MT open: no layout jump (CLS < 0.1 at 390, admin / Head / worker) + view remembered in the session
    (r"^(src/utils/mtViewMemory|src/modules/machine-tracker/(MachinePage|PartsBlockingLazy|dispatchLazy|liveChrome|mtMotion|MyWork)|tests/e2e/mt-open-stable)", ["mt-open-stable", "page-speed", "mt-factory-line", "role-visibility"]),
    # draft code (offline draft of the open popup) → offline-draft
    (r"^src/.*[Dd]raft[^/]*$", ["offline-draft", "offline"] + MT),
    # timer / format helpers → arrival-alert (+ the time ring)
    (r"^src/(modules/machine-tracker/mtUx\.js|shared/(format\.js|ui/countFormat)|stores/localDate|utils/(workDays|haptics))", TIMER + ["offline-draft"]),
    # PO receive (local path + receive_po RPC caller) → po-receive-local
    (r"^src/(utils/poReceive|stores/posStore|modules/order-pipeline/(ReceiveGoods|PODetail|handlers))", ["po-receive-local", "po-full-cycle", "po-reverse-receive", "part-received-completes", "store-audit"]),
    (r"^src/modules/machine-tracker/mtMotion", MT + ["ready-popup", "delay-reasons", "compact-checklist", "mobile-sweep"]),
    (r"^src/shared/(theme\.js|theme-inline-dark\.css|ui/ThemeSwitch)", ["inp-guard", "theme-petrol"]),
    (r"^src/(world-ui\.css|index\.css|utils/(worldMotion|scrollReveal)|shared/(ui/Count|motion/))", ["frame-budget", "inp-guard", "scroll-no-blank"] + SMOKE),
    (r"^(src/main\.jsx|src/app/(LoginPage|loginBoot|loadApp)|src/shared/components/(LoginBrand3D|shantazLogo)|src/auth/AuthContext|scripts/vite-login-boot|index\.html|vite\.config)", ["login-speed", "login-ease"] + SMOKE),
    (r"^tests/e2e/lib/", SMOKE),
    (r"^src/realtime/|liveSync", ["live-sync", "hidden-tab-catchup"]),
    # 2026-12-17 (owner 16:45 / 18:22, scale to 200 users) — hidden tab leaves the live channel, rejoins + catches up;
    # big cache writes when idle; settings updated_at short-circuit
    (r"^(src/utils/(idleCache|settingsStamp)|src/stores/settingsStore|tests/e2e/hidden-tab-catchup)", ["hidden-tab-catchup", "live-sync", "offline"]),
    # 2026-12-07 a page opened offline stays in the app (no reload) → offline-page-load
    (r"^(src/utils/lazyImport|src/shared/components/OfflineRetry|src/app/lazyPages|tests/e2e/offline-page-load)", ["offline-page-load", "offline"]),
    (r"online|offline", ["offline", "offline-draft"]),
    # 2026-12-17 self-healing: stale-build reload once + unsaved guard, page boundary retry → self-heal
    (r"^(src/utils/(selfHeal|lazyImport)|src/shared/components/PageErrorBoundary|src/shared/sentry|src/realtime/wakeUp|src/main\.jsx|tests/e2e/self-heal)", ["self-heal", "self-heal-dialog", "offline-page-load", "page-smoke"]),
    (r"voice|GlobalSearch", ["voice-note", "voice-transcribe", "voice-search"]),
    (r"^src/modules/users-roles/|^src/auth/|^src/stores/admin", ["dept-staff-create", "user-lifecycle", "user-create-guided"]),
    # 2027-01-01 (owner 12:15 / 12:18 / 16:30) multi-department worker: Department switch in the left menu
    (r"^(src/app/(workDepartment|App\.jsx|layout/Sidebar)|src/modules/users-roles/|src/auth/userRules|supabase/functions/admin-|tests/e2e/multi-dept-staff)", ["multi-dept-staff", "dept-phone", "dept-phone-simple", "user-create-guided"]),
    (r"^src/modules/audit-trail/|^src/auth/audit", ["perf-budget"]),
    (r"^src/utils/(handover|rackSlots|pendingJobs|workCalendar|checklist|bomCost)", MT + TIMER + ["bom-unselected", "assembly-start-checklist", "fill-rack-shortage"]),
    (r"^src/utils/(poTemplate|gst|parseDate|itemImport|storeQty|store)", ["store-audit", "reports-v2", "inward-outward-stock", "item-media"]),
    (r"^src/(utils/(vendorPreference|preferredVendor)|modules/inward/inwardVendor|modules/item-master/itemVendor)", ["vendor-preference", "inward-outward-stock", "role-visibility"]),
    (r"^src/modules/vendors/(handlers|vendorImport)\.js$", ["import-fresh-dedupe"]),
    # 2026-12-09 (H2) null rows: rows are cleaned where the stores load (fetchAll / safeList)
    (r"^src/utils/(safeList|fetchAll)\.js", ["null-rows", "store-audit", "go-live-workflows", "inward-outward-stock"]),
    (r"^src/stores/", ["store-audit", "go-live-workflows", "po-receive-local", "inward-outward-stock", "po-full-cycle", "null-rows"]),
    # 2026-12-10 critical serials on the rack (read-only view over reports rptCriticalItems)
    (r"^(src/modules/machine-tracker/(rackSerials|RackCriticalSerials)|tests/e2e/rack-critical-serials)", MT + ["rack-critical-serials"]),
    # 2026-12-17 (owner 16:26) MT premium: Live pill + phone pull-to-refresh, "Part has arrived — release hold?"
    (r"^(src/realtime/liveStatus|src/modules/machine-tracker/(LiveStatusPill|PartArrivedHoldLine|holdPartArrived|mtPremiumLive)|tests/e2e/mt-premium-live)", MT + ["mt-premium-live", "part-arrived-rack-red", "part-received-completes", "live-sync", "role-visibility"]),
    # 2026-12-18 (owner 11:04) quick reason chips + mic on Release / late Finish / Work completed / Report Issue
    (r"^(src/modules/machine-tracker/(reasonChips|ReasonChips|RaiseIssueModal)|tests/e2e/mt-reason-chips)", MT + ["staff-hold", "voice-note", "mt-polish", "delay-reasons", "role-visibility"]),
    # 2026-12-14 17:58 (owner): "Part arrived" bell + Fill Rack red after 2 days
    (r"^(src/modules/machine-tracker/(rackEmptyAge|RackEmptyAge)|src/modules/pending-jobs/partArrived|src/modules/machine-tracker/(lateMachines|partsBlocking|PartsBlockingPanel|checklistProgress|CkProgress)|tests/e2e/mt-late-parts-checklist|tests/e2e/part-arrived-rack-red)", MT + ["part-arrived-rack-red", "role-visibility"]),
    # 2026-12-11 idea 6: read-only BOM pick list (button in the BOM drawer)
    (r"^(src/modules/bom/(pickList|BomPickList|bomPickList)|tests/e2e/bom-pick-list)", ["bom-pick-list", "bom-unselected"]),
    # 2026-12-17 (owner 14:04) "Use my saved signature": the shared pad + its per-user storage helper
    # 2026-12-17 (owner 16:26) premium items: department icons, part photos (shared pieces + machineStages)
    (r"^(src/shared/(machineStages\.js|ui/(StageIcon|stageIcon|PartThumb|partThumb|partPhoto))|src/modules/machine-tracker/mtPremium|tests/e2e/mt-premium-icons-photo)", MT + ["role-visibility", "mobile-sweep", "overlap-guard", "visible-ui-guard"]),
    (r"^(src/shared/ui/(SignaturePad\.jsx|inkSmooth\.js)|src/utils/savedSignature\.js|tests/e2e/saved-signature)", ["saved-signature", "signature-touch", "pending-part-or-comment", "trial-signature-report", "srm-trial-cert", "sender-undo", "go-live-workflows"]),
    # module folders (fallback when a changed declaration matches no COMPONENT_MAP rule)
    (r"^(src/modules/machine-tracker/(boardStamp|cardClock|MtCardTick|mtPaint)|tests/e2e/mt-phone-speed)", MT + ["go-live-workflows", "role-visibility", "page-smoke", "page-speed"]),   # 2026-12-18 MT phone speed
    (r"^src/modules/(machine-tracker|trial-certificate|pending-jobs)/", MT + ["ready-popup", "delay-reasons", "trial-signature-report", "srm-trial-cert", "trial-cert-phone", "fill-rack-shortage", "trial-video", "trial-video-replace", "trial-report-taps", "bom-paper-format"]),
    # 2027-01-02 (owner 11:32 / 11:41): BOM paper trial certificate format — model, editor, form, print sheet
    (r"^(src/utils/(trialPaperFormat|trialTemplate)\.js|src/modules/bom/BomPaperFormat|src/modules/trial-certificate/TcPaper|tests/e2e/bom-paper-format)", ["bom-paper-format", "trial-cert-phone", "srm-trial-cert", "trial-join-card", "bom-trial-phone", "reports-pdf", "trial-video", "trial-video-replace"]),
    (r"^src/(utils/bomJoinPair|stores/machineJoinStore)", ["mt-bom-join"]),   # 2026-12-21: paired BOMs + join any Active Build (migration 115)
    (r"^src/modules/bom/", ["mt-bom-join", "bom-unselected", "fill-rack-pending-item", "fill-rack-shortage", "direct-production-rack-full", "bom-photo", "settings-bom-organised", "stress-fixes", "bom-trial-phone", "bom-paper-format"]),
    (r"^src/modules/outward/", ["bom-serial-sheet", "mt-bom-join", "store-audit", "bom-unselected", "perf-budget", "bom-create-dialog", "fill-rack-pending-item", "fill-rack-shortage", "inward-outward-stock", "machine-journey-ready", "stress-fixes"]),
    (r"^src/modules/item-master/", ["store-audit", "perf-budget", "no-delete", "inward-outward-stock", "item-media", "im-rows-load", "item-sheet-io"]),
    (r"^src/modules/inward/", ["store-audit", "part-received-completes", "inward-outward-stock", "stress-fixes"]),
    (r"^src/modules/pending-stock/", ["bom-unselected", "part-received-completes", "store-audit"]),
    # 2027-01-02 (owner 2027-01-01 09:59): Combined report for joined machines (button in the MT report viewers)
    (r"^(src/modules/reports/(combinedReport|combinedReportBuild|CombinedMachineReport|JoinedReportButton|AtoZMachineReport|MachineReports|reportParts|reportFlow)|src/modules/machine-tracker/MtRareSheets|tests/e2e/combined-report)", ["combined-report", "reports-pdf", "reports-v2", "trial-signature-report"]),
    (r"^src/modules/reports/", ["reports-v2", "reports-pdf", "perf-budget"]),
    (r"^src/modules/(order-pipeline|vendors|analytics)/", ["ui-polish-phone", "perf-budget", "store-audit", "po-receive-local", "po-full-cycle", "po-reverse-receive", "stress-fixes", "item-media", "po-zero-rate", "low-stock-drafts"]),
    (r"^src/modules/settings/", ["settings-bom-organised", "compact-checklist", "dept-staff-create", "settings-clear-after-save"]),
    (r"^src/modules/dashboard/", ["dashboard-line", "dashboard-v4-text", "dashboard-v2", "my-dashboard", "go-live-workflows", "owner-brief"]),
    # 2026-12-10 Owner Brief card: its pure maths + the Analytics money rules it reuses
    (r"^src/(utils/(ownerBrief|readyPopup|vendorOnTime)\.js|modules/analytics/poAnalytics\.js)", ["owner-brief"]),
    (r"^src/shared/components/(LazyCharts|useProgressiveCount|MoreRowsNote|DebouncedSearchInput)", ["perf-budget"]),
    # 2026-12-09 motion4: the shared motion layer must never change a Machine Tracker animation
    # 2026-12-11 phone audit 01: phone fit (keyboard scroll-padding, title wrap, header height, 44px targets, badge)
    # 2027-01-01 (owner 19:21 / 19:23): Admin / Super Admin phone — taps ≥ 44, text ≥ 12, no sideways scroll on the admin pages
    (r"^(src/modules/machine-tracker/mtPolish1225\.css|tests/e2e/admin-phone)", ["admin-phone", "mt-card-guards-3", "mobile-sweep", "role-visibility", "overlap-guard"]),
    (r"^(src/shared/ui/phone-fit\.css|tests/e2e/phone-fit)", ["admin-phone", "phone-fit", "mobile-sweep", "big-ui", "ui-polish-phone", "overlap-guard", "visible-ui-guard", "role-visibility"]),
    # 2026-12-31 mobile-friendly operator screens phase 1 (owner 09:46): BOM issue cards + steppers, log rows as cards, spare bottom-bar tabs
    (r"^(src/modules/bom/(BOMDrawer\.jsx|IssueQtyStep\.jsx|issueQtyStep\.js|issueQtyInput\.js)|src/modules/outward/(bomIssuePhone\.css|outwardPhone\.(js|css))|src/modules/pending-stock/pendingPhone\.css|src/modules/(inward|outward|pending-stock|item-master)/|src/app/layout/mobileTabs\.js|src/app/App\.jsx|tests/e2e/mobile-operator)", ["mobile-operator", "role-visibility", "mobile-sweep", "overlap-guard", "visible-ui-guard"]),
    # 2026-12-31 store desk + To give (owner 10:16 + 10:25, rule 44 reworded)
    (r"^(src/modules/machine-tracker/(StoreDeskView\.jsx|MachinePage\.jsx)|src/modules/pending-stock/|tests/e2e/store-desk)", ["store-desk", "role-visibility", "staff-hold", "go-live-workflows"]),
    # 2026-12-31 (owner 17:04 / 17:21 / 17:23): Stores as an assignee, who wrote each job, Work to complete, BOM why-not-issued
    (r"^(src/modules/machine-tracker/(RaiseIssueModal|raiseIssueLazy|StoreDeskView|MachinePage)|src/modules/pending-jobs/|src/modules/pending-stock/|src/modules/bom/(BOMDrawer|BomWhyAsk|bomWhy)|tests/e2e/pending-stores)", ["pending-stores", "bom-unselected", "fill-rack-shortage", "direct-production-rack-full", "admin-action-preview", "store-desk"]),
    # 2027-01-01 (owner 09:54): store desk Work to complete + department dashboard
    (r"^(src/modules/machine-tracker/(StoreDeskMore\.jsx|storeDeskMore\.css|storeDeptBoard\.js|storePartSerials\.js|serialCorrection\.js|storeDeskLazy\.jsx|StoreDeskView\.jsx|RaiseIssueModal\.jsx|MachinePage\.jsx)|tests/e2e/store-desk-depts)", ["store-desk-depts", "store-desk", "pending-stores", "dept-phone", "admin-action-preview", "rack-critical-serials"]),
    # 2026-12-17 shell-guards: one bell on screen, sidebar menu top fade, build tag clear of the panel (owner 11:15)
    (r"^(src/shared/ui/glass\.css|src/app/layout/|src/modules/machine-tracker/MachinePage\.jsx|tests/e2e/shell-guards)", ["shell-guards", "role-visibility"]),
    (r"^src/shared/(ui/motion4\.css|ui/Count\.jsx|motion/)", ["motion4-mt-lock", "motion3-moments", "dashboard-line"]),
    (r"^(src/|index\.html|vite\.config|package(-lock)?\.json|public/)", SMOKE),   # shared shell, styles, deps
]
NO_E2E = re.compile(r"^(docs/|supabase/|scripts/|\.github/|tests/[^e]|tests/e[^2]|.*\.md$|\.gitignore$|\.nvmrc$|src/modules/[^/]+/MODULE\.json$)")


def all_suites():
    return sorted(f[:-4] for f in os.listdir(E2E) if f.endswith(".mjs"))


def timings():
    t = {}
    try:
        for line in open(os.path.join(E2E, "timings.txt")):
            parts = line.split()
            if len(parts) == 2 and not line.startswith("#"):
                t[parts[0]] = float(parts[1])
    except OSError:
        pass
    return t


def functional(suites):
    return [s for s in suites if s not in PERF]


def shard(k, n, only=None):
    """Longest first into the shard that would finish earliest. A shard runs E2E_PAR suites at a time
    (scripts/e2e-ci.sh), so its time is its busiest lane, not its sum: one 215 s suite and ~200 s of
    small ones in the other lane finish together."""
    t = timings()
    par = max(1, int(os.environ.get("E2E_PAR", "2")))
    suites = sorted(functional(only if only is not None else all_suites()), key=lambda s: (-t.get(s, 30.0), s))   # unknown suites count as 30 s
    missing = [s for s in suites if s not in t]
    if missing:   # say so, so timing drift shows in the log instead of hiding behind the 30 s default
        print("::warning title=e2e timings::no CI timing in tests/e2e/timings.txt for: " + " ".join(missing)
              + " (each counted as 30 s; shards may be unbalanced)", file=sys.stderr)
    bins = [[[0.0] * par, []] for _ in range(n)]
    solo = 0   # 2026-12-21: a suite of SOLO_SECS or more (or named in ALONE) never has a second browser beside it on the
    #            2-core runner (mt-premium-live ran up to 421 s of its 420 s limit beside another suite).
    #            2027-01-02 (owner 12:01, "much faster"): it still runs alone, FIRST in its shard (scripts/e2e-ci.sh
    #            runs alone() suites one at a time before the others), and the shard's other lanes then take the
    #            smaller suites after it, instead of standing idle (shard 1 ran one 250 s suite in 4.8 min while the
    #            slowest shard took ~12). At most half the shards start with one. Every suite still runs exactly once.

    def after(b, secs):
        lanes = sorted(b[0])
        lanes[0] += secs
        return (max(lanes), sum(lanes))
    for s in sorted(suites, key=lambda s: not is_alone(s, t)):   # alone suites first, each opens an empty shard
        secs = t.get(s, 30.0)
        if is_alone(s, t) and solo < n // 2:
            b = bins[solo]
            solo += 1
            b[0] = [secs] * par   # every lane waits for it
            b[1].append(s)
            continue
        if is_alone(s, t):   # more alone suites than half the shards: it still runs alone, first, so every lane waits
            b = min(bins, key=lambda x: max(x[0]) + secs)
            b[0] = [x + secs for x in b[0]]
            b[1].append(s)
            continue
        b = min(bins, key=lambda x: after(x, secs))
        i = b[0].index(min(b[0]))
        b[0][i] += secs
        b[1].append(s)
    # alone suites first (e2e-ci.sh runs them before starting the parallel ones), then longest first
    return sorted(bins[k - 1][1], key=lambda s: (not is_alone(s, t), -t.get(s, 30.0), s))


def is_alone(s, t=None):
    t = timings() if t is None else t
    return s in ALONE or t.get(s, 30.0) >= SOLO_SECS


def alone(only=None):
    t = timings()
    return [s for s in functional(only if only is not None else all_suites()) if is_alone(s, t)]


def perf(only=None):
    return [s for s in PERF if (only is None or s in only) and os.path.exists(os.path.join(E2E, s + ".mjs"))]


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, capture_output=True, text=True).stdout


SCREEN = re.compile(r"^src/(App\.jsx$|(app|modules|shared)/.*\.jsx?$)")


def app_components(base, path="src/App.jsx"):
    """Top-level declarations of a screen-code file whose lines changed (in the new file)."""
    full = os.path.join(ROOT, path)
    if not os.path.exists(full):
        return {"(deleted file)"}
    if path in git("ls-files", "-o", "--exclude-standard").split():   # new, untracked: every line
        lines = list(range(1, open(full, encoding="utf-8").read().count("\n") + 2))
    else:
        diff = git("diff", "-U0", base, "--", path)
        lines = []
        for m in re.finditer(r"^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@", diff, re.M):
            start, count = int(m.group(1)), int(m.group(2) or 1)
            lines += list(range(start, start + max(count, 1)))
    if not lines:
        return set()
    src = open(full, encoding="utf-8").read().split("\n")
    decl = re.compile(r"^(?:export\s+(?:default\s+)?)?(?:async\s+)?(?:function\s+(\w+)|const\s+(\w+)\s*=)")
    owner, names, cur = {}, set(), "(top)"
    want = set(lines)
    for i, line in enumerate(src, 1):
        m = decl.match(line)
        if m:
            cur = m.group(1) or m.group(2)
        if i in want:
            # build-tag lines are bumped on every PR: they test nothing
            if re.match(r"^const APP_BUILD = ", line):
                continue
            names.add(cur)
    return names


def changed(base):
    files = set(git("diff", "--name-only", base).split()) | set(git("ls-files", "-o", "--exclude-standard").split())
    picked, why = [], []

    def add(suites, reason):
        new = [s for s in suites if s not in picked and os.path.exists(os.path.join(E2E, s + ".mjs"))]
        picked.extend(new)
        why.append(f"{reason} -> {', '.join(suites) or 'nothing'}")

    for f in sorted(files):
        m = re.match(r"^tests/e2e/([^/]+)\.mjs$", f)
        if m:
            add([m.group(1)], f)
            continue
        if ROLE_FILE.match(f):
            add(ROLE_GUARD, f)
            if not f.startswith("src/"):
                continue
        if SPEED_FILE.match(f):   # docs/ and scripts/ are NO_E2E, but these files ARE the page-speed gate
            add(SPEED, f)
            continue
        if f == "tests/e2e/timings.txt" or NO_E2E.match(f):
            why.append(f"{f} -> no browser suite (unit tests / CI cover it)")
            continue
        if SCREEN.match(f):
            for name in sorted(app_components(base, f)):
                for rx, suites in COMPONENT_MAP:
                    if re.match(rx, name):
                        add(suites, f"{f}:{name}")
                        break
                else:
                    # no component rule: fall back to the module folder, then to the smoke walk-through
                    for rx, suites in PATH_MAP:
                        if re.search(rx, f) and suites is not SMOKE:
                            add(suites, f"{f}:{name}")
                            break
                    else:
                        add(SMOKE, f"{f}:{name} (no specific suite)")
            continue
        if f == "src/main.jsx" and set(re.findall(r"^[+-](?![+-]).*$", git("diff", "-U0", base, "--", f), re.M)) <= {
            l for l in re.findall(r"^[+-](?![+-]).*$", git("diff", "-U0", base, "--", f), re.M) if "APP_BUILD_TAG" in l}:
            why.append(f"{f} -> build tag only, no suite")
            continue
        for rx, suites in PATH_MAP:
            if re.search(rx, f):
                add(suites, f)
                break
        else:
            add(SMOKE, f"{f} (no specific suite)")
    ui = sorted(f for f in files if UI_FILE.match(f))
    if ui and UI_GUARD not in picked:
        add([UI_GUARD], f"UI change ({ui[0]}{' …' if len(ui) > 1 else ''})")
    if ui and A11Y_GUARD not in picked:
        add([A11Y_GUARD], f"UI change ({ui[0]}{' …' if len(ui) > 1 else ''}): a11y floor")
    if ui and ROLE_GUARD[0] not in picked:
        add(ROLE_GUARD, f"UI change ({ui[0]}{' …' if len(ui) > 1 else ''}): role visibility")
    # 2026-12-14 owner rule 51 ("No mistake may reach Live"): ANY change to code the browser runs also runs
    # the page smoke — every main page for each role + every Machine Tracker card list (Active Builds …),
    # no error boundary, no browser error. Incident: PR #617, "TrialGroupControls is not defined".
    app = sorted(f for f in files if ALWAYS_FILE.match(f))
    if app and any(s not in picked for s in ALWAYS):
        add(ALWAYS, f"app code change ({app[0]}{' …' if len(app) > 1 else ''}): page smoke always runs")
    if app and any(s not in picked for s in SPEED):
        add(SPEED, f"app code change ({app[0]}{' …' if len(app) > 1 else ''}): the page-speed gate always runs")
    return picked, why


PLAN_SHARD_SECS = 300      # suite-seconds per CI shard (a full run is ~9000 s over 12 shards, 2 suites at a time)
PLAN_FULL_SHARE = 0.6      # related suites >= 60% of all suite time -> just run everything


def plan(base):
    picked, why = changed(base)
    for w in why:
        print("  " + w, file=sys.stderr)
    t = timings()
    fun = functional(picked)
    secs = sum(t.get(s, 30.0) for s in fun)
    total = sum(t.get(s, 30.0) for s in functional(all_suites())) or 1.0
    if secs >= PLAN_FULL_SHARE * total:
        return {"mode": "full", "suites": "", "count": str(len(all_suites())),
                "shards": "[" + ",".join(str(i) for i in range(1, FULL_SHARDS + 1)) + "]", "perf": " ".join(perf())}
    n = max(1, min(FULL_SHARDS, len(fun), -(-int(secs) // PLAN_SHARD_SECS))) if fun else 0   # never an empty shard
    return {"mode": "pick", "suites": " ".join(fun), "count": str(len(fun)),
            "shards": "[" + ",".join(str(i) for i in range(1, n + 1)) + "]", "perf": " ".join(perf(picked))}


if __name__ == "__main__":
    if len(sys.argv) in (4, 6) and sys.argv[1] == "--shard":
        if not 1 <= int(sys.argv[2]) <= int(sys.argv[3]):
            sys.exit(f"shard {sys.argv[2]} is outside 1..{sys.argv[3]}")
        only = None
        if len(sys.argv) == 6:
            if sys.argv[4] != "--from":
                sys.exit("usage: --shard K N --from \"suite suite ...\"")
            only = sys.argv[5].split()
            missing = [s for s in only if not os.path.exists(os.path.join(E2E, s + ".mjs"))]
            if missing:
                sys.exit(f"unknown suite(s): {' '.join(missing)}")
        print("\n".join(shard(int(sys.argv[2]), int(sys.argv[3]), only)))
    elif len(sys.argv) in (2, 4) and sys.argv[1] == "--alone":
        print("\n".join(alone(sys.argv[3].split() if len(sys.argv) == 4 else None)))
    elif len(sys.argv) in (2, 4) and sys.argv[1] == "--perf":
        only = None
        if len(sys.argv) == 4:
            if sys.argv[2] != "--from":
                sys.exit('usage: --perf [--from "suite suite ..."]')
            only = sys.argv[3].split()
        print("\n".join(perf(only)))
    elif len(sys.argv) == 3 and sys.argv[1] == "--plan":
        for k, v in plan(sys.argv[2]).items():
            print(f"{k}={v}")
    elif len(sys.argv) == 3 and sys.argv[1] == "--changed":
        picked, why = changed(sys.argv[2])
        for w in why:
            print("  " + w, file=sys.stderr)
        print("\n".join(picked))
    else:
        print(__doc__, file=sys.stderr)
        sys.exit(2)

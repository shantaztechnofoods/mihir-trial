// src/app/App.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
// Navigation icons. Named imports so the bundler keeps only these sixteen.
import { LayoutDashboard, ArrowUpFromLine, RefreshCw, Wrench, Menu, MessageCircle } from "lucide-react";
import { withSpareTabs } from "./layout/mobileTabs.js";   // 2026-12-31 (owner 09:46): phone bottom bar fills spare places with Items / Inward / Pending
import { useAuth } from "../auth/AuthContext.jsx";
// Migration 029 — list employees + save their department assignments.
// Migration 030 — fetchDeptRoster reads a minimal view that bypasses the
// restrictive public.users RLS, so non-super-admin operators actually see
// the dept roster in the Finish & Transfer worker picker.
import { fetchDeptRoster } from "../auth/authStore.js";
import LoginPage from "./LoginPage.jsx";
import AccessDeniedPage from "../shared/components/AccessDeniedPage.jsx";
import PageErrorBoundary from "../shared/components/PageErrorBoundary.jsx";
import SafeBoundary from "../shared/components/SafeBoundary.jsx";
import { makeInFlight, makeLatest } from "../utils/inFlight.js";
import { settle } from "../utils/settle.js";
import { readLocalJson, isStaleList } from "../utils/fetchAll.js";
import { isPermissionDenied, PERMISSION_DENIED_SAVE_MSG } from "../utils/failMessage.js";
import { MobileNavContext } from "../shared/components/PageHeader.jsx";
import { appendAuditWithUser, getAuditLog, subscribeAudit, fetchRecentAuditByType, setAuditFailListener } from "../auth/auditStore.js";
import { undoneMapFromAudit, isAdminUser, UNDO_AUDIT_TYPE } from "../utils/stockEntryUndo.js";
import { isSupabaseEnabled, ALLOW_DEMO, ENABLED_MODULES_ENV, ERP_INSTANCE } from "../config/env.js";
import { effectiveEnabledModules, isModuleOn } from "../utils/modules.js";
import { loadSettings, saveSettings, saveSettingsKeys, loadSettingsIfChanged } from "../stores/settingsStore.js";
import { adminSettingsPatch, settingsSaveRefusal } from "../utils/adminSettingsKeys.js";
import { rollbackSettings } from "../utils/settingsRollback.js";
import { canEditWorkDays, workDayReminders, reminderText, reminderId, activityDates, setWorkingDay, readWorkDayDismissed, writeWorkDayDismissed, dayLabel, withLiveWorkCalendar } from "../utils/workDays.js";
import { listVendors } from "../stores/vendorsStore.js";
import { fetchItems, fetchArchivedItems, updateStockAndHistory, fetchItemStock } from "../stores/itemsStore.js";
import { needsLiveCheck, planAfterLiveRead } from "../utils/stockClampGuard.js";
import { fetchBOMs } from "../stores/bomsStore.js";
import { fetchPOs } from "../stores/posStore.js";
import { fetchInward } from "../stores/inwardStore.js";
import { fetchOutward } from "../stores/outwardStore.js";
import { fetchPending } from "../stores/pendingStore.js";
import { fetchFollowUps } from "../stores/followupsStore.js";
import { fetchMachines, fetchMachineLockState, appendMachineHistory as machineAppendHistory } from "../stores/machinesStore.js";
import { fetchHandovers, fetchHandoverById } from "../stores/handoverStore.js";
import { saveMySignature } from "../stores/signaturesStore.js";
import { readDeptWorkflowSettings, setWorkCalendar, isHoldOverdue, isAcceptOverdue, handoverClockStart, canAcceptHandover, findStuckAccepts, shouldAutoRepairStuckAccept } from "../utils/handoverLogic.js";
// Phase B
import { fetchTemplates, fetchResponses } from "../stores/checklistsStore.js";
import { fetchPendingItems } from "../stores/pendingItemsStore.js";
import { fetchAllAttachments, uploadAttachment, deleteAttachment } from "../stores/attachmentsStore.js";
import { fetchRatings } from "../stores/ratingsStore.js";
import { useRealtimeTables } from "../realtime/useRealtimeTables.js";
import { makeHiddenTabPauser, hiddenUnsubscribeMs, reportRealtimeSim } from "../realtime/scale.js";
import { mergeRemoteSettings, parseLocalSync } from "../realtime/liveRecord.js";
import { registerRefresher } from "../realtime/liveStatus.js";   // 2026-12-17 (owner 16:26): Machine Tracker pull-to-refresh, local build
// perf/smooth-ops (2026-12-14): a realtime refetch that changed nothing keeps the same list (no re-render).
import { adoptShared } from "../realtime/shareStructure.js";
import { isoToDisplayDate } from "../utils/parseDate.js";
import { isReadyPopupRole, newReadySince, readyAtOf, trialSignedBy, readLastSeenReady } from "../utils/readyPopup.js";
import { isReadyNow } from "../utils/readyRule.js";   // 2026-12-23 (owner 18:22, MT audit fix 6 / 2): one Ready rule, one Ready date
import { isReadyCardClaimed } from "../shared/readyCardClaim.js";   // 2026-12-16 (owner): one Machine Ready card, not two toasts
import { runHealthChecks } from "../utils/dataHealth.js";
import { backupAlert } from "../utils/backupHealth.js";
import { fetchBackupHealth } from "../stores/backupHealthStore.js";
import { firstFreeSlot, rackViewLog, freeSlotsFor } from "../utils/rackSlots.js";
// 2026-11-04 (fix/perf-1) — recharts loads on demand (Analytics / History & Reports only).
import { loadCharts } from "../shared/components/LazyCharts.jsx";
import { importWithReload } from "../utils/lazyImport.js";
import { lazyWithOfflineRetry } from "../shared/components/OfflineRetry.jsx";
import { bomDefinitions, buildInitialHistory, initialFollowUps, initialPOs, inventoryData, vendors } from "./demoData.js";
import { navItems } from "./layout/navItems.js";
import { initialOpenPage, readOpenPage, rememberedFor, rememberedForOtherUser, writeOpenPage } from "./openPageMemory.js";   // 2026-12-31 (bug hunt F)
// perf/login-fast-0102 (owner 2027-01-01 19:35, slow login): table reads start with the JWT, first page code warms on Sign In.
// Early-read cache + landing-page guess: their own tiny chunk (App chunk size budget). Chunk failed → null → as before.
// (A failed chunk load stays failed for this page load: everything then works exactly as before, only without the warm-up.)
// (loginWarm: the import is at the very end of this file, see there.)
import { workDeptView, workDeptMemory } from "./workDepartment.js";   // 2027-01-01 (owner 12:15): multi-department worker
import { sameId as sameWorkUser } from "../utils/sameId.js";   // review-council #769: compare user ids safely
import { visibleNotifications, activeNotifications, loadDismissed, saveDismissed, stockAlertId, pendingAlertId, followUpAlertId } from "./layout/notifAccess.js";
const WorkDaySheet = React.lazy(() => import("./layout/WorkDaySheet.jsx").then((m) => ({ default: m.WorkDaySheet })));   // 2027-01-01: rare admin sheet in its own chunk (App chunk size budget)
import { Sidebar } from "./layout/Sidebar.jsx";
// perf/lazy-pages (2026-11-27) — every page screen is its own on-demand chunk (src/app/lazyPages.js).
import { GlobalSearch, AIPage, AnalyticsPage, DashboardPage, InventoryPage, InwardPage, OutwardPage, PendingPage, MachinePage, OrderPipelinePage, VendorsPage, HistoryPage, ReportCenterPage, SettingsPage, WhatsAppPage, ReadyMachinesPopup, NotificationPanel, prefetchPage, prefetchPagesWhenIdle, saveDataConnection } from "./lazyPages.js";   // NotificationPanel: lazy since 2026-12-24 (leftover C)
import { waDispatch, waReadSeen, waUnreadCount } from "../modules/whatsapp/index.js";
import { createSettingsHandlers } from "../modules/settings/handlers.js";
import { createOrderPipelineHandlers } from "../modules/order-pipeline/handlers.js";
import { createVendorsHandlers } from "../modules/vendors/handlers.js";
import { createOutwardHandlers } from "../modules/outward/handlers.js";
import { createPendingStockHandlers } from "../modules/pending-stock/handlers.js";
import { createInwardHandlers } from "../modules/inward/handlers.js";
import { createItemMasterHandlers } from "../modules/item-master/handlers.js";
import { createBomHandlers } from "../modules/bom/handlers.js";
import { createBomTrialTemplateHandlers } from "../modules/bom/index.js";   // 2026-12-14 (owner 14:07): BOM trial report template + linked BOMs (migration 105)
import { createPendingJobsHandlers } from "../modules/pending-jobs/handlers.js";
import { calledBellNotifications } from "../modules/pending-jobs/index.js";   // 2026-12-14 (owner 11:57): "Department called" bell
import { partArrivedBellNotifications } from "../modules/pending-jobs/index.js";   // 2026-12-14 17:58 (owner): "Part arrived — collect from Store" bell
import { partsArrivedIssueBell } from "../modules/pending-stock/index.js";   // 2026-12-16: "Parts arrived for machines — Issue now" bell (issuers only)
import { createTrialCertificateHandlers } from "../modules/trial-certificate/handlers.js";
import { createDispatchHandlers } from "../modules/machine-tracker/handlers.js";   // 2026-12-18 (owner 11:18 IST, item 11): Dispatch + gate pass (migration 114)
import { createTrialGroupHandlers } from "../modules/machine-tracker/handlers.js";   // 2026-12-14 (owner 13:54 / 13:57): join Trial machines (migration 104)
import { createMachineJoinHandlers, PairedAutoJoin } from "../modules/machine-tracker/handlers.js";   // 2026-12-21 (owner 12-18 19:08 / 12-21 11:38): paired BOMs auto-join + join any Active Build (migration 115)
import { createBomJoinPairHandlers } from "../modules/bom/index.js";   // 2026-12-21: BOM "Always joins with BOM" (migration 115)
import { createMachineTrackerHandlers } from "../modules/machine-tracker/handlers.js";
import { findStuckCancelled } from "../modules/machine-tracker/handlers.js";   // 2026-12-07 guard (finding 3)
import { useMachineTrackerHooks } from "../modules/machine-tracker/hooks.js";
import { createSerialCorrectionHandler } from "../modules/machine-tracker/handlers.js";   // 2026-12-10 (owner 14:35 IST): Super Admin corrects a critical serial
import { makeShellCall } from "./shellCall.js";
import { APP_BUILD } from "../shared/buildInfo.js";
import { fmtDate, recomputeStatus, roundQty } from "../shared/format.js";
import { SETTINGS_DEFAULTS } from "../shared/settingsDefaults.js";
import { SkeletonLoader, PageSkeleton } from "../shared/ui/primitives.jsx";
import { Topbar } from "../shared/ui/Topbar.jsx";
import { LazyAppToaster } from "../shared/ui/lazyUi.js";
import { setSentryPage } from "../shared/sentry.js";
import { onSignerChange, setSavedSignatureAuditor } from "../utils/savedSignature.js";
import { keepMtFilterRequest } from "../utils/mtFilterRequest.js";   // 2026-12-24 (owner 15:40, MT bugs B fix 2)
// One flat copy of the items map per items object (the bell list); WeakMap so an old map is freed.
const bellFlatCache = new WeakMap();
function flatItemsForBell(safeItems) {
  let flat = bellFlatCache.get(safeItems);
  if (!flat) {
    flat = Object.entries(safeItems).flatMap(([cat, list]) =>
      Array.isArray(list) ? list.map((i) => ({ ...(i || {}), category: cat })) : []
    );
    bellFlatCache.set(safeItems, flat);
  }
  return flat;
}

// 2026-11-04 (fix/perf-1) — admin-only pages load on first open (smaller first bundle).
// 2026-12-10 — User and Role Management share one loader (one chunk): once one has
// loaded, the other opens at once, also offline (utils/lazyImport.js loadedLoaders).
const loadUsersRolesModule = () => import("../modules/users-roles/index.js");
export const UserManagementPage = lazyWithOfflineRetry(() => importWithReload(loadUsersRolesModule).then((m) => m.UserManagementPage));

export const RoleManagementPage = lazyWithOfflineRetry(() => importWithReload(loadUsersRolesModule).then((m) => m.RoleManagementPage));

// WhatsApp unread badge poll (2026-12-11, owner 11:47 item 11): every 5 minutes, not every minute.
export const WA_UNREAD_POLL_MS = 5 * 60 * 1000;

// 2026-11-04 (fix/harden-2) — sentinels: "no usable local cache" for the
// local-mode useState initialisers below (corrupt JSON / wrong shape).
export const NO_LOCAL_LIST = Object.freeze([]);

export const NO_LOCAL_MAP = Object.freeze({});

export const AuditHistoryPage = lazyWithOfflineRetry(() => importWithReload(() => import("../modules/audit-trail/index.js")).then((m) => m.AuditHistoryPage));

// A save that did not reach the server: log it AND tell the user in plain words.
export const saveFailed = (where, err) => {
  console.warn(`[App] ${where} failed`, err);
  try { window.dispatchEvent(new CustomEvent("erp-save-failed", { detail: { where } })); } catch { /* ignore */ }
};

// ─── ROOT APP ─────────────────────────────────────────────────────────────────

// 2026-12-24 (watcher, PR #734): the alerts as plain text — the bell panel's stand-in while its chunk loads or offline.
function BellFallback({ notifications, dismissed, onClose }) {
  const list = (notifications || []).filter((n) => !dismissed.has(n.id));
  return (
    <div className="fixed inset-0 z-[90]" onClick={onClose}>
      <div role="dialog" aria-label="Notifications" data-bell-fallback onClick={(e) => e.stopPropagation()}
           className="absolute right-4 top-16 w-[360px] max-w-[calc(100vw-2rem)] max-h-[70vh] overflow-auto p-3"
           style={{ background: "#fff", border: "1px solid rgba(17,24,39,0.10)", borderRadius: 14, boxShadow: "0 24px 64px rgba(17,24,39,0.18)" }}>
        <div className="flex items-center justify-between">
          <b className="text-[15px]" style={{ color: "#111827" }}>Notifications ({list.length})</b>
          <button type="button" onClick={onClose} className="px-3 text-[13px] font-bold" style={{ minHeight: 44 }}>Close</button>
        </div>
        {list.map((n) => (
          <div key={n.id} data-bell-fallback-row className="py-2" style={{ borderTop: "1px solid rgba(17,24,39,0.08)" }}>
            <div className="text-[13px] font-semibold" style={{ color: "#111827" }}>{n.title}</div>
            {n.desc && <div className="text-[12px] text-slate-600">{n.desc}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

const NAV_PAGE_IDS = navItems.map((n) => n.id);   // 2026-12-31 (bug hunt F): the pages openPageMemory may reopen

// perf/login-fast-0102 — the 16 tables every page needs, in ONE parallel read (the same list and order the
// hydration effect below always used). Started as soon as AuthContext has a JWT (sessionTokenReady), i.e. beside
// the profile + roles check instead of after it (one Sydney round-trip less on Sign In and on app reopen).
// The result is used only for the user AuthContext accepts (takeEarlyHydration(currentUser.id)).
const hydrateAllTables = () => Promise.all([
  loadSettings(), listVendors(), fetchItems(), fetchBOMs(),
  fetchPOs(), fetchInward(), fetchOutward(),
  fetchPending(), fetchFollowUps(), fetchMachines(),
  fetchHandovers(),
  // Phase B — each tolerates a missing migration (store returns [])
  fetchTemplates(), fetchResponses(), fetchPendingItems(),
  fetchAllAttachments(), fetchRatings(),
]);
export default function App() {
  const { currentUser: authUser, canDo: authCanDo, canView, isLoading: authLoading, authLoadError, retryAuthLoad, recheckAccount, supabaseMode, sessionReconnecting } = useAuth();
  // Owner 2027-01-01 12:15 / 12:18 (multi-department worker): a Department worker with 2+ departments picks ONE in
  // the left menu and every page sees him as a worker of that department only (never a merged screen). View only:
  // the database still scopes him by all his departments. Anyone else: currentUser === authUser (untouched).
  const [workDeptPick, setWorkDeptPick] = useState(null);   // { uid, dept } — the pick made in this tab; keyed by user so it never leaks to the next login
  // review-council #769: read the remembered department once the user is KNOWN (in Supabase mode authUser is null on the first render)
  const workDeptWanted = workDeptPick && sameWorkUser(workDeptPick.uid, authUser?.id) ? workDeptPick.dept : (authUser?.id ? workDeptMemory(authUser.id) : null);
  const [currentUser, workDepts] = useMemo(() => workDeptView(authUser, workDeptWanted), [authUser, workDeptWanted]);
  const workDept = workDepts.length ? currentUser.departments[0] : null;

  // Boot mode. In Supabase mode the DB is the single source of truth — state starts EMPTY
  // and is filled by the on-mount hydration, so no demo/stale data is ever shown.
  // Demo seed data loads ONLY when explicitly allowed (VITE_ALLOW_DEMO=true) and Supabase is off.
  const SUPA      = isSupabaseEnabled();
  const SEED_DEMO = ALLOW_DEMO && !SUPA;

  const [activePage,    setActivePage]    = useState(() => initialOpenPage(NAV_PAGE_IDS));   // 2026-12-31 (bug hunt F): the open page survives a refresh (this tab, this user)
  useEffect(() => { setSentryPage(activePage); }, [activePage]);   // Sentry tag only (src/shared/sentry.js)
  // Everyone landed on "dashboard" after signing in, including the department
  // logins that have no permission to open it. On a laptop that was a stumble —
  // you saw Access Denied and clicked Machine Tracker in the sidebar. On a
  // phone it was a dead end: AccessDeniedPage is the one page that renders no
  // Topbar, so there was no hamburger, so there was no sidebar to reach, and
  // its only button ("Go to Dashboard") sent you straight back to the page that
  // had just refused you. An Electrical login on a phone could not get into the
  // ERP at all.
  //
  // So: once auth has settled, if the page we are on is one this user cannot
  // open, move to the first one they can. Runs on sign-in and after any
  // permission change, and also quietly rescues the "Go to Dashboard" button.
  // A user with no viewable page at all stays put and still sees the refusal,
  // which is correct — there is nothing to send them to.
  // (The redirect effect itself lives just below the `settings` state: it
  // also honours the module on/off switch, which is read from settings.)
  const [collapsed,     setCollapsed]     = useState(false);
  // Below the md breakpoint the sidebar stops being a column and becomes a
  // drawer. On a phone a 240px rail eats most of the screen, and the ERP has to
  // work on a phone: department heads get a link rather than a tablet.
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const openMobileNav = useCallback(() => setMobileNavOpen(true), []);
  const [showSearch,    setShowSearch]    = useState(false);
  // 2026-12-10 (owner 17:46 IST) — a global-search "Part serial" result opens that
  // machine's report in the Report Center. { id, at }; cleared when Reports is left.
  const [reportFocus,   setReportFocus]   = useState(null);
  useEffect(() => { if (activePage !== "reports") setReportFocus(null); }, [activePage]);
  const [showNotifs,    setShowNotifs]    = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [dismissedIds,  setDismissedIds]  = useState(() => new Set());
  // 2026-12-06 (bell audit) — per-user session state: on sign-in / user switch
  // load that user's dismissed bell ids; on logout or a different user, drop the
  // previous user's in-memory state (page, open overlays, dismissed ids).
  const bellPrevUser = useRef(undefined);
  useEffect(() => {
    const uid = currentUser?.id || null;
    const prev = bellPrevUser.current;
    bellPrevUser.current = uid;
    if (prev !== undefined && prev !== uid) {
      // 2026-12-31 (bug hunt F): signing in (from no user) reopens the page this user had open in this tab
      // (openPageMemory.js); a different user, or signing out, starts on the Dashboard as before.
      const back = prev == null && uid != null ? readOpenPage(NAV_PAGE_IDS) : null;
      setActivePage(back && rememberedFor(uid, back.page, NAV_PAGE_IDS) ? back.page : "dashboard"); setShowSearch(false); setShowNotifs(false);
    } else if (prev === undefined && uid != null && rememberedForOtherUser(uid, NAV_PAGE_IDS)) {
      setActivePage("dashboard");
    }
    setDismissedIds(loadDismissed(uid));
  }, [currentUser?.id]);
  useEffect(() => { if (currentUser?.id != null) writeOpenPage(currentUser.id, activePage); }, [activePage, currentUser?.id]);   // 2026-12-31 (bug hunt F)
  // 2026-12-17 (owner 14:04) — "Use my saved signature": the signature pad offers
  // only the signed-in user's own saved signature; signing out (or switching user)
  // clears the previous user's one from this device.
  const savedSigPrevUser = useRef(null);
  useEffect(() => {
    const uid = currentUser?.id || null;
    onSignerChange(savedSigPrevUser.current, uid);
    savedSigPrevUser.current = uid;
  }, [currentUser?.id]);
  // Saved signature events (the pad lives in src/shared, so it reports through this hook).
  // Registered without deps so it always writes with the current user; never behind an early return.
  useEffect(() => {
    setSavedSignatureAuditor((kind, uid) => appendAuditWithUser(kind === "used"
      ? { type: "signature_used_saved", module: "Users", action: `Saved signature used by ${currentUser?.username || currentUser?.fullName || "user"}`, ref: String(uid) }
      : { type: "signature_saved", module: "Users", action: `Signature saved on this device by ${currentUser?.username || currentUser?.fullName || "user"}`, ref: String(uid) }));
  });

  // ── Toast notification system ──
  const [toasts, setToasts] = useState([]);
  const addToast = useCallback((type, title, message) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, type, title, message }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 3500);
  }, []);

  // ── slidePill enhancer (reel-inspired) ──
  // For every `.filter-bar` segmented control, drop in a single `.slide-pill`
  // element and glide it under the active tab, so switching tabs slides the
  // highlight instead of snapping. Fully defensive: if a bar has no active tab
  // or an unexpected shape, it is left exactly as the CSS renders it. Delegated
  // click handling + a resize listener keep the pill aligned; a rAF after each
  // render lets React settle the active class before we measure.
  useEffect(() => {
    let raf = 0;
    const place = (bar) => {
      try {
        const active = bar.querySelector(".filter-tab.active");
        if (!active) { bar.classList.remove("has-pill"); return; }
        let pill = bar.querySelector(":scope > .slide-pill");
        if (!pill) {
          pill = document.createElement("div");
          pill.className = "slide-pill";
          bar.insertBefore(pill, bar.firstChild);
        }
        const l = active.offsetLeft, w = active.offsetWidth;
        if (w > 0) {
          // motion v2: transform only (composited); CSS pins left:0 / width:100px
          pill.style.transform = `translateX(${l}px) scaleX(${w / 100})`;
          bar.classList.add("has-pill");
        }
      } catch { /* leave bar as-is */ }
    };
    const placeAll = () => {
      raf = requestAnimationFrame(() => {
        document.querySelectorAll(".filter-bar").forEach(place);
      });
    };
    placeAll();
    const onClick = (e) => { if (e.target.closest(".filter-tab")) requestAnimationFrame(placeAll); };
    document.addEventListener("click", onClick, true);
    window.addEventListener("resize", placeAll);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("resize", placeAll);
    };
  });

  // 2026-12-24 (owner 15:40, MT bugs B fix 1): false until the first Supabase load has finished, so
  // Machine Tracker shows loading cards instead of "All clear" / "No machines yet" on a cold load.
  const [dataReady, setDataReady] = useState(() => !SUPA);
  const [items, setItems] = useState(() => {
    // Supabase mode → start empty; the on-mount hydration is the source of truth (no demo flash).
    if (SUPA) return {};
    try {
      const s = localStorage.getItem("erp_items");
      if (s) {
        // Recompute status on load so the stock<=min business rule applies to data
        // saved under the older stock<min rule. Pure status refresh, no stock change.
        const parsed = JSON.parse(s);
        // Only iterate if the shape matches { category: [items] }; otherwise pass-through
        // to preserve the user's data even if it's in an unexpected shape.
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
          const refreshed = {};
          for (const [cat, list] of Object.entries(parsed)) {
            refreshed[cat] = Array.isArray(list)
              ? list.map((it) => ({ ...it, status: recomputeStatus(it.stock, it.min) }))
              : list;
          }
          return refreshed;
        }
        return parsed;
      }
    } catch {}
    if (!SEED_DEMO) return {};                 // demo disabled → empty, never fake data
    const out = {};
    for (const [cat, list] of Object.entries(inventoryData)) {
      out[cat] = list.map((item) => ({ ...item, history: buildInitialHistory(item.trend) }));
    }
    return out;
  });
  // 2026-12-05 (audit #12) — latest items for handleUpdateStock's clamp. Synced
  // on every render; handleUpdateStock also advances it so batched calls in one
  // tick clamp against each other's result, exactly like the functional updater.
  const itemsRef = useRef(items);
  itemsRef.current = items;

  // 2026-11-05 — archived (never deleted) items for Item Master → Archived (N).
  const [archivedItems, setArchivedItems] = useState([]);
  useEffect(() => {
    if (!currentUser?.id) return undefined;
    let cancelled = false;
    fetchArchivedItems().then((rows) => { if (!cancelled && Array.isArray(rows)) setArchivedItems(rows); }).catch(() => {});
    return () => { cancelled = true; };
  }, [currentUser?.id]);

  const [pos,        setPos]        = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_pos", NO_LOCAL_LIST);        if (v !== NO_LOCAL_LIST) return v; } return SEED_DEMO ? initialPOs : []; });
  const [vendorList, setVendorList] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_vendors", NO_LOCAL_LIST);    if (v !== NO_LOCAL_LIST) return v; } return SEED_DEMO ? vendors : []; });
  const [bomDefs,    setBomDefs]    = useState(() => { if (SUPA) return {}; { const v = readLocalJson("erp_bomdefs", NO_LOCAL_MAP);    if (v !== NO_LOCAL_MAP) return v; } return SEED_DEMO ? bomDefinitions : {}; });
  const [outwardLog, setOutwardLog] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_outward", NO_LOCAL_LIST);   if (v !== NO_LOCAL_LIST) return v; } return []; });
  const [inwardLog,  setInwardLog]  = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_inward", NO_LOCAL_LIST);    if (v !== NO_LOCAL_LIST) return v; } return []; });
  const [pendingLog, setPendingLog] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_pending", NO_LOCAL_LIST);   if (v !== NO_LOCAL_LIST) return v; } return []; });
  const [followUps,  setFollowUps]  = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_followups", NO_LOCAL_LIST); if (v !== NO_LOCAL_LIST) return v; } return SEED_DEMO ? initialFollowUps : []; });
  const [machineLog, setMachineLog] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_machines", NO_LOCAL_LIST);  if (v !== NO_LOCAL_LIST) return v; } return []; });
  // Phase A — handover events for the Finish & Transfer / Accept flow. Loaded on
  // mount; refreshed by realtime (new handlers in rtHandovers below). Falls back
  // gracefully to [] when migration 021 isn't applied yet.
  const [handovers,  setHandovers]  = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_handovers", NO_LOCAL_LIST); if (v !== NO_LOCAL_LIST) return v; } return []; });
  // 2026-10-31 — rack slot reserved by a Fill action: { slotId, bomKey }.
  const rackSlotReservationRef = useRef(null);
  // Pending parts being issued right now (double-click / double-submit guard).
  const issuePendingRef = useRef(new Set());
  const receivePartRef = useRef(new Set());
  // Rack releases in flight (double-click / double-submit guard).
  const releaseBusyRef = useRef(new Set());
  // "Fill Rack" → open that rack's own BOM in the embedded Outward section.
  const [bomOpenRequest, setBomOpenRequest] = useState(null); // { key, slotId, n }
  // Phase B — department workflow depth. Each falls back silently if its
  // migration hasn't been applied yet (the stores swallow errors to [] / {}).
  const [checklistTemplates, setChecklistTemplates] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_checklist_templates", NO_LOCAL_LIST); if (v !== NO_LOCAL_LIST) return v; } return []; });
  const [checklistResponses, setChecklistResponses] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_checklist_responses", NO_LOCAL_LIST); if (v !== NO_LOCAL_LIST) return v; } return []; });
  const [pendingHandoverItems, setPendingHandoverItems] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_pending_handover_items", NO_LOCAL_LIST); if (v !== NO_LOCAL_LIST) return v; } return []; });
  const [attachments, setAttachments] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_attachments", NO_LOCAL_LIST); if (v !== NO_LOCAL_LIST) return v; } return []; });
  const [deptRatings, setDeptRatings] = useState(() => { if (SUPA) return []; { const v = readLocalJson("erp_dept_ratings", NO_LOCAL_LIST); if (v !== NO_LOCAL_LIST) return v; } return []; });
  const [auditLog,   setAuditLog]   = useState(() => getAuditLog());
  const [settings,   setSettings]   = useState(() => { try { const s = localStorage.getItem("erp_settings"); if (s) return { ...SETTINGS_DEFAULTS, ...JSON.parse(s) }; } catch {} return { ...SETTINGS_DEFAULTS }; });
  // Latest settings for async handlers (review #1: a save must merge with the
  // newest working-day list, not the one captured when the form rendered).
  const settingsLiveRef = useRef(settings);
  settingsLiveRef.current = settings;
  // Go-live 2026-11-04 — module on/off switch (src/utils/modules.js).
  // settings.enabledModules ∩ VITE_ENABLED_MODULES; both unset ⇒ every module
  // ON (Trial unchanged). canOpenPage = module ON *and* role may view it; it
  // gates the sidebar, phone tab bar, page router, jumps and the redirect.
  // Embedded gates (BOM issue inside Machine Tracker, the 📄 Reports menu) keep
  // using canView only — never canOpenPage.
  const enabledModules = useMemo(() => effectiveEnabledModules(settings?.enabledModules, ENABLED_MODULES_ENV), [settings?.enabledModules]);
  const moduleOn    = useCallback((id) => isModuleOn(id, enabledModules), [enabledModules]);
  const canOpenPage = useCallback((id) => moduleOn(id) && typeof canView === "function" && canView(id), [moduleOn, canView]);
  // Jumps from inside pages / search / notifications: a switched-OFF module is
  // a no-op (with every module ON this is exactly setActivePage).
  const goToPage    = useCallback((id) => { if (moduleOn(id)) setActivePage(id); }, [moduleOn]);
  // perf/role-aware-prefetch (audit 04-8): the idle warm-up asks the LATEST role gate.
  const canOpenPageRef = useRef(canOpenPage); canOpenPageRef.current = canOpenPage;
  // 2026-12-25 app-like feel (owner 16:49, UI only): phone/browser Back goes to the previous page and closes an open
  // sheet instead of leaving the ERP, each page keeps its scroll, presses show at once — src/shared/appFeel (lazy chunk).
  const appFeelNav = useRef({}); appFeelNav.current = { page: activePage, go: (p) => { setActivePage(p); setMobileNavOpen(false); }, can: canOpenPage };
  const appFeel = useRef(null);
  useEffect(() => { import("../shared/appFeel/appFeel.js").then((m) => { appFeel.current = m.startAppFeel(appFeelNav); appFeel.current?.onPage(appFeelNav.current.page); }).catch(() => {}); }, []);
  useEffect(() => { appFeel.current?.onPage(activePage); }, [activePage]);
  // perf/lazy-pages — signed in: warm the other pages' code in the background
  // (idle time, one at a time), and start a page's download as soon as the
  // pointer / keyboard focus reaches its sidebar button. Loading only.
  useEffect(() => {
    if (!currentUser) return undefined;
    prefetchPagesWhenIdle(["machines", "dashboard", "reports", "inventory", "inward", "outward", "pending", "pipeline", "settings", "history", "vendors", "analytics", "whatsapp", "ai"], (id) => canOpenPageRef.current(id));
    const warm = (e) => {
      const btn = e.target && e.target.closest && e.target.closest(".app-sidebar button");
      if (!btn) return;
      const label = (btn.innerText || "").trim();
      const hit = navItems.find((n) => label.startsWith(n.label));
      if (hit) prefetchPage(hit.id);
    };
    document.addEventListener("pointerover", warm, { passive: true });
    document.addEventListener("focusin", warm);
    return () => { document.removeEventListener("pointerover", warm); document.removeEventListener("focusin", warm); };
  }, [currentUser]);
  useEffect(() => {
    if (authLoading || !currentUser || typeof canView !== "function") return;
    if (canOpenPage(activePage)) return;
    const firstAllowed = navItems.find((item) => canOpenPage(item.id));
    if (firstAllowed && firstAllowed.id !== activePage) setActivePage(firstAllowed.id);
  }, [authLoading, currentUser, canView, canOpenPage, activePage]);
  // 2026-10-30 — working calendar (Tuesday + admin holidays) drives every
  // department / acceptance timer. Kept in sync with settings here so the pure
  // helpers in handoverLogic never need React.
  useEffect(() => { setWorkCalendar(readDeptWorkflowSettings(settings)); }, [settings]);
  // 2026-12-06 — admin bell: off-day reminders ("make it a working day"). The
  // dismissed dates are a per-user convenience kept in localStorage.
  const workDayUid = currentUser ? String(currentUser.id || currentUser.username || "") : "";
  const [workDayDismissed, setWorkDayDismissed] = useState(() => new Set());
  const [workDaySheet, setWorkDaySheet] = useState(null);
  useEffect(() => { setWorkDayDismissed(workDayUid ? readWorkDayDismissed(workDayUid) : new Set()); }, [workDayUid]);
  // 2026-12-11 — Super Admin bell: red alert when no database backup was saved in 26 h
  // (db_backup_health, migration 095). Online mode only; re-checked every 30 minutes.
  const backupWatch = !!currentUser && currentUser.role === "super_admin" && isSupabaseEnabled();
  const [backupHealth, setBackupHealth] = useState(null);
  useEffect(() => {
    if (!backupWatch) { setBackupHealth(null); return undefined; }
    let alive = true;
    const load = () => { fetchBackupHealth().then((h) => { if (alive) setBackupHealth(h); }).catch(() => {}); };
    load();
    const t = setInterval(load, 30 * 60 * 1000);
    return () => { alive = false; clearInterval(t); };
  }, [backupWatch]);
  // 2026-11-04 (fix/perf-1) — warm the charts chunk in the background once the
  // app is idle, only for people who can open a page with charts.
  useEffect(() => {
    if (!currentUser || saveDataConnection() || !(canOpenPage("analytics") || canOpenPage("history"))) return undefined;
    const ric = window.requestIdleCallback || ((f) => setTimeout(f, 3000));
    const cic = window.cancelIdleCallback || clearTimeout;
    const id = ric(() => { loadCharts().catch(() => {}); }, { timeout: 8000 });
    return () => cic(id);
  }, [currentUser, canOpenPage]);
  // Migration 029 — list of all users (for the Settings dept-employee picker +
  // the Finish & Transfer worker/main-employee picker). Fetched once on mount
  // when Supabase is enabled; falls back silently to [] if the schema isn't
  // migrated yet or the fetch fails. Non-sensitive data (id, username,
  // full_name, departments) — safe to hold in client memory.
  // ── WhatsApp unread badge ───────────────────────────────────────────────
  // The point of putting WhatsApp inside the ERP is to find out something
  // happened WITHOUT opening it. So the count is polled here, beside the
  // sidebar that shows it, rather than inside the WhatsApp page — which only
  // exists while someone is already looking at it.
  //
  // Deliberately cheap: nothing at all unless a key is configured, every
  // 5 minutes, paused on a hidden tab, and silent on failure — a sidebar number
  // is never worth an error message.
  // 2026-12-11 (owner 11:47, item 11; Sentry: /api/whatsapp-chats avg 6.2 s,
  // 1,360 calls in 14 days) — every 5 minutes instead of every minute, and
  // never a second request while one is still running.
  const [waUnread, setWaUnread] = useState(0);
  useEffect(() => {
    if (!settings.waApiKey) { setWaUnread(0); return; }
    let stop = false;
    let inFlight = false, again = false;
    const poll = async () => {
      if (document.hidden) return;
      if (inFlight) { again = true; return; }   // one request at a time; recount once it is back
      inFlight = true;
      try {
        const { callWhatsAppFn } = await import("../stores/adminApi.js");
        const res = await callWhatsAppFn("whatsapp-chats", { apiKey: settings.waApiKey });
        if (stop || !res?.success) return;
        setWaUnread(waUnreadCount(res.chats || [], waReadSeen()));
      } catch { /* a sidebar count is not worth surfacing a failure for */ }
      finally { inFlight = false; if (again && !stop) { again = false; poll(); } }
    };
    // Recount the moment a thread is read, instead of waiting out the
    // interval — a badge still showing "1" over an opened chat is worse than
    // no badge, and one extra request per chat opened is cheap.
    const onSeen = () => { poll(); };
    window.addEventListener("erp-wa-seen", onSeen);
    poll();
    const t = setInterval(poll, WA_UNREAD_POLL_MS);
    return () => { stop = true; clearInterval(t); window.removeEventListener("erp-wa-seen", onSeen); };
  }, [settings.waApiKey]);

  const [allUsers,  setAllUsers]  = useState([]);
  useEffect(() => {
    // Local mode returns the localStorage users (see fetchDeptRoster).
    let cancelled = false;
    (async () => {
      // Migration 030 — roster view bypasses the users RLS so non-admin
      // operators actually see other users in the Finish & Transfer picker.
      const list = await fetchDeptRoster();
      if (!cancelled && Array.isArray(list)) setAllUsers(list);
    })();
    return () => { cancelled = true; };
  }, []);

  // Save settings + propagate to all pages (now async — Supabase upsert when enabled).
  // Returns the save result so the UI can SURFACE failures (the previous console.warn
  // was invisible — operators saw "✅ Saved!" while Supabase silently rejected the row,
  // and the next hydration overrode the local copy with the stale remote value).
  const handleSaveSettings = async (newSettingsIn) => {
    console.info("[App] handleSaveSettings called");
    // Form-only scratch fields (holiday entry boxes) never persist.
    const { __newHolidayDate: _hd, __newHolidayName: _hn, ...formSettings } = newSettingsIn || {};
    // Snapshot before so the audit record can show what actually changed. Keep
    // the detail payload shallow (no logo blob) so audit rows stay small.
    const before = settingsLiveRef.current || settings || {};
    // Review #1 — the working-day list belongs to handleSetWorkingDay. A form
    // that was dirty when a day was marked (bell / another device) still holds
    // the old list; always keep the live one so Save never wipes a working day.
    const newSettings = withLiveWorkCalendar(formSettings, before);
    // The module on/off list is owned by Settings → Modules (handleSaveModules).
    // A Settings form opened earlier may still carry an older copy — never let
    // an unrelated "Save Changes" switch modules back on or off.
    if (Object.prototype.hasOwnProperty.call(before, "enabledModules")) newSettings.enabledModules = before.enabledModules;
    else delete newSettings.enabledModules;
    // 2026-12-11 — refuse up front what the database would refuse (Admin, non-Admin keys).
    const refusal = settingsSaveRefusal({ supabase: isSupabaseEnabled(), role: currentUser?.role,
      adminWrites: currentUser?.role === "Admin" ? adminSettingsPatch(before, newSettings, SETTINGS_DEFAULTS.report) : null });
    if (refusal) return { success: false, error: refusal };
    setSettings(newSettings);                            // optimistic UI
    // Migration 072 — Admin may save only Report Master + Department heads, one
    // key at a time through save_org_setting(); the settings table itself stays
    // Super Admin only. Any other change keeps the whole-row save.
    const adminWrites = currentUser?.role === "Admin" ? adminSettingsPatch(before, newSettings, SETTINGS_DEFAULTS.report) : null;
    const res = await settle(adminWrites ? saveSettingsKeys(newSettings, adminWrites) : saveSettings(newSettings));
    if (!res.success) {
      // 2026-12-17 (hunt #5): roll the screen back to what is stored, like handleSetWorkingDay.
      // Watcher #699 (2): only the keys that were NOT saved (an Admin save writes one key at a time).
      setSettings((prev) => rollbackSettings(prev, before, newSettings, { savedKeys: res.savedKeys }));
      saveFailed("Settings", res.error);
      return res;
    }
    // Audit trail: company settings (name, GST, address, phone, PO template,
    // alert toggles) are business-config changes — track who flipped what.
    const changedKeys = Object.keys(newSettings).filter((k) => {
      const a = before[k], b = newSettings[k];
      if (typeof a === "object" || typeof b === "object") return JSON.stringify(a) !== JSON.stringify(b);
      return a !== b;
    });
    logAudit({
      type: "settings_updated", module: "Settings",
      action: `Settings saved${changedKeys.length ? ` (${changedKeys.length} field${changedKeys.length === 1 ? "" : "s"} changed)` : ""}`,
      ref: "settings",
      details: {
        changedFields: changedKeys.filter((k) => k !== "logo"),  // omit logo blob key
        companyName: newSettings.companyName || "",
        gstPresent: !!newSettings.gst,
        ...(adminWrites ? { via: "save_org_setting", keys: adminWrites.map((w) => w.key) } : {}),
      },
    });
    return res;
  };

  // Realtime — re-fetch authoritative state on any row change. Handlers are stabilized with
  // useCallback so the channel subscribes ONCE, not on every render. items reconciliation is
  // debounced so a multi-line PO receive (which fires items + stock_movements + inward events
  // back-to-back) coalesces into a single refetch. This is also the rollback path: any failed
  // movement calls reconcileItems() to discard the optimistic UI and pull DB truth.
  const reconcileTimer = useRef(null);
  const reconcileItems = useCallback((opts) => {
    // 2026-12-07 (hunt) — realtime passes keepLiveOnFail: a refetch that failed
    // (weak Wi-Fi) returns the older local cache flagged `stale`; adopting it
    // rolled on-screen stock back to the last good load. Keep the live list.
    const keepLive = !!(opts && opts.keepLiveOnFail === true);
    if (reconcileTimer.current) clearTimeout(reconcileTimer.current);
    reconcileTimer.current = setTimeout(() => {
      latestRef.current.items(fetchItems(), (i) => { if (i && !(keepLive && isStaleList(i))) setItems(adoptShared(i)); });
    }, 150);
  }, []);
  const rtItems = useCallback(() => reconcileItems({ keepLiveOnFail: true }), [reconcileItems]);
  // Surfaced when a stock movement is rejected (e.g. insufficient stock / concurrent edit).
  // The optimistic UI is reverted by reconcileItems(); this tells the operator why.
  const [stockError, setStockError] = useState(null);
  const stockErrTimer = useRef(null);
  const flashStockError = useCallback((msg) => {
    setStockError(msg);
    if (stockErrTimer.current) clearTimeout(stockErrTimer.current);
    stockErrTimer.current = setTimeout(() => setStockError(null), 6000);
  }, []);

  // ── Writes that did not reach the database ────────────────────────────────
  //
  // Most Supabase mirrors in this file are fire-and-forget: the local state
  // updates, the write goes off on its own, and a failure only ever reached
  // console.warn. The operator saw a success toast either way. Two confirmed
  // production incidents came out of that on 2026-10-29 — a machine that moved
  // stage on screen but not in Postgres, and stock that read as issued while it
  // was still on the shelf. Nobody could have known; nothing was shown.
  //
  // This is the channel for those. Unlike flashStockError it does NOT
  // auto-dismiss — a lost write is not a transient notice, and the operator has
  // usually moved on by the time it resolves. It holds a list, because a BOM
  // issue is a batch and the one-slot design would hide all but the last
  // failure. Entries stay until dismissed by hand.
  const [saveErrors, setSaveErrors] = useState([]);
  const flashSaveError = useCallback((what, detail) => {
    // fix/deactivated-session: a write refused by RLS / a missing permission is
    // not a network problem — say so plainly, and re-check the account at once
    // (a deactivated user is then signed out; any other answer keeps them in).
    if (isPermissionDenied(detail)) {
      detail = PERMISSION_DENIED_SAVE_MSG;
      recheckAccount?.();
    }
    setSaveErrors((prev) => {
      // Collapse an identical repeat rather than stacking it — a retry loop
      // should not bury the screen.
      if (prev.some((e) => e.what === what && e.detail === detail)) return prev;
      return [...prev, { id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, what, detail, at: new Date() }];
    });
  }, [recheckAccount]);
  // dev-audit #5 — the ONE call for a fire-and-forget mirror that failed:
  // logs it (saveFailed → OfflineBanner) AND shows the persistent red toast.
  // Local state is kept as-is (the toast tells the operator the screen is not
  // stored and to reload); handlers that already roll back keep doing so.
  const notSaved = useCallback((where, err) => {
    saveFailed(where, err);
    flashSaveError(where, `Not saved — check the network and try again. (${(err && (err.message || err)) || "unknown error"})`);
  }, [flashSaveError]);
  const dismissSaveError = useCallback((id) => {
    setSaveErrors((prev) => prev.filter((e) => e.id !== id));
  }, []);
  // 2026-12-07 (data-safety C-4) — an audit row the database refused (or the device could not
  // store) was only a console line; it is now the same red "Not saved" toast as any other save.
  useEffect(() => setAuditFailListener(({ entry, message }) => {
    // One "Audit" toast per distinct error (notSaved collapses identical repeats).
    console.warn("[audit] not saved", entry && entry.action, message);
    notSaved("Audit", message);
  }), [notSaved]);
  // In-flight PO-receive guard — blocks duplicate movement writes from rapid double-clicks
  // before the optimistic status flip to "received" has rendered.
  const receivingRef = useRef(new Set());
  // Same guard for Finish & Transfer: the handler only checks the stale
  // machine.pendingHandoverId, which a fast second click reads as still-null
  // before the first write lands — creating two handovers for one machine.
  const transferringRef = useRef(new Set());
  // 2026-11-05 — stuck-accept repair. A machine whose hand-over is accepted
  // but which still points at it (the machine half of Accept failed) is moved
  // on by repairStuckAcceptRef (assigned next to handleAcceptHandover). The
  // ref keeps this hook above the early returns without touching handlers
  // that are declared below them.
  const repairStuckAcceptRef = useRef(null);
  const repairStuckCancelRef = useRef(null);   // 2026-12-07 — same, for a machine linked to a CANCELLED hand-over
  const stuckRepairDoneRef = useRef(new Set());
  const [stuckAcceptTick, setStuckAcceptTick] = useState(0);
  useEffect(() => {
    if (!SUPA) return undefined;
    const now = Date.now();
    const ready = findStuckAccepts(machineLog, handovers, now);
    if (ready.length && typeof repairStuckAcceptRef.current === "function") ready.forEach((s) => repairStuckAcceptRef.current(s));
    // 2026-12-07 (guard, audit finding 3) — a machine still linked to a
    // CANCELLED hand-over (half-failed pull-back) is unlinked the same way.
    const unlink = findStuckCancelled(machineLog, handovers, now);
    if (unlink.length && typeof repairStuckCancelRef.current === "function") unlink.forEach((s) => repairStuckCancelRef.current(s));
    // One accepted moments ago may just be a realtime update still on its way;
    // look again once it is old enough to count.
    const young = findStuckAccepts(machineLog, handovers, now, 0).length > ready.length || findStuckCancelled(machineLog, handovers, now, 0).length > unlink.length;
    if (!young) return undefined;
    const t = setTimeout(() => setStuckAcceptTick((n) => n + 1), 65000);
    return () => clearTimeout(t);
  }, [machineLog, handovers, stuckAcceptTick]);
  // 2026-11-04 (fix/harden-2) — double-submit guard for every mutation prop
  // handed to the pages (see `guarded` below), and "latest response wins" for
  // overlapping refetches of one table (realtime + catch-up + a handler).
  const inFlightRef = useRef(null);
  if (!inFlightRef.current) inFlightRef.current = makeInFlight();
  const latestRef = useRef(null);
  if (!latestRef.current) latestRef.current = { items: makeLatest(), pos: makeLatest(), inward: makeLatest(), outward: makeLatest(), mach: makeLatest(), pending: makeLatest(), handovers: makeLatest(), pendingItems: makeLatest(), responses: makeLatest(), ratings: makeLatest(), attachments: makeLatest(), boms: makeLatest(), templates: makeLatest(), settings: makeLatest(), vendors: makeLatest(), followups: makeLatest() };
  // 2026-12-09 (H1) weak wifi: a failed refetch returns the cache flagged stale (markStaleList); every rt* keeps the live list.
  const rtPos     = useCallback(() => { latestRef.current.pos(fetchPOs(), (p) => p && !isStaleList(p) && setPos(adoptShared(p))); }, []);
  const rtInward  = useCallback(() => { latestRef.current.inward(fetchInward(), (x) => x && !isStaleList(x) && setInwardLog(adoptShared(x))); }, []);
  const rtOutward = useCallback(() => { latestRef.current.outward(fetchOutward(), (x) => x && !isStaleList(x) && setOutwardLog(adoptShared(x))); }, []);
  const rtMach    = useCallback(() => { latestRef.current.mach(fetchMachines(), (m) => m && !isStaleList(m) && setMachineLog(adoptShared(m))); }, []);   // weak wifi: a failed refetch keeps the live list
  const rtPending = useCallback(() => { latestRef.current.pending(fetchPending(), (p) => p && !isStaleList(p) && setPendingLog(adoptShared(p))); }, []);
  // Phase A — handovers refresh. Falls back silently if table doesn't exist
  // (store handles the error).
  const rtHandovers = useCallback(() => { latestRef.current.handovers(fetchHandovers(), (h) => { if (h && !isStaleList(h)) setHandovers(adoptShared(h)); }); }, []);
  // 2026-11-04 (fix/live-sync) — the five tables added to the realtime
  // publication: BOM definitions (incl. photos), checklist templates, the org
  // settings row (company name / logo / employees), vendors and follow-ups.
  // Same refetch-whole-table, latest-wins shape as the handlers above.
  const rtBoms      = useCallback(() => { latestRef.current.boms(fetchBOMs(), (b) => { if (b && !isStaleList(b) && Object.keys(b).length > 0) setBomDefs(adoptShared(b)); }); }, []);
  const rtTemplates = useCallback(() => { latestRef.current.templates(fetchTemplates(), (x) => { if (Array.isArray(x) && !isStaleList(x)) setChecklistTemplates(adoptShared(x)); }); }, []);
  const rtSettings  = useCallback(() => { latestRef.current.settings(loadSettings(), (x) => { if (x && !isStaleList(x)) setSettings((prev) => mergeRemoteSettings(prev, x)); }); }, []);
  // 2026-12-17 (scale) — a catch-up (wake / back online) reads updated_at first and the
  // ~768 KB row only when it changed; a realtime settings event always reads the row.
  // Watcher round 1 (finding 3): only the full read goes through latestRef — an "unchanged"
  // answer never counts as the newest settings refresh (an in-flight full read still lands).
  const rtSettingsCatchUp = useCallback(() => { loadSettingsIfChanged({ read: () => latestRef.current.settings(loadSettings(), (x) => { if (x && !isStaleList(x)) setSettings((prev) => mergeRemoteSettings(prev, x)); }) }).catch(() => {}); }, []);
  const rtSettingsLive = useCallback((payload) => (payload?.eventType === "CATCH_UP" ? rtSettingsCatchUp() : rtSettings()), [rtSettingsCatchUp, rtSettings]);
  const rtVendors   = useCallback(() => { latestRef.current.vendors(listVendors(), (x) => { if (Array.isArray(x) && !isStaleList(x)) setVendorList(adoptShared(x)); }); }, []);
  const rtFollowUps = useCallback(() => { latestRef.current.followups(fetchFollowUps(), (x) => { if (Array.isArray(x) && !isStaleList(x)) setFollowUps(adoptShared(x)); }); }, []);
  // 2026-11-03 — local (offline-dev) mode has no realtime channel: pick up a
  // write made by another tab of this browser (hand-overs first, for the staff
  // arrival alert). 2026-11-04 (fix/live-sync) — every persisted slice now,
  // adopted straight from the storage event. Supabase mode is untouched
  // (realtime above).
  useEffect(() => {
    if (isSupabaseEnabled()) return;
    const setters = {
      erp_items: setItems, erp_pos: setPos, erp_vendors: setVendorList, erp_bomdefs: setBomDefs,
      erp_outward: setOutwardLog, erp_inward: setInwardLog, erp_pending: setPendingLog,
      erp_followups: setFollowUps, erp_machines: setMachineLog, erp_handovers: setHandovers,
      erp_checklist_templates: setChecklistTemplates, erp_checklist_responses: setChecklistResponses,
      erp_pending_handover_items: setPendingHandoverItems, erp_attachments: setAttachments,
      erp_dept_ratings: setDeptRatings,
      erp_settings: (v) => setSettings((prev) => ({ ...SETTINGS_DEFAULTS, ...mergeRemoteSettings(prev, v) })),
    };
    const onStorage = (e) => {
      if (!e || !e.key || !setters[e.key]) return;
      const v = parseLocalSync(e.key, e.newValue);
      if (v) setters[e.key](v);
    };
    window.addEventListener("storage", onStorage);
    // 2026-12-17 (scale, phase 1) — same hidden-tab rule as the Supabase channel
    // (src/realtime/useRealtimeTables.js): hidden 2 minutes → stop listening;
    // visible again → listen again and catch up by reading every synced key once.
    let listening = true;
    let seen = {};   // each synced key's stored text when the listener stopped
    const readRaw = (key) => { try { return localStorage.getItem(key); } catch { return null; } };
    const pauser = makeHiddenTabPauser({
      hideAfterMs: hiddenUnsubscribeMs(),
      onPause: () => {
        if (listening) { window.removeEventListener("storage", onStorage); listening = false; }
        seen = {};
        for (const key of Object.keys(setters)) seen[key] = readRaw(key);
        reportRealtimeSim({ state: "paused", mode: "local" });
      },
      onResume: () => {
        if (!listening) { window.addEventListener("storage", onStorage); listening = true; }
        reportRealtimeSim({ state: "live", mode: "local" });
        for (const key of Object.keys(setters)) {
          const raw = readRaw(key);
          if (raw === seen[key]) continue;   // unchanged while hidden
          const v = raw == null ? null : parseLocalSync(key, raw);
          if (v) setters[key](v);
        }
        seen = {};
        reportRealtimeSim({ state: "catch-up", why: "rejoined", mode: "local" });
      },
    });
    const onVis = () => { if (document.visibilityState === "hidden") pauser.hidden(); else pauser.visible(); };
    document.addEventListener("visibilitychange", onVis);
    if (document.visibilityState === "hidden") pauser.hidden();
    return () => {
      pauser.dispose();
      document.removeEventListener("visibilitychange", onVis);
      if (listening) window.removeEventListener("storage", onStorage);
    };
  }, []);
  // 2026-12-17 (owner 16:26, MT premium item 1) — pull-to-refresh in the localStorage build re-reads
  // the Machine Tracker data saved on this device (another tab's writes). Supabase mode registers the
  // realtime catch-up refetch instead (useRealtimeTables). Read only — nothing is written.
  useEffect(() => {
    if (isSupabaseEnabled()) return undefined;
    const reread = {
      erp_machines: setMachineLog, erp_handovers: setHandovers, erp_pending_handover_items: setPendingHandoverItems,
      erp_items: setItems, erp_pending: setPendingLog, erp_checklist_responses: setChecklistResponses, erp_attachments: setAttachments,
    };
    return registerRefresher(() => {
      for (const [k, set] of Object.entries(reread)) {
        let raw = null; try { raw = localStorage.getItem(k); } catch { raw = null; }
        const v = parseLocalSync(k, raw);
        if (v) set(v);
      }
    });
  }, []);
  // Migration 053 — the four Machine Tracker side tables. Same shape as the
  // login hydration below; also used as the rollback path when one of these
  // writes fails after an optimistic update.
  const rtPendingItems = useCallback(() => { latestRef.current.pendingItems(fetchPendingItems(), (x) => { if (x && !isStaleList(x)) setPendingHandoverItems(adoptShared(x)); }); }, []);
  // 2026-12-14 (owner 17:56, migration 106): a hand-over arriving for my department makes
  // that machine's OPEN jobs readable to me (RLS), including jobs raised before the hand-over
  // (owed BOM parts) that send no new pending-item event. Re-read the jobs with the hand-overs
  // so the Accept screen's "Still pending" list shows them before accepting.
  const rtHandoversAndJobs = useCallback(() => { rtHandovers(); rtPendingItems(); }, [rtHandovers, rtPendingItems]);
  const rtResponses    = useCallback(() => { latestRef.current.responses(fetchResponses(), (x) => { if (x && !isStaleList(x)) setChecklistResponses(adoptShared(x)); }); }, []);
  const rtRatings      = useCallback(() => { latestRef.current.ratings(fetchRatings(), (x) => { if (x && !isStaleList(x)) setDeptRatings(adoptShared(x)); }); }, []);
  const rtAttachments  = useCallback(() => { latestRef.current.attachments(fetchAllAttachments(), (x) => { if (x && !isStaleList(x)) setAttachments(adoptShared(x)); }); }, []);
  useRealtimeTables({
    onItemsChange:     rtItems,
    onMovementsChange: rtItems,          // a ledger movement means stock changed → reconcile
    onPosChange:       rtPos,
    onInwardChange:    rtInward,
    onOutwardChange:   rtOutward,
    onMachinesChange:  rtMach,
    onPendingChange:   rtPending,
    // handover_events — this callback existed and was never passed in, so the
    // one table that carries work from one department to the next was the one
    // table with no live subscription. The handover handlers re-fetch locally
    // after a write, which covers the SENDER's own screen and nobody else's:
    // the receiving department's tablet learned nothing until it was reloaded.
    onHandoversChange: rtHandoversAndJobs,   // 106: also re-reads pending jobs (Accept sees the sender's open jobs)
    onPendingItemsChange:        rtPendingItems,
    onChecklistResponsesChange:  rtResponses,
    onRatingsChange:             rtRatings,
    onAttachmentsChange:         rtAttachments,
    onBomsChange:                rtBoms,
    onChecklistTemplatesChange:  rtTemplates,
    onSettingsChange:            rtSettingsLive,     // 2026-12-17: catch-up asks updated_at first
    onVendorsChange:             rtVendors,
    onFollowUpsChange:           rtFollowUps,
    // onAuditChange omitted — AuditHistoryPage re-fetches itself via subscribeAudit
  });

  // Hydrate all tables from Supabase whenever we get an authenticated session.
  //
  // Bug previously: this effect had an empty dependency array and ran once on
  // mount, BEFORE the AuthProvider had finished restoring / establishing the
  // Supabase session. Without the auth token attached, RLS blocked every read,
  // each fetch returned empty/local-fallback, and the dashboard rendered zeros.
  // Hard-refreshing the page made it work because the token was already in
  // localStorage by the time the effect fired. Fresh logins were broken until
  // a manual refresh.
  //
  // Fix: re-run hydration when `currentUser` transitions from null → set. The
  // `currentUser?.id` dep ensures it also reloads on user switch.
  useEffect(() => {
    if (!isSupabaseEnabled()) return;
    if (!currentUser?.id) return;        // wait for AuthContext to land the session
    let cancelled = false;
    (async () => {
      console.info("[App] hydrating Supabase state for user", currentUser.id);
      // perf/login-fast-0102 — reuse the read started with the JWT (same user, fresh), else read now as before.
      const [s, v, i, b, p, inw, out, pend, fu, mac, ho, ct, cr, phi, atts, rt] = await loginWarm.then((m) => m ? m.readTables(currentUser.id) : hydrateAllTables());
      if (cancelled) return;
      if (s) setSettings((prev) => {
        // Hydration-safety: if the remote settings row is missing companies but the
        // local cache has them (e.g. previous save Supabase-rejected, or a stale
        // pre-PO-settings row), KEEP the local companies. Without this guard the blind
        // spread used to silently wipe newly-added companies on every page reload.
        const remotePo = s.po;
        const localPo  = prev.po;
        const remoteHasCompanies = remotePo && Array.isArray(remotePo.companies) && remotePo.companies.length > 0;
        const localHasCompanies  = localPo  && Array.isArray(localPo.companies)  && localPo.companies.length > 0;
        const merged = { ...prev, ...s };
        if (localHasCompanies && !remoteHasCompanies) {
          console.warn("[App] hydration: remote settings.po has no companies but local does — keeping local copy");
          merged.po = localPo;
        }
        return merged;
      });
      if (v) setVendorList(v);
      if (i && Object.keys(i).length > 0) setItems(i);
      if (b && Object.keys(b).length > 0) setBomDefs(b);
      if (p) setPos(p);
      if (inw)  setInwardLog(inw);
      if (out)  setOutwardLog(out);
      if (pend) setPendingLog(pend);
      if (fu)   setFollowUps(fu);
      if (mac)  setMachineLog(mac);
      if (ho)   setHandovers(ho);
      if (ct)   setChecklistTemplates(ct);
      if (cr)   setChecklistResponses(cr);
      if (phi)  setPendingHandoverItems(phi);
      if (atts) setAttachments(atts);
      if (rt)   setDeptRatings(rt);
      console.info("[App] hydrated", {
        vendors: v?.length, items: Object.values(i || {}).reduce((s, l) => s + (l?.length || 0), 0),
        boms: Object.keys(b || {}).length, pos: p?.length,
        inward: inw?.length, outward: out?.length, pending: pend?.length,
        followups: fu?.length, machines: mac?.length,
      });
    })().finally(() => { if (!cancelled) setDataReady(true); });   // MT bugs B fix 1: also on a failed load (no endless skeleton)
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);


  // Persist all mutable state to localStorage so data survives page refresh
  // Legacy auto-persist — only fires in LOCAL mode. In Supabase mode each store handles its own cache.
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_items",     JSON.stringify(items));      } catch {} }, [items]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_pos",       JSON.stringify(pos));        } catch {} }, [pos]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_vendors",   JSON.stringify(vendorList)); } catch {} }, [vendorList]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_bomdefs",   JSON.stringify(bomDefs));    } catch {} }, [bomDefs]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_outward",   JSON.stringify(outwardLog)); } catch {} }, [outwardLog]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_inward",    JSON.stringify(inwardLog));  } catch {} }, [inwardLog]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_pending",   JSON.stringify(pendingLog)); } catch {} }, [pendingLog]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_followups", JSON.stringify(followUps));  } catch {} }, [followUps]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_machines",  JSON.stringify(machineLog)); } catch {} }, [machineLog]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_handovers", JSON.stringify(handovers));  } catch {} }, [handovers]);
  // Phase B — persist new slices in local mode (Supabase mirror is per-call in each store).
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_checklist_templates",   JSON.stringify(checklistTemplates));   } catch {} }, [checklistTemplates]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_checklist_responses",   JSON.stringify(checklistResponses));   } catch {} }, [checklistResponses]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_pending_handover_items",JSON.stringify(pendingHandoverItems)); } catch {} }, [pendingHandoverItems]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_attachments",           JSON.stringify(attachments));          } catch {} }, [attachments]);
  useEffect(() => { if (isSupabaseEnabled()) return; try { localStorage.setItem("erp_dept_ratings",          JSON.stringify(deptRatings));          } catch {} }, [deptRatings]);
  // auditLog is persisted by auditStore; just subscribe to keep state in sync
  useEffect(() => subscribeAudit((next) => setAuditLog(next)), []);
  // 2026-12-05 — admin Undo of Inward / Manual Outward: the undone markers are
  // stock_entry_undone audit events (local list + the last 2 days from Supabase).
  const [remoteUndoAudit, setRemoteUndoAudit] = useState([]);
  useEffect(() => {
    if (!isSupabaseEnabled() || !isAdminUser(currentUser)) return;
    let live = true;
    fetchRecentAuditByType(UNDO_AUDIT_TYPE, new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString())
      .then((rows) => { if (live) setRemoteUndoAudit(rows); });
    return () => { live = false; };
  }, [currentUser?.id, currentUser?.role]);
  const undoneEntryMap = useMemo(() => undoneMapFromAudit([...(auditLog || []), ...remoteUndoAudit]), [auditLog, remoteUndoAudit]);

  // ── Global keyboard layer (2026-06-05i) ──
  // Tally-style operator workflow: keyboard-first navigation across the app.
  //
  // Alt + H : Dashboard
  // Alt + I : Item Master
  // Alt + N : Inward
  // Alt + O : Outward
  // Alt + P : Pending Stock
  // Alt + M : Machine Tracker
  // Alt + V : Vendors
  // Ctrl/Cmd + K : Global Search toggle
  // ?      : Keyboard cheatsheet overlay (Shift + / on US layouts)
  // Esc    : Close in priority order — cheatsheet > search > notifs
  //          (modals/drawers own their own Esc handlers and take precedence
  //          because we ignore the keystroke while focus is in an input.)
  //
  // Skip handling when the user is typing in a text field so Alt-combos and
  // arrows don't fight native input shortcuts. canView is silently honoured —
  // a denied page is a no-op rather than a flash to AccessDeniedPage.
  useEffect(() => {
    const NAV = { h: "dashboard", i: "inventory", n: "inward", o: "outward", p: "pending", m: "machines", v: "vendors" };
    const isTyping = () => {
      const el = document.activeElement;
      if (!el) return false;
      const tag = (el.tagName || "").toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select") return true;
      if (el.isContentEditable) return true;
      return false;
    };
    const handler = (e) => {
      // Ctrl/Cmd + K — global search (works even inside inputs so the
      // operator can jump out of a form into search.)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowSearch((v) => !v);
        return;
      }
      // Esc — close one overlay at a time, top-most first.
      if (e.key === "Escape" && !isTyping()) {
        if (showShortcuts) { setShowShortcuts(false); return; }
        if (showSearch)    { setShowSearch(false);    return; }
        if (showNotifs)    { setShowNotifs(false);    return; }
        // The phone "All pages" drawer: Esc closed nothing, so a keyboard / tablet
        // user was left behind a backdrop that hides the bottom bar.
        if (mobileNavOpen) { setMobileNavOpen(false); return; }
        // modals/drawers have their own Esc handlers; don't preventDefault
      }
      // Alt + nav — only fires outside text fields so it doesn't compete
      // with browser/OS Alt-shortcuts inside an active editor.
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const target = NAV[e.key.toLowerCase()];
        if (target && !isTyping()) {
          e.preventDefault();
          if (typeof canView !== "function" || canOpenPage(target)) {
            setActivePage(target);
            setShowSearch(false);
            setShowNotifs(false);
          }
        }
        return;
      }
      // ? — open cheatsheet. Shift+/ on US layouts; e.key === '?' covers it.
      if (e.key === "?" && !isTyping()) {
        e.preventDefault();
        setShowShortcuts(true);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [showShortcuts, showSearch, showNotifs, mobileNavOpen, canView, canOpenPage]);

  // ── 2026-11-03 — Admin "Ready machines" popup (owner-approved) ──
  // Read-only: derived from machineLog (status + the accept-into-Ready history
  // row). The only thing stored is a per-user "last seen" time in localStorage.
  // Machines Ready before this session started → the popup (on Dashboard /
  // Machine Tracker); machines turning Ready while the app is open → a toast
  // plus the bell list. Staff never see either.
  const readyAdmin = isReadyPopupRole(currentUser);
  const readyUid   = currentUser ? String(currentUser.id || currentUser.username || "") : "";
  const [readySeen, setReadySeen] = useState({ uid: "", at: null, since: 0 });
  useEffect(() => {
    if (!readyUid) return;
    setReadySeen({ uid: readyUid, at: readLastSeenReady(readyUid), since: Date.now() });
  }, [readyUid]);
  const readyNew = useMemo(() => (
    readyAdmin && readySeen.uid === readyUid ? newReadySince(machineLog, readySeen.at) : []
  ), [readyAdmin, readyUid, readySeen, machineLog]);
  const readyPopupItems = readyNew.filter((r) => r.readyAt < readySeen.since);
  // Data health self-check (5 Dec 2026): show-only, client-side, Super Admin /
  // Admin only (same gate as the Ready popup). Re-runs when the data changes.
  const dataHealth = useMemo(() => (
    readyAdmin ? runHealthChecks({ items, pos, machineLog, handovers, pendingHandoverItems, settings }) : null
  ), [readyAdmin, items, pos, machineLog, handovers, pendingHandoverItems, settings]);
  const { markReadySeen } = useMachineTrackerHooks({ readyUid, setReadySeen });
  const [mtFilterReq, setMtFilterReq] = useState(null);
  // 2026-12-24 (owner 15:40, MT bugs B fix 2): a Dashboard / Ready-popup filter is one-shot — dropped once the
  // user leaves Machine Tracker, so a later sidebar visit does not replay the old list.
  useEffect(() => { setMtFilterReq((r) => keepMtFilterRequest(activePage, r)); }, [activePage]);
  const readyToasted = useRef(new Set());
  useEffect(() => {
    for (const r of readyNew) {
      if (r.readyAt < readySeen.since) continue;
      const key = String(r.machine.id);
      if (readyToasted.current.has(key)) continue;
      if (isReadyCardClaimed(key)) continue;   // 2026-12-16 (owner): this user's own accept into Ready shows the Machine Ready card instead
      readyToasted.current.add(key);
      const m = r.machine;
      addToast("success", `🎉 Machine Ready: ${m.bomLabel || m.bomKey || ""}`,
        `${m.bomKey || ""}${m.serialNo ? ` · S/N ${m.serialNo}` : ""}${trialSignedBy(m) ? ` · Trial signed by ${trialSignedBy(m)}` : ""}`);
    }
  }, [readyNew, readySeen.since, addToast]);

  // Auth gate — after all hooks.
  //
  // Order matters:
  //   1. `authLoadError` → the initial session restore failed (network, RLS misconfig,
  //      profile missing, disabled account, roles fetch failed). Show a retry screen so
  //      the operator sees a real error instead of a silent "logged in but Access Denied
  //      on every module" state. (8a2669b — eliminate silent-lockout paths.)
  //   2. `authLoading` → we haven't decided yet. Show a loading placeholder.
  //   3. `!currentUser` → definitely signed out. Show LoginPage.
  // 2026-10-31 — signed out with an error (restore timed out, profile missing,
  // account disabled, roles failed): show it on the ONE login screen rather
  // than a separate "Sign in again" page that looked like a second login.
  if (authLoadError && !currentUser && !authLoading) {
    return <LoginPage notice={authLoadError} onRetry={retryAuthLoad} />;
  }
  if (authLoadError) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6" style={{ background: "var(--surface-base)", color: "var(--text)", fontFamily: "Inter, system-ui, sans-serif" }}>
        <div className="w-full max-w-sm rounded-2xl p-6" style={{ background: "var(--surface-elevated)", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 60px rgba(17,24,39,0.14)" }}>
          <div className="flex items-center gap-3 mb-3">
            <div style={{ fontSize: 24 }}>⚠️</div>
            <div>
              <div style={{ color: "#dc2626", fontWeight: 800, fontSize: 13 }}>Session couldn't be restored</div>
              <div style={{ color: "#6b7280", fontSize: 11, marginTop: 2 }}>Try again, or sign in again.</div>
            </div>
          </div>
          <div style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.18)", borderRadius: 10, padding: 10, fontSize: 11, color: "#4b5563", marginBottom: 14 }}>
            {authLoadError}
          </div>
          <div className="flex gap-2">
            <button onClick={retryAuthLoad}
                    className="flex-1 py-2 rounded-xl text-xs font-semibold text-white"
                    style={{ background: "#2640B0", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
              ↻ Try again
            </button>
            <button onClick={() => { try { localStorage.removeItem("erp_session"); } catch {} try { localStorage.removeItem("erp_supabase_session"); } catch {} try { window.location.reload(); } catch {} }}
                    className="flex-1 py-2 rounded-xl text-xs font-semibold"
                    style={{ background: "rgba(17,24,39,0.04)", border: "1px solid var(--border-rim)", color: "#374151" }}>
              Sign in again
            </button>
          </div>
        </div>
      </div>
    );
  }
  if (authLoading) {
    return (
      // World UI: the shape of the app while the session is restored (no spinner).
      <div className="wu-boot" role="status" aria-live="polite">
        <div className="wu-boot-side" aria-hidden="true">
          <div className="wu-sk" style={{ height: 44, width: 44, borderRadius: 12 }} />
          {[70, 55, 62, 48, 66, 52].map((w, i) => <div key={i} className="wu-sk" style={{ width: `${w}%` }} />)}
        </div>
        <div className="wu-boot-main">
          <div className="wu-sk" style={{ height: 22, width: 180 }} aria-hidden="true" />
          <div className="wu-boot-note">Restoring session{supabaseMode ? "" : ""}…</div>
          <div className="wu-boot-row" aria-hidden="true">
            {[0, 1, 2].map((i) => <div key={i} className="wu-sk" style={{ height: 96, borderRadius: 16 }} />)}
          </div>
          <div className="wu-sk" style={{ height: 220, borderRadius: 16 }} aria-hidden="true" />
        </div>
      </div>
    );
  }
  if (!currentUser) return <LoginPage />;

  // ── Computed notifications (live, derived from existing state) ──
  // Defensive shape coercion. `items` / `pos` / `followUps` / `pendingLog` /
  // `machineLog` can land in unexpected shapes during the brief window between
  // login → hydration → realtime reconcile (e.g. a category mapped to `null`
  // by a stale cache, a pos row with no lineItems). This computation runs in
  // App's render body — ABOVE both PageErrorBoundary wrappers — so any throw
  // here unmounts the whole tree (= blank screen) and no boundary catches it.
  // Every iteration uses Array.isArray + ?. so a malformed row can never
  // brick the dashboard render.
  const safeItems     = items     && typeof items === "object" && !Array.isArray(items) ? items : {};
  const safePos       = Array.isArray(pos)        ? pos        : [];
  const safeFollowUps = Array.isArray(followUps)  ? followUps  : [];
  const safePending   = Array.isArray(pendingLog) ? pendingLog : [];
  const safeMachines  = Array.isArray(machineLog) ? machineLog : [];
  const bellReady = safeMachines.filter((m) => m?.status === "completed" && isReadyNow(m));   // 2026-12-23 (owner 18:22, MT audit fix 6): the bell's Ready list, one rule — a dispatched machine is no longer Ready
  // perf/smooth-ops (2026-12-14): the flat copy is rebuilt only when `items` changes (was: on every App render).
  const allItemsForNotif = flatItemsForBell(safeItems);
  // 2026-11-04 (MT audit, owner decision) — "machine waiting for you": every
  // pending hand-over addressed to one of my departments (to accept, or on the
  // rack for me to take). Read-only, derived from the same `handovers` state
  // the Machine Tracker uses; a new hand-over has a new id, so it shows again.
  const myBellDepts = Array.isArray(currentUser?.departments) ? currentUser.departments.filter(Boolean) : [];
  const waitingForMe = myBellDepts.length && canOpenPage("machines")
    ? (Array.isArray(handovers) ? handovers : []).filter((h) => h && h.status === "pending" && myBellDepts.includes(h.toDepartment))
    : [];
  // 2026-12-06 — off-day reminders for Super Admin / Admin (tap → confirm sheet).
  const workDayAdmin = canEditWorkDays(currentUser, authCanDo);
  const workDayRows = workDayAdmin
    ? workDayReminders(Date.now(), readDeptWorkflowSettings(settings), activityDates(handovers)).filter((r) => !workDayDismissed.has(reminderId(r)))
    : [];
  const bellNowMs = Date.now();   // low-stock ids carry the IST day (dismissal lasts that day)
  const backupNotif = backupWatch ? backupAlert(backupHealth, bellNowMs) : null;
  const notifications = [
    ...(backupNotif ? [backupNotif] : []),
    ...workDayRows.map((r) => ({
      id: reminderId(r), type: r.kind === "past" ? "workday_past" : "workday", ...reminderText(r),
      onOpen: () => { setMobileNavOpen(false); setWorkDaySheet(r); },
    })),
    ...waitingForMe.map((h) => {
      const m = safeMachines.find((x) => String(x?.id) === String(h.machineId)) || null;
      const onRack = !!(h.releaseRequired && !h.releasedAt);
      const late = !onRack && isAcceptOverdue(h, m, Date.now());   // 2026-12-11 (owner, J3): ON HOLD time is not late
      return {
        id: `machine_waiting-${h.id}`, type: "machine_waiting",
        title: `${late ? "Late · " : ""}${onRack ? "On the rack for you" : "Waiting for you to accept"}: ${(m && m.bomKey) || h.bomKey || "Machine"}`,
        desc:  `${(m && m.serialNo) || h.serialNo ? `S/N ${(m && m.serialNo) || h.serialNo} · ` : ""}from ${h.fromDepartment || "—"} → ${h.toDepartment}`,
      };
    }),
    // 2026-12-14 (owner 11:57) — "Department called": every open Report Issue call to my
    // departments (assigned + headed); Admin / Super Admin see every department's calls.
    ...calledBellNotifications({ items: pendingHandoverItems, user: currentUser, settings, machines: safeMachines, users: allUsers, isStore: !!authCanDo("inward", "submit") }),   // 2026-12-31 (owner 17:21): who / when + Stores
    // 2026-12-14 17:58 (owner) — a part owed to a machine is in stock now: tell the department holding it (+ Admin).
    ...partArrivedBellNotifications({ items: pendingHandoverItems, pendingLog: safePending, machines: safeMachines, stockItems: allItemsForNotif, user: currentUser, settings }),
    // 2026-12-16 — a Stores-owed part is in stock again: tell whoever can Issue now (Outward → BOM), opens Pending Stock.
    ...partsArrivedIssueBell({ jobs: pendingHandoverItems, machines: safeMachines, items: safeItems, canIssue: !!authCanDo("outward", "bom") }),
    ...allItemsForNotif.filter((i) => i?.status === "critical").map((i) => ({
      id: stockAlertId("critical", i, bellNowMs), type: "critical",
      title: `Critical: ${i.name}`,
      desc:  `Only ${i.stock} ${i.unit} remaining — minimum is ${i.min} ${i.unit}`,
    })),
    ...allItemsForNotif.filter((i) => i?.status === "warning").map((i) => ({
      id: stockAlertId("warning", i, bellNowMs), type: "warning",
      title: `Low Stock: ${i.name}`,
      desc:  `${i.stock} ${i.unit} left, below minimum of ${i.min} ${i.unit}`,
    })),
    ...safePos.filter((p) => p?.status === "pending").map((p) => ({
      id: `approval-${p.id}`, type: "approval",
      title: `PO Approval Needed: ${p.id}`,
      desc:  `${p.vendor || ""} · ₹${(p.amount || 0).toLocaleString("en-IN")} · ${(p.lineItems || []).length} item(s)`,
    })),
    ...safeFollowUps.map((f) => ({
      id: followUpAlertId(f), type: "followup",
      title: `Follow-Up Due: ${f?.poId || ""}`,
      desc:  `${f?.vendor || ""} · Next: ${isoToDisplayDate(f?.nextFollowUp) || ""}`,
    })),
    ...(safePending.length > 0 ? [{
      id: pendingAlertId(safePending), type: "pending_alert",
      title: `${safePending.length} Pending Material${safePending.length > 1 ? "s" : ""} Awaiting`,
      desc:  `${[...new Set(safePending.map((p) => p?.bomKey).filter(Boolean))].slice(0, 3).join(", ")}${safePending.length > 3 ? "…" : ""}`,
    }] : []),
    // 2026-11-03 — for admins the bell lists the newest Ready machines first and
    // every one that is new since they last looked (Ready popup); staff keep
    // the original list.
    ...(readyAdmin ? (() => {
      const fresh = new Set(readyNew.map((r) => String(r.machine.id)));
      const rows = bellReady
        .map((m) => ({ m, t: readyAtOf(m) ?? 0 })).sort((a, b) => b.t - a.t);
      return rows.slice(0, Math.min(8, Math.max(3, fresh.size))).map(({ m }) => ({
        id: `machine_ready-${m.id}`, type: "machine_ready",
        title: `${fresh.has(String(m.id)) ? "New · " : ""}Machine Ready: ${m.bomKey || ""}`,
        desc:  `${m.bomLabel || ""}${m.serialNo ? " · S/N: " + m.serialNo : ""} · Ready ${m.completedDate || ""}${trialSignedBy(m) ? ` · Trial signed by ${trialSignedBy(m)}` : ""}`,
      }));
    })() : bellReady.slice(0, 3).map((m) => ({
      id: `machine_ready-${m.id}`, type: "machine_ready",
      title: `Machine Ready: ${m.bomKey || ""}`,
      desc:  `${m.bomLabel || ""}${m.serialNo ? " · S/N: " + m.serialNo : ""} · Ready ${m.completedDate || ""}`,
    }))),
  ];
  // 2026-12-06 (bell audit) — only notifications for pages this login may open;
  // the badge counts the same list. Dismissed ids are kept per user (localStorage).
  const visibleNotifs = visibleNotifications(notifications, canOpenPage);
  const activeNotifs  = activeNotifications(notifications, canOpenPage, dismissedIds);
  const bellUserId = currentUser?.id || null;
  // Off-day reminders stay dismissed per date (per user, across reloads).
  const dismissWorkDays = (ids) => {
    const wd = ids.filter((id) => String(id).startsWith("workday-"));
    if (wd.length) setWorkDayDismissed((prev) => writeWorkDayDismissed(workDayUid, [...prev, ...wd]));
  };
  const dismissNotif    = (id) => { dismissWorkDays([id]); setDismissedIds((prev) => { const next = new Set([...prev, id]); saveDismissed(bellUserId, next); return next; }); };
  const dismissAllNotifs = ()  => { const ids = visibleNotifs.map((n) => n.id); dismissWorkDays(ids); setDismissedIds((prev) => { const next = new Set([...prev, ...ids]); saveDismissed(bellUserId, next); return next; }); };
  // 2026-12-24 (watcher, PR #734): the bell panel loads on demand; while it loads, or if it cannot load (offline), this
  // plain list of the SAME alerts shows, so a tap on the badge never opens nothing.
  const bellFallback = <BellFallback notifications={visibleNotifs} dismissed={dismissedIds} onClose={() => setShowNotifs(false)} />;
  // Role-aware jump for the bell and search: never lands on a page the role can't open.
  const openPageIfAllowed = (id) => { if (canOpenPage(id)) setActivePage(id); };

  const logAudit = (entry) => { appendAuditWithUser(entry); };

  // 2026-12-06 (owner) — mark an off day (Tuesday / holiday) as a working day,
  // or back to off. Super Admin and Admin, instantly: saved through
  // save_org_setting('departmentHeads') (migration 072), which both may call;
  // local mode caches it in localStorage. Timers re-count at once because the
  // calendar follows `settings`.
  const handleSetWorkingDay = async (date, on, source = "settings") => {
    if (!canEditWorkDays(currentUser, authCanDo)) return { success: false, error: "Only Super Admin or Admin can change working days." };
    let heads;
    try { heads = setWorkingDay(settings, date, !!on); } catch (e) { return { success: false, error: e.message }; }
    const next = { ...settings, departmentHeads: heads };
    setSettings((prev) => ({ ...prev, departmentHeads: heads }));
    const res = await settle(saveSettingsKeys(next, [{ key: "departmentHeads", value: heads }]));
    if (!res.success) {
      setSettings((prev) => ({ ...prev, departmentHeads: settings.departmentHeads }));
      saveFailed("Working day", res.error);
      addToast("error", "Not saved", res.error || "Could not save the working day. Please retry.");
      return res;
    }
    logAudit({
      type: "work_day_override_set", module: "Machine Tracker",
      action: `${dayLabel(date)} marked as ${on ? "a working day" : "an off day"}`,
      ref: date,
      details: { date, working: !!on, source },
    });
    addToast("success", on ? "Working day" : "Off day", `${dayLabel(date)} is ${on ? "now a working day — timers count it" : "an off day again — timers skip it"}.`);
    return res;
  };

  // liveRechecked (internal): set only by the one recursive call below — at most ONE live re-check.
  const handleUpdateStock = async (category, code, rawDelta, eventType = null, liveRechecked = false) => {
    // 2026-12-05 (bug hunt) — a string qty ("5") made `stock + delta` a string
    // concat (10 + "5" = "105"); an empty/garbage input made it NaN and the
    // NaN reached the stock column and the RPC. Coerce once, refuse non-numbers.
    const delta = Number(rawDelta);
    if (!Number.isFinite(delta)) {
      flashStockError(`${code}: invalid quantity "${rawDelta}" — nothing was changed`);
      return { success: false, error: "invalid quantity" };
    }
    const dateStr = fmtDate(new Date());
    const event   = eventType || (delta > 0 ? "Restock" : "Usage");
    // 2026-12-05 (audit #11) — find the item by code even if the caller passed
    // a stale/wrong category; never crash on a missing category.
    const catOf = (src) => ((src[category] || []).some((i) => i.code === code)
      ? category
      : Object.keys(src).find((c) => Array.isArray(src[c]) && src[c].some((i) => i.code === code)) || category);
    const cur     = itemsRef.current || {};
    const cat     = catOf(cur);
    const before  = (cur[cat] || []).find((i) => i.code === code);
    // The real delta actually applied after the stock-floor clamp. A negative
    // over-issue (stock 5, delta -10) lands local stock at 0, so the applied
    // change is -5, not -10. 2026-12-05 (audit #12) — computed from the latest
    // items BEFORE setItems (not inside the updater, which React may run later
    // than the RPC below), so the RPC and the UI always use the same value.
    const beforeStock  = before ? (Number(before.stock) || 0) : 0;
    const clampedStock = before ? roundQty(Math.max(0, beforeStock + delta)) : null;
    const actualDelta  = before ? roundQty(clampedStock - beforeStock) : delta;
    // 2026-12-07 (data-safety C-8 / R-F1) — the clamp above uses the screen's stock. When it
    // would send LESS than asked (another device's inward not synced yet, or no stock), the
    // movement was silently shrunk (or a zero movement hit the RPC) while the outward row kept
    // the full qty. Re-read the live stock: enough → move the full qty; still short → refuse.
    if (needsLiveCheck({ supabase: isSupabaseEnabled(), hasItem: !!before, delta, beforeStock, rechecked: liveRechecked })) {
      const name = before.name || code;
      const plan = planAfterLiveRead(await fetchItemStock(code), delta);
      if (plan.action === "refuse") {
        flashStockError(`${name}: ${plan.error}`);
        if (plan.shortage) reconcileItems();   // show the database stock
        return { success: false, error: plan.error, shortage: !!plan.shortage, liveStock: plan.liveStock };
      }
      const live = { stock: plan.liveStock };
      // The database has enough: adopt its stock, then run the normal path for the FULL qty.
      const patch = (src) => {
        const c = catOf(src);
        return Array.isArray(src[c]) ? { ...src, [c]: src[c].map((i) => (i.code === code ? { ...i, stock: live.stock } : i)) } : src;
      };
      itemsRef.current = patch(itemsRef.current || {});
      setItems((prev) => patch(prev));
      return handleUpdateStock(category, code, rawDelta, eventType, true);   // never re-checks again
    }
    if (before) {
      itemsRef.current = { ...cur, [cat]: cur[cat].map((i) => (i.code === code ? { ...i, stock: clampedStock } : i)) };
    }
    // Optimistic local update (immediate UI)
    setItems((prev) => {
      const c = catOf(prev);
      if (!Array.isArray(prev[c])) return prev;
      return {
        ...prev,
        [c]: prev[c].map((i) => {
          if (i.code !== code) return i;
          const newStock = roundQty(Math.max(0, (Number(i.stock) || 0) + actualDelta));
          return {
            ...i,
            stock:   newStock,
            status:  recomputeStatus(newStock, i.min),
            trend:   [...(i.trend || []).slice(1), newStock],
            history: [{ date: dateStr, event, change: actualDelta, qty: newStock }, ...(i.history || [])],
          };
        }),
      };
    });
    // Persist to Supabase (no-op when local mode). Send the clamped actualDelta
    // so the DB matches the UI exactly.
    if (isSupabaseEnabled()) {
      const res = await updateStockAndHistory(category, code, actualDelta, event);
      if (!res.success) {
        saveFailed("Stock movement", res.error);
        flashStockError(`${before?.name || code}: ${res.error || "movement rejected"}`);
        reconcileItems();   // revert optimistic UI to DB truth
        return { success: false, error: res.error };
      }
    }
    // Only log when called as a standalone manual adjust (no eventType from a calling flow).
    // BOM/Inward/Outward/Receive flows pass an eventType and log their own audit entries.
    if (!eventType && before) {
      const newStock = roundQty(Math.max(0, beforeStock + delta));
      const applied  = roundQty(newStock - beforeStock);   // what really moved (stock floors at 0)
      logAudit({
        type: "stock_adjust", module: "Inventory",
        action: `Stock Adjusted: ${before.name} ${before.stock} → ${newStock} (${applied > 0 ? "+" : ""}${applied})`,
        ref: code, itemCode: code, itemName: before.name,
        qty: applied,
        oldValue: { stock: before.stock },
        newValue: { stock: newStock },
        details: { category, event },
      });
    }
    return { success: true };
  };

  // 2026-12-21 (migration 116, weak point 1) — the stock already moved IN the database, inside one
  // atomic save (Inward / BOM issue / Pending fulfil with a retry key). Show it on screen exactly as
  // handleUpdateStock's optimistic update would (stock, status, trend, item history line), but with
  // the stock the database answered. No database call and no audit row here: the calling flow
  // writes its own audit entry, as before.
  const applyServerStock = (category, code, rawDelta, eventType, afterStock) => {
    const delta = Number(rawDelta) || 0;
    const event = eventType || (delta > 0 ? "Restock" : "Usage");
    const dateStr = fmtDate(new Date());
    const server = Number(afterStock);
    const patch = (src) => {
      const c = ((src[category] || []).some((i) => i.code === code))
        ? category
        : Object.keys(src).find((k) => Array.isArray(src[k]) && src[k].some((i) => i.code === code));
      if (!c || !Array.isArray(src[c])) return src;
      return {
        ...src,
        [c]: src[c].map((i) => {
          if (i.code !== code) return i;
          const newStock = roundQty(Number.isFinite(server) ? Math.max(0, server) : Math.max(0, (Number(i.stock) || 0) + delta));
          return {
            ...i,
            stock:   newStock,
            status:  recomputeStatus(newStock, i.min),
            trend:   [...(i.trend || []).slice(1), newStock],
            history: [{ date: dateStr, event, change: delta, qty: newStock }, ...(i.history || [])],
          };
        }),
      };
    };
    itemsRef.current = patch(itemsRef.current || {});
    setItems((prev) => patch(prev));
  };

  // ── BOM / Outward handlers ──

  // ── Machine Tracker handlers ──

  // 2026-11-01 — issues and pending jobs are TRACKING, not gates. The Ready
  // hop used to be refused while any item was open (and the card showed a
  // disabled "Cannot be Ready" button); both are gone. An open item is
  // recorded, shown on the machine card, in Pending Jobs and in the reports,
  // and resolved when the work is done — it never stops a transfer, an
  // acceptance or a stage change. The Trial Certificate rule for READY and
  // every permission check are unchanged.


  // Adds a "materials fully issued" note to Machine Tracker when an issueId is cleared
  const notifyMachineComplete = (issueId, newLog) => {
    if (!issueId || newLog.some((p) => p.issueId === issueId)) return;
    const dateStr = fmtDate(new Date());
    // Find machines that need the note BEFORE setMachineLog so we can mirror to Supabase
    const targets = machineLog.filter((m) =>
      String(m.issueId) === String(issueId) &&
      !(m.history || []).some((h) => h.note === "All materials issued")
    );
    setMachineLog((prev) => prev.map((m) => {
      if (String(m.issueId) !== String(issueId)) return m;
      if ((m.history || []).some((h) => h.note === "All materials issued")) return m;
      return { ...m, history: [...(m.history || []), { stage: m.stage, date: dateStr, note: "All materials issued" }] };
    }));
    if (isSupabaseEnabled() && targets.length) {
      Promise.all(targets.map((m) => {
        const entry = { stage: m.stage, date: dateStr, note: "All materials issued" };
        return machineAppendHistory(m.id, { entries: [entry], fullHistory: [...(m.history || []), entry] });
      })).then((results) => {
        const failed = results.filter((r) => !r.success);
        if (failed.length) notSaved(`Machine history ("All materials issued", ${failed.length} machine${failed.length === 1 ? "" : "s"})`, failed.map((r) => r.error).filter(Boolean).join("; "));
      }).catch((e) => notSaved('Machine history ("All materials issued")', e?.message || String(e)));
    }
  };

  // ── Phase A — Department Workflow handlers ─────────────────────────────────


  // 2026-11-05 — finish a half-saved Accept found by findStuckAccepts (see the
  // effect next to transferringRef). Only for a user who may accept into that
  // department, only after a fresh read confirms the database is really in
  // that state, and at most once per hand-over until a failure re-arms it.
  repairStuckAcceptRef.current = ({ machine, handover }) => {
    if (!currentUser?.id || !canAcceptHandover(authCanDo, handover.toDepartment)) return;
    // 2026-12-06 (weak-wifi safety) — only the receiving department's devices
    // (or the user who accepted it) repair it; every other screen racing to do
    // the same caused the flicker.
    // 2026-12-07 — with the permission function, users the database treats as
    // unscoped (updateStage / configDept / release) repair too.
    if (!shouldAutoRepairStuckAccept(currentUser, handover, authCanDo)) return;
    const done = stuckRepairDoneRef.current;
    if (done.has(handover.id)) return;
    // 2026-12-06 (review #2) — never while this device is itself saving the
    // Accept ("Accept again" in flight); the same in-flight key also makes a
    // tap on Accept wait while the repair runs.
    const G = inFlightRef.current;
    if (G && G.has(`accept:${handover.id}`)) return;
    done.add(handover.id);
    const runRepair = async () => {
      // The database state decides, not this screen: only a hand-over that is
      // accepted AND still linked from the machine is repaired. Several
      // receiving-department devices may get here at once; the move itself is
      // a compare-and-set (promoteAcceptedMachine), so only one of them moves
      // the machine and logs it — the others see alreadyMoved and stay quiet.
      const [lock, fresh] = await Promise.all([fetchMachineLockState(machine.id), fetchHandoverById(handover.id)]);
      if (!lock || !fresh || fresh.status !== "accepted" || String(lock.pendingHandoverId) !== String(handover.id)) {
        rtMach(); rtHandovers();   // only the screen was stale
        return;
      }
      const dateStr = fmtDate(new Date());
      const nowIso  = new Date().toISOString();
      const historyEntry = acceptHistoryEntry(fresh, fresh.acceptedByName || "", " (finished after an earlier save failed)", dateStr, nowIso);
      const r = await promoteAcceptedMachine(fresh, machine, { historyEntry, dateStr, nowIso });
      if (!r.success) {
        saveFailed("Accept (repair)", r.error);
        setTimeout(() => done.delete(handover.id), 120000);
        return;
      }
      if (r.alreadyMoved) { rtHandovers(); return; }   // another device finished it
      logAudit({
        type: fresh.toDepartment === "Ready" ? "machine_completed" : "handover_accepted",
        module: "Machine",
        action: `Handover accepted (machine moved after an earlier failed save): ${fresh.bomKey}${fresh.serialNo ? ` [${fresh.serialNo}]` : ""}  ${fresh.fromDepartment} → ${fresh.toDepartment}`,
        ref: fresh.bomKey, serialNo: fresh.serialNo || "",
        details: { handoverId: fresh.id, machineId: fresh.machineId, from: fresh.fromDepartment, to: fresh.toDepartment, repaired: true },
      });
    };
    (G ? G.run(`accept:${handover.id}`, runRepair) : runRepair()).catch((e) => {
      saveFailed("Accept (repair)", (e && e.message) || String(e));
      setTimeout(() => done.delete(handover.id), 120000);
    });
  };

  const handleRegisterSignature = async (signatureSvg) => {
    if (!currentUser?.id) return { success: false, error: "Not authenticated" };
    if (!signatureSvg || !signatureSvg.trim()) return { success: false, error: "Please draw your signature." };
    const res = await settle(saveMySignature(currentUser.id, signatureSvg));
    if (!res.success) return res;
    logAudit({
      type: "signature_registered", module: "Users",
      action: `Signature ${res.replacement ? "replaced" : "registered"} for ${currentUser.username || currentUser.email || "user"}`,
      ref: String(currentUser.id),
      details: { replacement: !!res.replacement, length: signatureSvg.length },
    });
    return { success: true, signature: res.signature, replacement: res.replacement };
  };

  // ── WhatsApp alert helper ──────────────────────────────────────────────────
  // Fire-and-forget: failures are logged but never block the caller.
  // `recipients` is a comma-separated string of phone numbers (settings.waGroupNumbers)
  // or a single number. Each recipient gets an independent API call.
  const sendWhatsApp = (to, message, params) => waDispatch(settings, to, message, params);

  // ── Phase B — Pending-item resolution ─────────────────────────────────────

  // ── Phase B — Attachments ─────────────────────────────────────────────────

  const canDo = authCanDo;

  // Same defensive coercion as the notifications block above — this also runs
  // ABOVE the per-page boundary, so a malformed state cannot be allowed to
  // crash the render and unmount the tree.
  const allItemsFlat  = Object.values(safeItems)
                              .flatMap((list) => Array.isArray(list) ? list : []);
  const lowStockN     = allItemsFlat.filter((i) => i?.status === "critical" || i?.status === "warning").length;
  const pipelineBadge = lowStockN + safePos.filter((p) => !["received","rejected"].includes(p?.status)).length;

  // Folder-replace Phase C (docs/FOLDER-REPLACE.md §7, docs/SHELL-CONTEXT.md):
  // the ONE object every src/modules/<m>/handlers.js receives. Shorthand keys
  // only — the current render's state, setters, refs and shell API under
  // their App names, nothing computed here. Module handler factories are
  // called right below it, every render (no memo), so their closures see
  // the same values the in-App handlers saw before the move.
  const shellRegistry = {};
  const call = makeShellCall(shellRegistry);
  const shell = {
    logAudit, canDo, currentUser, settings, goToPage, flashSaveError, flashStockError, notSaved,
    handleUpdateStock, handleRegisterSignature, handleSaveSettings, inFlightRef, rackSlotReservationRef,
    allUsers, checklistTemplates, setAllUsers, setAttachments, setChecklistResponses, setChecklistTemplates,
    setDeptRatings, setHandovers, setMachineLog, setOutwardLog, setPendingHandoverItems, setSettings,
    followUps, items, notifyMachineComplete, pendingLog, pos, receivingRef, reconcileItems, setFollowUps,
    setInwardLog, setItems, setPendingLog, setPos, setVendorList, vendorList,
    setArchivedItems,
    bomDefs, call, machineLog, setBomDefs,
    authCanDo, handovers, outwardLog, saveFailed,
    issuePendingRef, pendingHandoverItems, receivePartRef, sendWhatsApp,
    attachments, releaseBusyRef, rtMach, setBomOpenRequest, stuckRepairDoneRef, transferringRef,
    undoneEntryMap,
    applyServerStock,
  };
  const { handleSaveModules, handleAdminCleanupDone, handleCreateChecklistTemplate, handleUpdateChecklistTemplate, handleDeleteChecklistTemplate, handleSaveUserDepartments } = createSettingsHandlers(shell);
  const { handleCreatePO, handleUpdatePO, handleReceivePO, handleDeletePO, handleReverseReceive, handleConfirmOrder, handleFollowUpDone } = createOrderPipelineHandlers(shell);
  // IDEA-1 (2026-12-11): one summary audit row after "Create draft POs for low stock". Each draft itself went
  // through handleCreatePO (its own po_created row); this only records the batch. Type fixed here.
  const handleLowStockDraftsDone = (entry) => {
    if (!canDo("pipeline", "create") || !entry) return;
    logAudit({ ...entry, type: "po_low_stock_drafts", module: "Purchase" });
  };
  const { handleAddVendor, handleEditVendor, handleDeleteVendor, handleRestoreVendor, handleBulkAddVendors } = createVendorsHandlers(shell);
  const { handleAddOutward, raiseNotIssuedJobs, handleCreateMachine, handleAbortMachineCreate, handleRemoveRackMachine, handleAddOutwardAtomic } = createOutwardHandlers(shell);
  const { handleClearPending, handleFulfillPending, handleFulfillGroup } = createPendingStockHandlers(shell);
  const { handleAddInward, handleInwardComplete, handleUndoStockEntry, handleInwardSave } = createInwardHandlers(shell);
  const canUndoStockEntries = isAdminUser(currentUser) && canDo("inventory", "adjust");
  const { handleCreateItemRow, handleUpdateItemRow, handleDeleteItemRow, handleRestoreItemRow, handleSetItemDefaultRate, handleBulkAddItems, handleInventoryCorrection } = createItemMasterHandlers(shell);
  const { handleUpdateBOM, handleCreateBOM, handleDuplicateBOM, computeBOMDeletionInfo, handleDeleteBOM, handleRestoreBOM, handleRenameBOM, handleSaveBomChecklist } = createBomHandlers(shell);
  const { handleSaveBomTrialTemplate, handleSetBomTrialLinks } = createBomTrialTemplateHandlers(shell);
  const { handleRaisePendingItem, handleResolvePendingItem, handleReceivePendingItem, handleIssuePendingPart } = createPendingJobsHandlers(shell);
  const { handleUpdateTrialCertificate, handleSaveTrialVideo, handleSkipTrialVideo } = createTrialCertificateHandlers(shell);   // 2026-12-14: + trial video (owner 17:56)
  const { handleJoinTrialGroup, handleLeaveTrialGroup } = createTrialGroupHandlers(shell);
  const trialGroupApi = { onJoin: handleJoinTrialGroup, onLeave: handleLeaveTrialGroup, currentUser, canDo };
  const { handleJoinMachines, handleLeaveMachineGroup, handleAutoJoinPaired } = createMachineJoinHandlers(shell, { join: handleJoinTrialGroup, leave: handleLeaveTrialGroup });   // 2026-12-21 (migration 115)
  Object.assign(trialGroupApi, { onJoinAny: handleJoinMachines, onLeaveAny: handleLeaveMachineGroup, bomDefs });
  const { handleSetBomJoinPair } = createBomJoinPairHandlers(shell);
  const { handleDispatchMachine, handleUndoDispatch } = createDispatchHandlers(shell);
  const dispatchApi = { onDispatch: handleDispatchMachine, onUndo: handleUndoDispatch, currentUser, canDo, settings };
  const { handleUpdateMachineStage, handleStartProduction, handleReserveRackSlot, handleFillRack, handleAssignRackSlot, handleFinishTransfer, acceptHistoryEntry, promoteAcceptedMachine, handleAcceptHandover, handleSubmitDuringWorkChecklist, handlePullBackHandover, handleSetMachineHold, handleDeleteMachine, handleReleaseHandover, handleTakeFromRack, handleUploadAttachment, handleDeleteAttachment, handleOverrideRating, repairCancelledHandoverLink } = createMachineTrackerHandlers(shell);
  const { handleCorrectCriticalSerial, handleAddCriticalSerial, handleChangeMachineSerial } = createSerialCorrectionHandler(shell);   // 2026-12-10 (owner 14:35 IST) Super Admin; 2026-12-14 11:49 IST Admin too + add a missing serial + main machine serial; DB: 084 / 103
  repairStuckCancelRef.current = repairCancelledHandoverLink;   // 2026-12-07 guard (finding 3), run by the stuck-repair effect
  Object.assign(shellRegistry, { "inventory.removeRackMachine": handleRemoveRackMachine, "inventory.addOutward": handleAddOutward });

  // One set of props for BOM Outward, used by the Outward page and by the BOM
  // section embedded at the top of Machine Tracker — so both issue through
  // the same component, data and handlers, never a second copy.
  // 2026-11-04 (fix/harden-2) — double-submit protection. A second tap on the
  // SAME record while its first write is still running gets
  // { success:false, busy:true, error:"Already saving — please wait a moment." }
  // instead of a second write. Keys name the record, so different machines /
  // jobs never block each other, and the key frees as soon as the first call
  // settles (success or failure), so a real retry still works.
  const G = inFlightRef.current;
  const guarded = {
    acceptHandover:    G.guard((a) => `accept:${a?.handoverId}`, handleAcceptHandover),
    pullBackHandover:  G.guard((a) => `pullback:${a?.handoverId}`, handlePullBackHandover),
    takeFromRack:      G.guard((id) => `take:${id}`, handleTakeFromRack),   // 2027-01-01 (owner 09:43, migration 119)
    setMachineHold:    G.guard((a) => `hold:${a?.machineId}`, handleSetMachineHold),
    deleteMachine:     G.guard((a) => `delete-machine:${a?.machineId}`, handleDeleteMachine),
    removeRackMachine: G.guard((id) => `rack-remove:${id}`, handleRemoveRackMachine),
    saveTrialTemplate: G.guard((k) => `bom-trial-template:${k}`, handleSaveBomTrialTemplate),   // 2026-12-14 (owner 14:07): migration 105
    setTrialLinks:     G.guard((k) => `bom-trial-links:${k}`, handleSetBomTrialLinks),
    setBomJoinPair:    G.guard((k) => `bom-join-pair:${k}`, handleSetBomJoinPair),   // 2026-12-21: migration 115
    updateStage:       G.guard((id) => `stage:${id}`, handleUpdateMachineStage),
    resolvePending:    G.guard((id) => `resolve:${id}`, handleResolvePendingItem),
    raisePending:      G.guard((a) => `raise:${a?.machineId}:${a?.assignedDepartment}:${a?.itemCode || ""}:${String(a?.description || "").trim()}`, handleRaisePendingItem),
    duringWorkCheck:   G.guard((a) => `checklist:${a?.machine?.id}:${a?.template?.id}:${a?.stage || "during_work"}`, handleSubmitDuringWorkChecklist),
    uploadAttachment:  G.guard((a) => `attach:${a?.machineId}:${a?.file?.name}:${a?.file?.size}:${a?.file?.lastModified}`, handleUploadAttachment),
    deleteAttachment:  G.guard((id) => `attach-del:${id}`, handleDeleteAttachment),
    overrideRating:    G.guard((id) => `rating:${id}`, handleOverrideRating),
    // Rows saved in local mode (and new rows before Postgres answers) have no
    // id yet — fall back to the row's natural key so two different rows never
    // share "fulfill:undefined" and block each other.
    fulfillPending:    G.guard((e) => `fulfill:${e?.id ?? `${e?.issueId ?? ""}:${e?.code}:${e?.bomKey}:${e?.date}`}`, handleFulfillPending),
    deleteItemRow:     G.guard((cat, code) => `item-del:${cat}:${code}`, handleDeleteItemRow),
    deleteVendor:      G.guard((id) => `vendor-del:${id}`, handleDeleteVendor),
    deleteBOM:         G.guard((key) => `bom-del:${key}`, handleDeleteBOM),
    restoreBOM:        G.guard((key) => `bom-restore:${key}`, handleRestoreBOM),
    restoreItemRow:    G.guard((row) => `item-restore:${row?.item?.code}`, handleRestoreItemRow),
    restoreVendor:     G.guard((v) => `vendor-restore:${v?.id}`, handleRestoreVendor),
    // Hardening H3 (2026-12-09) — Settings pages only; the bell and Machine Tracker keep the plain handler.
    setWorkingDay:     G.guard((date) => `workday:${date}`, handleSetWorkingDay),
    registerSignature: G.guard(() => "signature-save", handleRegisterSignature),
  };
  const outwardPageProps = {
    items, handleUpdateStock,
    // 2026-10-31 — BOM cost panel: received-PO rates + authorized rate entry.
    pos, canSetRate: canDo("inventory", "edit"), onSetItemRate: handleSetItemDefaultRate,
    // 2026-10-31 fixed racks — free slot on a BOM's own rack; Fill requests.
    rackFreeSlotsFor: (k) => freeSlotsFor(k, rackViewLog(machineLog, handovers), new Set((handovers || []).filter((h) => h && h.status === "pending" && h.releaseRequired && !h.releasedAt).map((h) => String(h.machineId)))),
    rackFreeSlotFor: (k) => firstFreeSlot(k, rackViewLog(machineLog, handovers), new Set((handovers || []).filter((h) => h && h.status === "pending" && h.releaseRequired && !h.releasedAt).map((h) => String(h.machineId))), rackSlotReservationRef.current && rackSlotReservationRef.current.bomKey === k ? rackSlotReservationRef.current.slotId : null),
    bomOpenRequest,
    bomDefs, onUpdateBOM: handleUpdateBOM,
    // 2026-12-11 (audit 07-6) — one Manual Outward draft per signed-in user.
    userKey: currentUser?.id || "",
    onCreateBOM: handleCreateBOM, onRenameBOM: handleRenameBOM,
    outwardLog, onAddOutward: handleAddOutward, onAddOutwardAtomic: handleAddOutwardAtomic, onRaiseNotIssued: raiseNotIssuedJobs,
    onUndoEntry: canUndoStockEntries ? handleUndoStockEntry : null, undoneEntryMap,
    pendingLog, onClearPending: handleClearPending,
    onCreateMachine: handleCreateMachine, onAbortMachine: handleAbortMachineCreate, machineLog, canDo,
    onRemoveRackMachine: guarded.removeRackMachine,
    onDuplicateBOM: handleDuplicateBOM,
    onDeleteBOM: guarded.deleteBOM,
    onRestoreBOM: guarded.restoreBOM,
    computeBOMDeletionInfo,
    settings,
    checklistTemplates,
    onCreateChecklistTemplate: handleCreateChecklistTemplate,
    onUpdateChecklistTemplate: handleUpdateChecklistTemplate,
    onDeleteChecklistTemplate: handleDeleteChecklistTemplate,
    onSaveBomChecklist: handleSaveBomChecklist,
    onSaveTrialTemplate: guarded.saveTrialTemplate, onSetTrialLinks: guarded.setTrialLinks,   // 2026-12-14 (owner 14:07): migration 105
    onSetJoinPair: guarded.setBomJoinPair,   // 2026-12-21 (owner 12-18 19:08): "Always joins with BOM", migration 115
    onNavigate: setActivePage,
    onStockIssueFailed: (bomKey, failures) =>
      flashSaveError(`Issue ${bomKey}`,
        `${failures.length} line${failures.length === 1 ? "" : "s"} did not leave stores — ${failures.join("; ")}`),
  };

  const pages = {
    dashboard: <DashboardPage items={items} pos={pos} vendorList={vendorList} machineLog={machineLog} pendingLog={pendingLog} followUps={followUps} handovers={handovers} pendingHandoverItems={pendingHandoverItems} onNavigate={goToPage} settings={settings} canView={canOpenPage} bomDefs={bomDefs} dataHealth={dataHealth} ownerBriefUid={readyAdmin ? (readyUid || "anon") : null}
                 onOpenMachines={(filter) => { goToPage("machines"); setMtFilterReq({ filter, n: Date.now() }); }} />,
    inventory: <InventoryPage items={items} setItems={setItems} handleUpdateStock={handleUpdateStock}
                              pos={pos} inwardLog={inwardLog} outwardLog={outwardLog}
                              pendingLog={pendingLog} bomDefs={bomDefs} machineLog={machineLog}
                              onLogAudit={logAudit} canDo={canDo} vendorList={vendorList} settings={settings}
                              onCreateItem={handleCreateItemRow} onUpdateItem={handleUpdateItemRow} onDeleteItem={guarded.deleteItemRow}
                              onDeleteBOM={guarded.deleteBOM}
                              archivedItems={archivedItems} onRestoreItem={guarded.restoreItemRow}
                              onBulkAddItems={handleBulkAddItems}
                              currentUser={currentUser} setArchivedItems={setArchivedItems}
                              canClearDemoData={isAdminUser(currentUser)}
                              onCorrectStock={currentUser?.role === "super_admin" && canDo("inventory","adjust") ? handleInventoryCorrection : null} />,
    inward:    <InwardPage    items={items} handleUpdateStock={handleUpdateStock} vendorList={vendorList} onInwardComplete={handleInwardComplete} onAddInward={handleAddInward} onInwardSave={handleInwardSave} appInwardLog={inwardLog} canDo={canDo} userKey={currentUser?.id || ""}
                              onUndoEntry={canUndoStockEntries ? handleUndoStockEntry : null} undoneEntryMap={undoneEntryMap} />,
    outward:   <OutwardPage {...outwardPageProps} />,
    pending:   <PendingPage   pendingLog={pendingLog} items={items} bomDefs={bomDefs} pos={pos}
                              machineLog={machineLog}
                              onFulfillPending={guarded.fulfillPending}
                              onFulfillGroup={handleFulfillGroup}
                              handleUpdateStock={handleUpdateStock}
                              onClearPending={handleClearPending}
                              outwardLog={outwardLog}
                              onNavigate={goToPage} canDo={canDo}
                              pendingJobs={pendingHandoverItems} onIssuePendingPart={handleIssuePendingPart} onReceivePendingItem={handleReceivePendingItem} allUsers={allUsers} />,
    pipeline:  <OrderPipelinePage
                              items={items} pos={pos} vendorList={vendorList} followUps={followUps}
                              onUpdatePO={handleUpdatePO} onCreatePO={handleCreatePO}
                              onReceivePO={handleReceivePO} onConfirmOrder={handleConfirmOrder}
                              onFollowUpDone={handleFollowUpDone} onDeletePO={handleDeletePO}
                              pendingLog={pendingLog} onFulfillPending={guarded.fulfillPending}
                              handleUpdateStock={handleUpdateStock} inwardLog={inwardLog} canDo={canDo}
                              settings={settings}
                              isSuperAdmin={currentUser?.role === "super_admin"}
                              onReverseReceive={handleReverseReceive}
                              onSetItemDefaultRate={canDo("inventory", "edit") ? handleSetItemDefaultRate : undefined}
                              onLowStockDraftsDone={handleLowStockDraftsDone} />,
    machines:  <MachinePage   machineLog={machineLog} checklistResponses={checklistResponses} filterRequest={mtFilterReq} dataReady={dataReady} outwardLog={outwardLog} onUpdateTrialCertificate={handleUpdateTrialCertificate} onSaveTrialVideo={handleSaveTrialVideo} onSkipTrialVideo={handleSkipTrialVideo} trialGroupApi={trialGroupApi} dispatchApi={dispatchApi} canView={canView} onUpdateStage={guarded.updateStage} onNavigate={goToPage} canDo={canDo}
                              items={items}
                              /* 2026-10-30 — BOM Outward, embedded at the top. Shown
                                 only to roles that may issue a BOM, same as Outward.
                                 2027-01-02 (owner 13:32, dead buttons): a role that may issue a BOM but has no
                                 Outward PAGE (department head "Production", Production Head) had an enabled
                                 "+ Fill Rack" that did nothing — the fill opens this section and it was not
                                 there. The issue right (outward.bom) decides, not the page. */
                              bomSection={canDo("outward", "bom") ? <OutwardPage {...outwardPageProps} embedded /> : null}
                              pendingLog={pendingLog}
                              bomDefs={bomDefs} onStartProduction={handleStartProduction}
                              onRemoveRackMachine={guarded.removeRackMachine}
                              onUpdateBOM={handleUpdateBOM}
                              handovers={handovers} settings={settings}
                              onFinishTransfer={handleFinishTransfer}
                              onAcceptHandover={guarded.acceptHandover}
                              onRegisterSignature={handleRegisterSignature}
                              currentUser={currentUser}
                              /* Phase B props */
                              checklistTemplates={checklistTemplates}
                              auditLog={auditLog}
                              pendingHandoverItems={pendingHandoverItems}
                              attachments={attachments}
                              deptRatings={deptRatings}
                              onUploadAttachment={guarded.uploadAttachment}
                              onDeleteAttachment={guarded.deleteAttachment}
                              onResolvePendingItem={guarded.resolvePending}
                              onReceivePendingItem={handleReceivePendingItem}
                              onIssuePendingPart={handleIssuePendingPart}
                              onPullBackHandover={guarded.pullBackHandover}
                              onDeleteMachine={guarded.deleteMachine} onSetMachineHold={guarded.setMachineHold}
                              onCorrectCriticalSerial={handleCorrectCriticalSerial} onAddCriticalSerial={handleAddCriticalSerial} onChangeMachineSerial={handleChangeMachineSerial}
                              /* Phase 1 — raise a fault mid-work */
                              onRaisePendingItem={guarded.raisePending}
                              /* Migration 036 — release a machine off the rack */
                              onReleaseHandover={handleReleaseHandover}
                              /* 2027-01-01 (owner 09:43, migration 119) — the receiving department takes its machine off the rack */
                              onTakeFromRack={guarded.takeFromRack}
                              onAssignRackSlot={handleAssignRackSlot}
                              onReserveRackSlot={handleReserveRackSlot}
                              onFillRack={handleFillRack}
                              /* Migration 028 */
                              onSubmitDuringWorkChecklist={guarded.duringWorkCheck}
                              /* Migration 029 */
                              allUsers={allUsers} />,
    vendors:   <VendorsPage   vendorList={vendorList} pos={pos} items={items}
                              onAddVendor={handleAddVendor} onEditVendor={handleEditVendor}
                              onDeleteVendor={guarded.deleteVendor} onRestoreVendor={guarded.restoreVendor} onBulkAddVendors={handleBulkAddVendors} canDo={canDo} />,
    analytics: <AnalyticsPage items={items} pos={pos} vendorList={vendorList} settings={settings} />,
    ai:        <AIPage items={items} pos={pos} vendorList={vendorList} bomDefs={bomDefs} machineLog={machineLog} pendingLog={pendingLog} settings={settings} />,
    whatsapp:  <WhatsAppPage settings={settings} onSave={handleSaveSettings} canDo={canDo} />,
    history:   <HistoryPage auditLog={auditLog} pos={pos} inwardLog={inwardLog} outwardLog={outwardLog} pendingLog={pendingLog} machineLog={machineLog} items={items} vendorList={vendorList} bomDefs={bomDefs} settings={settings} />,
    reports:   <ReportCenterPage
                              allUsers={allUsers}
                              machineLog={machineLog} handovers={handovers}
                              pendingHandoverItems={pendingHandoverItems}
                              deptRatings={deptRatings} attachments={attachments}
                              checklistResponses={checklistResponses}
                              bomDefs={bomDefs} settings={settings}
                              outwardLog={outwardLog} inwardLog={inwardLog} pos={pos} items={items}
                              auditLog={auditLog}
                              focusMachine={reportFocus}
                              canDo={canDo} currentUser={currentUser} />,
    settings:  <SettingsPage settings={settings} onSave={handleSaveSettings} isSuperAdmin={currentUser?.role === "super_admin"} canDo={canDo} onRegisterSignature={guarded.registerSignature} currentUser={currentUser}
                              dataHealth={dataHealth} onNavigate={goToPage} canView={canOpenPage}
                              moduleOn={moduleOn} onSaveModules={handleSaveModules}
                              machineLog={machineLog} onAdminCleanup={handleAdminCleanupDone}
                              checklistTemplates={checklistTemplates}
                              onCreateChecklistTemplate={handleCreateChecklistTemplate}
                              onUpdateChecklistTemplate={handleUpdateChecklistTemplate}
                              onDeleteChecklistTemplate={handleDeleteChecklistTemplate}
                              allUsers={allUsers}
                              onSetWorkingDay={guarded.setWorkingDay}
                              onSaveUserDepartments={handleSaveUserDepartments} />,
    machines_settings: <SettingsPage settings={settings} onSave={handleSaveSettings} isSuperAdmin={currentUser?.role === "super_admin"} canDo={canDo} onRegisterSignature={guarded.registerSignature} currentUser={currentUser}
                              machineLog={machineLog} onAdminCleanup={handleAdminCleanupDone}
                              checklistTemplates={checklistTemplates}
                              onCreateChecklistTemplate={handleCreateChecklistTemplate}
                              onUpdateChecklistTemplate={handleUpdateChecklistTemplate}
                              onDeleteChecklistTemplate={handleDeleteChecklistTemplate}
                              allUsers={allUsers}
                              onSetWorkingDay={guarded.setWorkingDay}
                              onSaveUserDepartments={handleSaveUserDepartments}
                              initialTab="department"
                              restrictTabs={["department","checklists","employees"]}
                              pageTitle="Machine Tracker Settings" />,
    users:     <UserManagementPage canDo={canDo} />,
    roles:     <RoleManagementPage canDo={canDo} />,
    audit:     <AuditHistoryPage />,
  };

  return (
    <MobileNavContext.Provider value={openMobileNav}>
    <div className={`app-shell${navItems.filter((item) => canOpenPage(item.id)).length > 1 ? "" : " app-shell-no-tabbar"} flex h-screen overflow-hidden`}
         style={{ background: "var(--surface-base)", color: "var(--text)", fontFamily: "'Inter', system-ui, -apple-system, sans-serif", fontFeatureSettings: '"cv02","cv03","cv04","cv11"' }}>

      {/* Sidebar in its own boundary — historically the blast site (UserProfileMenu
          dereferenced currentUser.fullName, which is nullable in Supabase, blanking
          the entire app post-login). Even with that bug fixed, isolating the shell
          here means any future sidebar-side crash leaves the page area usable. */}
      {/* Backdrop for the mobile drawer. Only exists below md, only when open. */}
      {mobileNavOpen && (
        <div className="nav-backdrop no-print" onClick={() => setMobileNavOpen(false)} aria-hidden="true" />
      )}

      <PairedAutoJoin machineLog={machineLog} bomDefs={bomDefs} onAutoJoin={handleAutoJoinPaired} enabled={!!currentUser?.id} />{/* 2026-12-21: paired-BOM machines with the same serial join by themselves */}
      <PageErrorBoundary pageId="sidebar" buildTag={APP_BUILD}>
        <Sidebar
          activePage={activePage}
          setActivePage={(p) => { setActivePage(p); setMobileNavOpen(false); }}
          collapsed={collapsed} setCollapsed={setCollapsed}
          mobileOpen={mobileNavOpen}
          onMobileClose={() => setMobileNavOpen(false)}
          badges={{ pending: pendingLog.length, pipeline: pipelineBadge, machines: machineLog.filter((m) => m && m.status !== "completed" && m.stage !== "BOM Issued").length, whatsapp: waUnread }}
          canView={canOpenPage}
          onSearchOpen={() => setShowSearch(true)}
          onNotifsOpen={() => setShowNotifs((v) => !v)}
          notifCount={activeNotifs.length}
          settings={settings}
          workDeptSwitch={workDept && { depts: workDepts, value: workDept, handovers, onPick: (d) => { setWorkDeptPick({ uid: authUser?.id, dept: workDeptMemory(authUser?.id, d) }); setMobileNavOpen(false); } }}
        />
      </PageErrorBoundary>

      {/* Page render guarded by its own boundary. A render error in any page now
          surfaces a recoverable fallback (Try again / Go to Dashboard / Reload)
          instead of unmounting the React tree → blank screen. The boundary
          auto-resets when activePage changes, so navigating away clears it. */}
      {/* The page area is the app's one <main> landmark, so screen readers can
          jump straight to it. display:contents keeps the page root a direct
          flex child of .app-shell (index.css / world-ui.css size and animate
          it as such; those selectors also accept .app-shell > main > .flex-1). */}
      {/* fix/idle-logout-1231 — the login is being reconnected: saves wait for it (sessionGate.js). */}
      {sessionReconnecting && (
        <div role="status" aria-live="polite" data-testid="session-reconnecting"
          style={{ position: "fixed", top: 0, left: 0, right: 0, zIndex: 100000, padding: "8px 12px", background: "#FEF3C7", color: "#78350F", borderBottom: "1px solid #F59E0B", fontWeight: 600, fontSize: 14, textAlign: "center" }}>
          {"Reconnecting… your work is safe — don't close this page"}
        </div>
      )}
      <main id="main-content" className="contents" data-page={activePage}>
      <PageErrorBoundary
        pageId={activePage}
        buildTag={APP_BUILD}
        onNavigateHome={() => setActivePage("dashboard")}
      >
        {canOpenPage(activePage)
          ? <React.Suspense fallback={<div className="flex-1 p-6" data-page-loading role="status" aria-label="Loading page"><PageSkeleton /></div>}>{pages[activePage] || <DashboardPage />}</React.Suspense>
          : <>
              <Topbar title="Access Denied" />
              <AccessDeniedPage onNavigateHome={() => {
                const first = navItems.find((item) => canOpenPage(item.id));
                setActivePage(first ? first.id : "dashboard");
              }} />
            </>
        }
      </PageErrorBoundary>
      </main>

      {/* ── Global overlays ── */}
      {showSearch && (
        <SafeBoundary name="global-search" label="search" overlay onClose={() => setShowSearch(false)}>
        <React.Suspense fallback={null}>
        <GlobalSearch
          items={items} pos={pos} vendorList={vendorList} machineLog={machineLog}
          canOpen={canOpenPage} currency={settings?.currency}
          canSeePartSerials={!!canDo("machines", "configDept")}
          outwardLog={outwardLog} auditLog={auditLog} pendingItems={pendingHandoverItems} allUsers={allUsers}
          onOpenMachineReport={(id) => {
            if (canOpenPage("reports")) { setReportFocus({ id, at: Date.now() }); setActivePage("reports"); }
            else openPageIfAllowed("machines");
            setMobileNavOpen(false);
          }}
          onClose={() => setShowSearch(false)}
          onNavigate={(page) => { openPageIfAllowed(page); setMobileNavOpen(false); }}
        />
        </React.Suspense>
        </SafeBoundary>
      )}
      {showNotifs && (
        <SafeBoundary name="notifications" label="notifications" overlay onClose={() => setShowNotifs(false)}>
        <React.Suspense fallback={bellFallback}>
        <NotificationPanel fallback={bellFallback}
          notifications={visibleNotifs}
          dismissed={dismissedIds}
          onClose={() => setShowNotifs(false)}
          onNavigate={(page) => { openPageIfAllowed(page); setShowNotifs(false); setMobileNavOpen(false); }}
          onDismiss={dismissNotif}
          onDismissAll={dismissAllNotifs}
        />
        </React.Suspense>
        </SafeBoundary>
      )}

      {workDaySheet && (
        <SafeBoundary name="work-day-sheet" label="working day" overlay onClose={() => setWorkDaySheet(null)}>
        <React.Suspense fallback={null}><WorkDaySheet reminder={workDaySheet}
          onClose={() => setWorkDaySheet(null)}
          onMakeWorking={async () => { const r = workDaySheet; const res = await handleSetWorkingDay(r.date, true, `bell-${r.kind}`); if (res.success) { dismissNotif(reminderId(r)); setWorkDaySheet(null); } }}
          onKeepOff={() => { dismissNotif(reminderId(workDaySheet)); setWorkDaySheet(null); }} /></React.Suspense>
        </SafeBoundary>
      )}

      {/* ── 2026-11-03 — Admin Ready popup (Dashboard / Machine Tracker) ── */}
      {readyAdmin && readyPopupItems.length > 0 && (activePage === "dashboard" || activePage === "machines") && (
        <SafeBoundary name="ready-popup" label="ready machines popup" overlay onClose={markReadySeen}>
        <React.Suspense fallback={null}>
        <ReadyMachinesPopup
          items={readyPopupItems}
          bomDefs={bomDefs}
          onOk={markReadySeen}
          onView={() => {
            markReadySeen();
            setActivePage("machines");
            setMtFilterReq({ filter: "completed", n: Date.now() });   // 2026-12-23 (owner 18:22, fix 4): the popup is admin-only (rule 45) and an admin's Ready list is the whole factory (MachinePage fix 8)
          }}
        />
        </React.Suspense>
        </SafeBoundary>
      )}

      {/* ── 2026-06-05i — Keyboard shortcuts cheatsheet (press ? to open) ── */}
      {showShortcuts && (
        <div className="modal-backdrop fixed inset-0 z-[150] flex items-center justify-center p-4"
             style={{ background: "rgba(17,24,39,0.45)", backdropFilter: "blur(12px)" }}
             onClick={(e) => e.target === e.currentTarget && setShowShortcuts(false)}>
          <div className="w-full max-w-2xl rounded-2xl overflow-hidden"
               style={{ background: "var(--surface-elevated)", border: "1px solid rgba(38, 64, 176,0.4)", boxShadow: "0 40px 80px rgba(17,24,39,0.22)" }}>
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between"
                 style={{ background: "linear-gradient(90deg,rgba(46, 80, 214,0.10),rgba(38, 64, 176,0.05))" }}>
              <div>
                <div className="text-sm font-black text-slate-900">⌨ Keyboard Shortcuts</div>
                <div className="text-[10px] text-slate-500 mt-0.5">Press <kbd className="px-1 py-0.5 text-[9px] font-mono rounded bg-slate-100 border border-slate-200">Esc</kbd> to close</div>
              </div>
              <button onClick={() => setShowShortcuts(false)} aria-label="Close keyboard shortcuts" className="text-slate-500 hover:text-slate-900 transition-colors text-lg leading-none">✕</button>
            </div>
            <div className="px-5 py-4 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-4 text-[11px]">
              <div>
                <div className="text-[10px] font-black text-blue-600 uppercase tracking-wider mb-2">Navigation</div>
                {[
                  ["Alt", "H", "Dashboard"],
                  ["Alt", "I", "Item Master"],
                  ["Alt", "N", "Inward"],
                  ["Alt", "O", "Outward"],
                  ["Alt", "P", "Pending Stock"],
                  ["Alt", "M", "Machine Tracker"],
                  ["Alt", "V", "Vendors"],
                ].map(([m, k, label]) => (
                  <div key={k} className="flex items-center justify-between py-1 border-b border-slate-200 last:border-0">
                    <span className="text-slate-500">{label}</span>
                    <span className="flex items-center gap-1">
                      <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 border border-slate-200 text-slate-700">{m}</kbd>
                      <span className="text-slate-600">+</span>
                      <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 border border-slate-200 text-slate-700">{k}</kbd>
                    </span>
                  </div>
                ))}
              </div>
              <div>
                <div className="text-[10px] font-black text-purple-600 uppercase tracking-wider mb-2">Global</div>
                {[
                  [["Ctrl", "K"], "Global search (works in forms)"],
                  [["?"],         "This shortcut sheet"],
                  [["Esc"],       "Close overlay / modal / drawer"],
                  [["Enter"],     "Submit form / confirm action"],
                  [["Tab"],       "Next field"],
                  [["Shift", "Tab"], "Previous field"],
                ].map(([keys, label], i) => (
                  <div key={i} className="flex items-center justify-between py-1 border-b border-slate-200 last:border-0">
                    <span className="text-slate-500">{label}</span>
                    <span className="flex items-center gap-1">
                      {keys.map((k, j) => (
                        <span key={k} className="flex items-center gap-1">
                          {j > 0 && <span className="text-slate-600">+</span>}
                          <kbd className="px-1.5 py-0.5 text-[10px] font-mono rounded bg-slate-100 border border-slate-200 text-slate-700">{k}</kbd>
                        </span>
                      ))}
                    </span>
                  </div>
                ))}
              </div>
            </div>
            <div className="px-5 py-3 text-[10px] text-slate-500 border-t border-slate-200"
                 style={{ background: "#f8f9fb" }}>
              <strong className="text-slate-400">Tip:</strong> Alt-combos are ignored while you're typing in a text field, so they don't fight in-form shortcuts. Modals support <kbd className="px-1 py-0.5 text-[9px] font-mono rounded bg-slate-50 border border-slate-200">Esc</kbd> to cancel and <kbd className="px-1 py-0.5 text-[9px] font-mono rounded bg-slate-50 border border-slate-200">Enter</kbd> on the primary action.
            </div>
          </div>
        </div>
      )}

      {/* Supabase misconfiguration banner — deployed build without DB env vars shows this
          instead of silently falling back to empty/demo data. */}
      {/* Pinned to the BOTTOM, not the top. At top-0 with z-[200] and no body
          offset it covered the Topbar, and on a phone that means it covered the
          hamburger — the banner warning you the database is missing also made it
          impossible to navigate away from the screen. pointer-events are off so
          it can never swallow a tap meant for what is underneath. */}
      {!SUPA && (
        <div className="no-print fixed bottom-0 inset-x-0 z-[200] flex items-center justify-center gap-2 px-4 py-2 text-center pointer-events-none"
             style={{ background: "linear-gradient(90deg,#7f1d1d,#991b1b)", borderTop: "1px solid rgba(239,68,68,0.5)" }}>
          <span className="text-sm">⚠️</span>
          <span className="text-[11px] font-bold text-red-100">
            Live database not connected — set VITE_USE_SUPABASE, VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY in Vercel and redeploy.
          </span>
        </div>
      )}

      {/* Stock movement error toast — movement rejected, optimistic UI reverted to DB truth */}
      {stockError && (
        <div className="fixed bottom-5 right-5 z-[100] max-w-sm flex items-start gap-3 px-4 py-3 rounded-xl shadow-2xl"
             style={{ background: "linear-gradient(180deg,#2a1216,#1a0c0e)", border: "1px solid rgba(239,68,68,0.4)", animation: "slideUp 0.2s ease both" }}>
          <span className="text-lg leading-none mt-0.5">⚠️</span>
          <div className="flex-1 min-w-0">
            <div className="text-[12px] font-bold text-red-300">Stock update rejected</div>
            <div className="text-[11px] text-slate-400 mt-0.5 break-words">{stockError}</div>
          </div>
          <button onClick={() => setStockError(null)} aria-label="Close stock error" className="text-slate-600 hover:text-slate-500 text-xs flex-shrink-0">✕</button>
        </div>
      )}

      {/* Writes that did not reach the database.
          Deliberately persistent and deliberately loud: it sits above the stock
          toast, it does not time out, and each entry must be dismissed by hand.
          The operator needs to know the machine they just moved is not actually
          moved, and they need to still know it a minute later. */}
      {saveErrors.length > 0 && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[150] w-[min(94vw,640px)] space-y-2 no-print">
          {saveErrors.map((e) => (
            <div key={e.id} className="flex items-start gap-3 px-4 py-3 rounded-xl shadow-2xl"
                 style={{ background: "linear-gradient(180deg,#2a1216,#1a0c0e)", border: "1px solid rgba(239,68,68,0.55)", animation: "slideUp 0.2s ease both" }}>
              <span className="text-lg leading-none mt-0.5">🚫</span>
              <div className="flex-1 min-w-0">
                <div className="text-[12px] font-bold text-red-300">
                  Not saved to the database — {e.what}
                </div>
                <div className="text-[11px] text-slate-400 mt-0.5 break-words">{e.detail}</div>
                <div className="text-[10px] text-slate-500 mt-1">
                  What you see on screen has not been stored. Reload to see the real state, then try again.
                </div>
              </div>
              <button onClick={() => dismissSaveError(e.id)} aria-label="Close save error"
                      className="text-slate-500 hover:text-slate-300 text-xs flex-shrink-0 px-1">✕</button>
            </div>
          ))}
        </div>
      )}

      {/* ── Toast notifications ── */}
      {toasts.length > 0 && (
        <div className="toast-container">
          {toasts.map((t) => (
            <div key={t.id} className={`toast toast-${t.type}`}>
              <span className="toast-icon">{t.type === "success" ? "✓" : t.type === "error" ? "✕" : t.type === "warning" ? "⚠" : "ℹ"}</span>
              <div className="toast-body">
                <div className="toast-title">{t.title}</div>
                {t.message && <div className="toast-message">{t.message}</div>}
              </div>
              <button className="toast-close" aria-label="Close message" onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}>✕</button>
            </div>
          ))}
        </div>
      )}

      {/* ── Go-live 2026-11-04 — TRIAL ribbon (VITE_ERP_INSTANCE=trial only).
          Click-through (pointer-events: none) so it never blocks work. ── */}
      {ERP_INSTANCE === "trial" && (
        <div data-trial-ribbon role="note" aria-label="This is the TRIAL ERP, not the real company ERP"
             className="no-print fixed left-1/2 -translate-x-1/2 z-[300] text-[11px] font-black tracking-wider px-3 py-0.5 rounded-b-lg"
             style={{ top: 0, background: "#B45309", color: "#fff", pointerEvents: "none", boxShadow: "0 2px 6px rgba(0,0,0,0.18)" }}>
          TRIAL — not the real ERP
        </div>
      )}

      {/* ── Mobile bottom nav ── */}
      {/* 2026-10-31 — same stroked icons as the sidebar (emoji rendered
          differently on every phone), only pages this login may open, and a
          "More" button that opens the full navigation.
          2026-11-04 — a department login can open one page only (Machine
          Tracker); its bar was just "Machines" + "More", a menu with nothing
          more in it. No bar for such a login; the ☰ button still opens the
          drawer (profile, sign out). */}
      {navItems.filter((item) => canOpenPage(item.id)).length > 1 && (
      <nav aria-label="Quick navigation" className="mobile-tabbar md:hidden fixed bottom-0 left-0 right-0 z-50 flex items-stretch justify-around pt-1.5 px-1 no-print"
           style={{ background: "var(--surface-card)", borderTop: "1px solid var(--border-subtle)", boxShadow: "0 -2px 8px rgba(0,0,0,0.06)" }}>
        {withSpareTabs([
          { id: "dashboard", Icon: LayoutDashboard, label: "Home" },
          { id: "machines",  Icon: Wrench,          label: "Machines" },
          { id: "outward",   Icon: ArrowUpFromLine, label: "Outward" },
          { id: "pipeline",  Icon: RefreshCw,       label: "Pipeline" },
          { id: "whatsapp",  Icon: MessageCircle,   label: "WhatsApp" },
        ].filter((item) => canOpenPage(item.id)), canOpenPage).map((item) => {   /* 2026-12-31: withSpareTabs adds Items / Inward / Pending when the bar has spare room (mobileTabs.js) */
          const on = activePage === item.id;
          return (
            <button key={item.id} onClick={() => { setActivePage(item.id); setMobileNavOpen(false); }}
              aria-current={on ? "page" : undefined}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[12px] font-semibold transition-colors"
              style={{ color: on ? "var(--brand)" : "var(--text-dim)", background: on ? "rgba(var(--brand-rgb), 0.06)" : "transparent", minHeight: 48 }}>
              <item.Icon size={20} strokeWidth={on ? 2.4 : 2} aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          );
        })}
        {/* fix/ui-a11y-hunt-17dec (WCAG 2.5.3): the name starts with the visible word "More" (was "All pages"). */}
        <button onClick={() => setMobileNavOpen(true)} aria-label="More pages" data-nav-more=""
          className="flex-1 flex flex-col items-center justify-center gap-0.5 py-1 rounded-lg text-[12px] font-semibold"
          style={{ color: "var(--text-dim)", minHeight: 48 }}>
          <Menu size={20} aria-hidden="true" />
          <span>More</span>
        </button>
      </nav>
      )}
      {/* UI P0: the one shared toast area (sonner), loaded after login — see src/shared/ui/toast.js */}
      <React.Suspense fallback={null}><LazyAppToaster /></React.Suspense>
    </div>
    </MobileNavContext.Provider>
  );
}

// perf/login-fast-0102 — loginWarm.js, loaded once when this chunk runs (so the JWT listener is in place for Sign In
// AND app reopen); never rejects. Last in the file on purpose: its preload entry then goes last in the chunk's
// dependency list and the rest of the App chunk stays byte-identical (App chunk size budget).
const loginWarm = import("./loginWarm.js").then((m) => (m.startLoginWarm(hydrateAllTables, prefetchPage, NAV_PAGE_IDS), m), () => null);

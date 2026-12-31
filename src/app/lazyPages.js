// perf/lazy-pages (2026-11-27) — route-level code splitting.
// Every page screen used to ship inside the one signed-in App chunk (~1.5 MB of
// JavaScript), so after Sign In a phone had to download, parse and run every
// module before the first page could draw. Each page is now its own on-demand
// chunk: the app shell + the page you land on load first, and the other pages
// are fetched in the background once the app is idle (and on hover / focus of
// their sidebar button), so a page switch normally finds its code already there.
// Pure loading change: the components, props and behaviour are exactly the same.
// Every import goes through the module's index.js (folder-replace rule, tests/moduleManifest.test.mjs);
// pages of one module (e.g. inventory's four) therefore share one chunk.
import { importWithReload, browserSaysOffline, runPrefetchQueue, roleAwareLoad, saveDataConnection } from "../utils/lazyImport.js";
// 2026-12-11 (perf/role-aware-prefetch): App.jsx also skips the charts warm-up on Data saver.
export { saveDataConnection };
// 2026-12-07 (fix/ux-offline): a page opened while offline shows an in-app
// "No internet — Try again" card instead of reloading into the browser error page.
import { lazyWithOfflineRetry } from "../shared/components/OfflineRetry.jsx";

// History and Report Center are one module (one chunk): one shared loader, so once
// either has loaded the other opens at once, also offline (utils/lazyImport.js).
const loadReportsModule = () => import("../modules/reports/index.js");
const loaders = {
  dashboard: () => import("../modules/dashboard/index.js"),
  inventory: () => import("../modules/item-master/index.js"),
  inward:    () => import("../modules/inward/index.js"),
  outward:   () => import("../modules/outward/index.js"),
  pending:   () => import("../modules/pending-stock/index.js"),
  pipeline:  () => import("../modules/order-pipeline/index.js"),
  machines:  () => import("../modules/machine-tracker/index.js"),
  vendors:   () => import("../modules/vendors/index.js"),
  analytics: () => import("../modules/analytics/index.js"),
  ai:        () => import("../modules/ai-assistant/index.js"),
  whatsapp:  () => import("../modules/whatsapp/index.js"),
  history:   loadReportsModule,
  reports:   loadReportsModule,
  settings:  () => import("../modules/settings/index.js"),
};

// One in-flight promise per page, shared by prefetch and React.lazy.
const started = {};
function load(id) {
  if (!started[id]) started[id] = importWithReload(loaders[id]).catch((e) => { delete started[id]; throw e; });
  return started[id];
}
const page = (id, name) => lazyWithOfflineRetry(() => load(id).then((m) => m[name]));

export const DashboardPage     = page("dashboard", "DashboardPage");
export const InventoryPage     = page("inventory", "InventoryPage");
export const InwardPage        = page("inward", "InwardPage");
export const OutwardPage       = page("outward", "OutwardPage");
export const PendingPage       = page("pending", "PendingPage");
export const OrderPipelinePage = page("pipeline", "OrderPipelinePage");
export const MachinePage       = page("machines", "MachinePage");
export const VendorsPage       = page("vendors", "VendorsPage");
export const AnalyticsPage     = page("analytics", "AnalyticsPage");
export const AIPage            = page("ai", "AIPage");
export const WhatsAppPage      = page("whatsapp", "WhatsAppPage");
export const HistoryPage       = page("history", "HistoryPage");
export const ReportCenterPage  = page("reports", "ReportCenterPage");
export const SettingsPage      = page("settings", "SettingsPage");
// The "machines ready" popup lives in the Machine Tracker folder; importing it
// statically through that folder's index.js kept the whole Machine Tracker
// screen inside the App chunk, so it loads on demand too (overlay, fallback null),
// through the same index.js chunk as the Machine Tracker page.
// Offline: render nothing (it is an overlay) and load when the connection is back.
// 2026-12-31 15:08 (owner, "What to do now" for the admin): the popup now loads as its OWN small chunk (a dynamic import of its file,
// allowed by the health check), so the Ready popup no longer pulls the whole Machine Tracker page and that page chunk stays in budget.
// One stable loader function, so the offline rule (lazyImport.js loadedLoaders) still knows once it has loaded.
const loadReadyPopup = () => import("../modules/machine-tracker/ReadyMachinesPopup.jsx");
export const ReadyMachinesPopup = lazyWithOfflineRetry(() => importWithReload(loadReadyPopup).then((m) => m.ReadyMachinesPopup), { quiet: true });

// 2026-12-24 (owner 10:07, leftover C): the bell panel is its own small chunk (it opens only on a tap), so the App
// chunk has room for the Ready rule in the popup and the bell can format its Ready dates ("20 Dec 2026") itself.
// Warmed once the app is idle (prefetchPagesWhenIdle), so the bell normally opens at once. Offline: nothing renders.
let bellStarted = null;
const loadBell = () => bellStarted || (bellStarted = importWithReload(() => import("./layout/NotificationPanel.jsx")).catch((e) => { bellStarted = null; throw e; }));
export const NotificationPanel = lazyWithOfflineRetry(() => loadBell().then((m) => m.NotificationPanel), { quiet: true });
// 2026-12-31 (speed guard, owner 2026-12-17 16:32): the search overlay opens only on a tap, so it is its own small chunk
// like the bell, warmed once the app is idle; this keeps the App chunk inside its gzip budget with room to spare.
let searchStarted = null;
const loadSearch = () => searchStarted || (searchStarted = importWithReload(() => import("./layout/GlobalSearch.jsx")).catch((e) => { searchStarted = null; throw e; }));
export const GlobalSearch = lazyWithOfflineRetry(() => loadSearch().then((m) => m.GlobalSearch), { quiet: true });

/** Start downloading a page's code (no-op if unknown or already started). Never throws. */
export function prefetchPage(id) {
  if (!loaders[id]) return;
  // Offline: never warm code in the background (a failed shared chunk stays failed
  // in some browsers until a reload). Opening the page handles offline itself.
  if (browserSaysOffline()) return;
  load(id).catch(() => { /* the real open will retry and show the page error boundary */ });
}

let idleStarted = false;
/** Once the app is idle, fetch the other pages one at a time (most used first),
 *  so the network and main thread stay free for whatever the user is doing.
 *  2026-12-11 (perf/role-aware-prefetch, audit 04-8): `canOpen(id)` limits the
 *  warm-up to pages the role may open; nothing is warmed on Data saver / 2G. */
export function prefetchPagesWhenIdle(order, canOpen) {
  if (idleStarted || typeof window === "undefined") return;
  idleStarted = true;
  if (saveDataConnection()) return;
  const queue = (order && order.length ? order : Object.keys(loaders)).filter((id) => loaders[id]);
  const idle = window.requestIdleCallback || ((cb) => setTimeout(() => cb({ timeRemaining: () => 0 }), 200));
  // Paused while offline, resumed after "online" (utils/lazyImport.js runPrefetchQueue).
  const next = runPrefetchQueue(queue, { load: roleAwareLoad(load, canOpen), idle: (cb) => idle(cb, { timeout: 1000 }) });
  setTimeout(() => idle(next, { timeout: 1000 }), 300);
  setTimeout(() => idle(() => { if (!browserSaysOffline()) loadBell().catch(() => {}); loadSearch().catch(() => {}); }, { timeout: 1000 }), 300);
}

// Public surface of modules/analytics — the names the app shell and other modules use.
// Import from this file (not from the module's inner files) when you are outside modules/analytics/.
export { AnalyticsPage } from "./AnalyticsPage.jsx";
// 2026-12-10 — the Dashboard Owner Brief reuses the Analytics money rules (rejected / cancelled POs are not spend).
export { isCountedPO, poAmount } from "./poAnalytics.js";

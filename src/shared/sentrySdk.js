// The only file that imports @sentry/react. Loaded lazily by src/shared/sentry.js
// (after first paint). Named imports keep the chunk tree-shaken: no replay,
// feedback or other integrations are bundled.
export { init, browserTracingIntegration, captureException, captureMessage, setTag, setUser } from "@sentry/react";
// 2026-12-17 (feat/self-healing-errors): breadcrumbs for self-heal reports (shared/sentry.js reportSelfHeal).
export { addBreadcrumb } from "@sentry/react";
// 2026-12-25 (hunt A4): self-heal reports go to Sentry Logs (logger.info), not to Issues.
export { logger } from "@sentry/react";

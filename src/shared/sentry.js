// src/shared/sentry.js — error reporting to Sentry (2026-11-06, feat/sentry).
//
// * MIHIR TRIAL only, production builds only. Off in `npm run dev`, in CI / e2e
//   (VITE_USE_SUPABASE=false), under a WebDriver-driven browser, and whenever
//   VITE_SENTRY_DISABLED=true.
// * DSN: VITE_SENTRY_DSN, else the Trial project's DSN ONLY for a Trial build
//   (isTrialBuild: VITE_ERP_INSTANCE=trial, or no instance flag and the Trial
//   Supabase project URL). ERP LIVE stays OFF until it gets
//   its own Sentry project + VITE_SENTRY_DSN, and can never send to the Trial
//   project even if that DSN is copied there by mistake.
// * @sentry/react is NOT in the entry bundle: it is imported after first paint.
//   Errors that happen before that are queued (max 20) and sent once it loads.
// * Privacy: sendDefaultPii off, no session replay, the user is only the opaque
//   id + role, and beforeSend / beforeBreadcrumb scrub emails, phone numbers,
//   passwords, tokens and Supabase keys.

// Public by design (a DSN can only submit events), not a secret.
export const TRIAL_SENTRY_DSN = "https://bc776b6baaafec98ac4be9b23afc3511@o4512383903334400.ingest.us.sentry.io/4512383924436992";
export const SENTRY_TEST_MESSAGE = "Sentry test from Trial";

const viteEnv = (() => { try { return import.meta.env || {}; } catch { return {}; } })();

// Which build is MIHIR TRIAL: VITE_ERP_INSTANCE=trial, or (the Trial Vercel
// project sets no instance flag) a build pointed at the Trial Supabase project.
const TRIAL_SUPABASE_REF = "kneklzurkwayfpawtdvf";
export function isTrialBuild(env = viteEnv) {
  const instance = String(env.VITE_ERP_INSTANCE || "").trim().toLowerCase();
  if (instance) return instance === "trial";
  return String(env.VITE_SUPABASE_URL || "").includes(`${TRIAL_SUPABASE_REF}.supabase.co`);
}

export function sentrySettings(env = viteEnv, nav = typeof navigator !== "undefined" ? navigator : null) {
  const trial = isTrialBuild(env);
  const ownDsn = String(env.VITE_SENTRY_DSN || "").trim();
  let dsn = ownDsn || (trial ? TRIAL_SENTRY_DSN : "");
  if (!trial && dsn === TRIAL_SENTRY_DSN) dsn = "";   // Live never reports to Trial
  const prod = !!env.PROD && !env.DEV && env.MODE !== "test";
  const supabase = String(env.VITE_USE_SUPABASE || "").trim().toLowerCase() === "true";
  const disabled = String(env.VITE_SENTRY_DISABLED || "").trim().toLowerCase() === "true";
  const automated = !!(nav && nav.webdriver);
  return {
    enabled: prod && supabase && !disabled && !automated && !!dsn,
    dsn,
    environment: trial ? "trial" : (String(env.VITE_SENTRY_ENVIRONMENT || "").trim() || instanceName(env) || "live"),
  };
}

// 2026-12-11 (feat/sentry-wiring): the Sentry environment follows VITE_ERP_INSTANCE
// when it is set (ERP LIVE leaves it unset, so Live stays "live").
function instanceName(env) {
  return String(env.VITE_ERP_INSTANCE || "").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "").slice(0, 64);
}

// The release is the build tag (APP_BUILD / APP_BUILD_TAG, "<IST date>-<commit>",
// scripts/vite-build-id.mjs). The dev placeholder "auto" is never sent as a release.
export function sentryRelease(release) {
  const r = String(release || "").trim();
  return r && r !== "auto" ? r : undefined;
}

/** The exact options passed to Sentry.init — pure, so tests can check release / environment. */
export function sentryInitOptions(S, s, release) {
  return {
    dsn: s.dsn,
    environment: s.environment,
    release: sentryRelease(release),
    sendDefaultPii: false,
    tracesSampleRate: 0.05,
    integrations: S && S.browserTracingIntegration ? [S.browserTracingIntegration()] : [],
    ignoreErrors: IGNORE_ERRORS,
    denyUrls: DENY_URLS,
    beforeSend: scrubEvent,
    beforeSendTransaction: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
  };
}

// ── PII scrubbing ─────────────────────────────────────────────────────────────
const F = "[Filtered]";
const SENSITIVE_KEY = /pass(word|wd)?|pwd|token|secret|auth|cookie|session|api[-_]?key|apikey|anon[-_]?key|service[-_]?role|e-?mail|phone|mobile|whatsapp/i;
const RULES = [
  [/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g, F],                // JWTs (Supabase anon / service / session)
  [/\bsb_(publishable|secret)_[A-Za-z0-9_-]{8,}/gi, F],                                  // Supabase keys
  [/\bsbp_[A-Za-z0-9]{20,}/g, F],                                                        // Supabase access tokens
  [/\bAIza[0-9A-Za-z_-]{20,}/g, F],                                                      // Google / Gemini keys
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "$1 " + F],
  [/((?:pass(?:word|wd)?|pwd|token|secret|api[-_]?key|apikey|access_token|refresh_token|auth)["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi, "$1" + F],
  [/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[email]"],
  // phone numbers: 10-13 digits with optional + / spaces / dashes / brackets, never inside a word or hex id
  [/(^|[^\w+])(\+?\(?\d[\d\s()-]{8,20}\d)(?![\w])/g, (m, pre, num) => { const n = num.replace(/\D/g, "").length; return n >= 10 && n <= 13 ? pre + "[phone]" : m; }],
];

export function scrubString(s) {
  if (typeof s !== "string" || !s) return s;
  let out = s;
  for (const [re, rep] of RULES) out = out.replace(re, rep);
  return out;
}

// ids and SDK fields that must reach Sentry unchanged (trace linking, grouping)
const KEEP_KEY = /^(trace_id|span_id|parent_span_id|event_id|replay_id|profile_id|release|environment|platform|sdk|timestamp|start_timestamp|lineno|colno|function|module|filename|abs_path)$/;

export function scrubValue(v, depth = 0) {
  if (typeof v === "string") return scrubString(v);
  if (!v || typeof v !== "object" || depth > 8) return v;
  if (Array.isArray(v)) return v.map((x) => scrubValue(x, depth + 1));
  const out = {};
  for (const [k, x] of Object.entries(v)) out[k] = KEEP_KEY.test(k) ? x : SENSITIVE_KEY.test(k) && x != null && typeof x !== "object" ? F : scrubValue(x, depth + 1);
  return out;
}

// beforeSend / beforeSendTransaction: scrub everything a user could have typed.
export function scrubEvent(event) {
  if (!event || typeof event !== "object") return event;
  try {
    const e = { ...event };
    if (e.request) {
      const r = { ...e.request };
      delete r.cookies;
      if (r.headers) r.headers = scrubValue(r.headers);
      if (r.url) r.url = scrubString(String(r.url));
      if (r.query_string) r.query_string = typeof r.query_string === "string" ? scrubString(r.query_string) : scrubValue(r.query_string);
      if (r.data != null) r.data = scrubValue(r.data);
      e.request = r;
    }
    if (e.user) e.user = e.user.id != null ? { id: String(e.user.id) } : {};
    for (const k of ["message", "logentry", "exception", "breadcrumbs", "extra", "contexts", "tags", "spans", "transaction"]) {
      if (e[k] != null) e[k] = scrubValue(e[k]);
    }
    return e;
  } catch { return event; }
}

export const scrubBreadcrumb = (b) => (b ? scrubValue(b) : b);

export const IGNORE_ERRORS = [
  "ResizeObserver loop limit exceeded",
  "ResizeObserver loop completed with undelivered notifications",
  /AbortError/i,
  "The user aborted a request",
  "signal is aborted without reason",
  "The operation was aborted",
  "Fetch is aborted",
  /^Non-Error promise rejection captured/,
];
export const DENY_URLS = [/^(chrome|moz|safari(-web)?|ms-browser)-extension:\/\//i, /^chrome:\/\//i, /extensions\//i];

// ── Runtime: queue until the SDK arrives ─────────────────────────────────────
let settings = null;
let sdk = null;
let loading = null;
const queue = [];
const scope = { page: "", role: "", userId: "" };

function push(item) { if (queue.length < 20) queue.push(item); }
function applyScope(S) {
  S.setTag("page", scope.page || "login");
  S.setTag("role", scope.role || "signed_out");
  S.setUser(scope.userId ? { id: scope.userId } : null);
}

/** Report an error (or { message }) — safe to call any time; a no-op when Sentry is off. */
export function reportError(error, extra) {
  if (!settings || !settings.enabled) return;
  try {
    if (sdk) sdk.captureException(error, extra ? { contexts: { react: extra } } : undefined);
    else push({ kind: "error", error, extra });
  } catch {}
}

// 2026-12-17 (feat/self-healing-errors) — every automatic recovery (stale build
// reload, page retry after a crash, realtime reconnect, catch-up refetch) is
// reported tagged self_heal=true, at level "info", grouped per kind, so Sentry
// shows WHAT healed. The owner's email alerts only fire for warning and above,
// so a heal never pages anybody. A no-op when Sentry is off (dev, CI, e2e).
export const SELF_HEAL_TAG = "self_heal";
/** The capture options for one self-heal report — pure, for tests. */
export function selfHealCapture(kind, data) {
  const k = String(kind || "unknown").replace(/[^a-z0-9_.-]/gi, "_").slice(0, 64);
  const extra = {};
  if (data && typeof data === "object") for (const [key, v] of Object.entries(data)) if (v == null || typeof v !== "object") extra[key] = v;
  return {
    message: `Self-heal: ${k}`,
    options: { level: "info", tags: { [SELF_HEAL_TAG]: "true", self_heal_kind: k }, fingerprint: ["self-heal", k], extra },
  };
}
// Quota guard (300 tablets): at most SELF_HEAL_EVENTS_PER_KIND events per kind per
// page load; after that, and for `breadcrumbOnly` reports, only a breadcrumb (it
// rides along with the next real error report).
export const SELF_HEAL_EVENTS_PER_KIND = 3;
const healCounts = new Map();
/** Pure: send an event for this report, or only a breadcrumb? Counts the event when it says yes. */
export function selfHealWantsEvent(kind, counts = healCounts, cap = SELF_HEAL_EVENTS_PER_KIND, breadcrumbOnly = false) {
  if (breadcrumbOnly) return false;
  const n = counts.get(kind) || 0;
  if (n >= cap) return false;
  counts.set(kind, n + 1);
  return true;
}
/** Report one automatic recovery (breadcrumb + info event tagged self_heal=true). */
export function reportSelfHeal(kind, data, { breadcrumbOnly = false } = {}) {
  if (!settings || !settings.enabled) return;
  try {
    const c = selfHealCapture(kind, data);
    const event = selfHealWantsEvent(c.options.tags.self_heal_kind, healCounts, SELF_HEAL_EVENTS_PER_KIND, breadcrumbOnly);
    if (sdk) {
      try { if (sdk.addBreadcrumb) sdk.addBreadcrumb({ category: SELF_HEAL_TAG, message: c.message, level: "info", data: c.options.extra }); } catch {}
      if (event) sdk.captureMessage(c.message, c.options);
    } else if (event) push({ kind: "selfHeal", heal: c });
  } catch {}
}

export function setSentryPage(page) {
  scope.page = String(page || "");
  try { if (sdk) sdk.setTag("page", scope.page || "login"); } catch {}
}
export function setSentryUser(user) {
  scope.userId = user && user.id != null ? String(user.id) : "";
  scope.role = user && user.role ? String(user.role) : "";
  try { if (sdk) applyScope(sdk); } catch {}
}

const onEarlyError = (ev) => push({ kind: "error", error: ev && (ev.error || ev.message) });
const onEarlyRejection = (ev) => push({ kind: "error", error: ev && ev.reason });

function wantsTestEvent() {
  try { return new URLSearchParams(window.location.search).get("sentry_test") === "1"; } catch { return false; }
}

async function load(release) {
  if (loading) return loading;
  loading = import("./sentrySdk.js").then((S) => {
    S.init(sentryInitOptions(S, settings, release));
    sdk = S;
    applyScope(S);
    try { window.removeEventListener("error", onEarlyError); window.removeEventListener("unhandledrejection", onEarlyRejection); } catch {}
    for (const q of queue.splice(0)) {
      if (q.kind === "selfHeal") { try { S.captureMessage(q.heal.message, q.heal.options); } catch {} continue; }
      try { S.captureException(q.error, q.extra ? { contexts: { react: q.extra } } : undefined); } catch {}
    }
    if (wantsTestEvent()) {
      try { S.captureMessage(SENTRY_TEST_MESSAGE, "info"); } catch {}
    }
  }).catch(() => { /* offline / chunk failed: reporting is best effort, never the user's problem */ });
  return loading;
}

/** Called once from src/main.jsx. Cheap: the SDK itself loads after first paint. */
// Returns true when reporting was started, false when it is a no-op (no DSN, dev, CI, ...).
export function startSentry(release, env = viteEnv) {
  if (settings) return !!settings.enabled;
  settings = sentrySettings(env);
  if (!settings.enabled || typeof window === "undefined") return false;
  try { window.addEventListener("error", onEarlyError); window.addEventListener("unhandledrejection", onEarlyRejection); } catch {}
  const go = () => { load(release); };
  if (wantsTestEvent()) { go(); return true; }
  const later = () => setTimeout(go, 1500);
  if (document.readyState === "complete") later();
  else window.addEventListener("load", later, { once: true });
  return true;
}

/** Test hook: true once startSentry decided to report. */
export const isSentryActive = () => !!(settings && settings.enabled);

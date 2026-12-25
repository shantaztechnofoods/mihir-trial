// Sentry wiring (2026-12-11, feat/sentry-wiring): init is driven by env only.
// * No DSN (VITE_SENTRY_DSN unset, not a Trial build) -> startSentry is a no-op.
// * With a DSN, Sentry.init gets release = the build tag (APP_BUILD) and
//   environment = VITE_ERP_INSTANCE (Trial stays "trial", Live without the flag stays "live").
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  sentrySettings, sentryInitOptions, sentryRelease, startSentry, isSentryActive,
  reportError, scrubEvent, scrubBreadcrumb, IGNORE_ERRORS, DENY_URLS, TRIAL_SENTRY_DSN, beforeSendEvent, scrubLog,
} from "../src/shared/sentry.js";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const read = (f) => fs.readFileSync(path.join(root, f), "utf8");
const PROD = { PROD: true, DEV: false, MODE: "production", VITE_USE_SUPABASE: "true" };
const LIVE_URL = "https://nwjlbrwqwdmrijnqeojy.supabase.co";
const OWN_DSN = "https://abc@o1.ingest.sentry.io/2";

test("startSentry is a no-op without a DSN: nothing is started and reportError does nothing", () => {
  const noDsn = { ...PROD, VITE_SUPABASE_URL: LIVE_URL };
  assert.equal(sentrySettings(noDsn, {}).enabled, false);
  assert.equal(sentrySettings(noDsn, {}).dsn, "");
  assert.equal(startSentry("2026-12-11-abc1234", noDsn), false);
  assert.equal(isSentryActive(), false);
  assert.doesNotThrow(() => reportError(new Error("ignored")));
  // a second call stays a no-op (settings are decided once)
  assert.equal(startSentry("2026-12-11-abc1234", { ...noDsn, VITE_SENTRY_DSN: OWN_DSN }), false);
});

test("with a DSN, init gets the DSN, release = build tag and environment = VITE_ERP_INSTANCE", () => {
  const calls = [];
  const S = { browserTracingIntegration: () => { calls.push("tracing"); return { name: "BrowserTracing" }; } };

  const staging = sentrySettings({ ...PROD, VITE_SUPABASE_URL: LIVE_URL, VITE_ERP_INSTANCE: "staging", VITE_SENTRY_DSN: OWN_DSN }, {});
  assert.equal(staging.enabled, true);
  const o = sentryInitOptions(S, staging, "2026-12-11-abc1234");
  assert.equal(o.dsn, OWN_DSN);
  assert.equal(o.release, "2026-12-11-abc1234");
  assert.equal(o.environment, "staging");
  assert.equal(o.sendDefaultPii, false);
  assert.equal(o.tracesSampleRate, 0.05);
  assert.deepEqual(o.integrations, [{ name: "BrowserTracing" }]);
  assert.deepEqual(calls, ["tracing"]);
  // 2026-12-25 (hunt A5): beforeSend = scrub + hold a chunk error the self-heal reload is fixing
  assert.equal(o.beforeSend, beforeSendEvent);
  assert.equal(beforeSendEvent({ message: "mail me at a@b.co" }, {}).message, "mail me at [email]", "beforeSend still scrubs");
  assert.equal(o.beforeSendLog, scrubLog);
  assert.equal(o.beforeSendTransaction, scrubEvent);
  assert.equal(o.beforeBreadcrumb, scrubBreadcrumb);
  assert.equal(o.ignoreErrors, IGNORE_ERRORS);
  assert.equal(o.denyUrls, DENY_URLS);

  // Trial: VITE_ERP_INSTANCE=trial -> "trial", own DSN from env wins
  const trial = sentrySettings({ ...PROD, VITE_ERP_INSTANCE: "trial", VITE_SENTRY_DSN: OWN_DSN }, {});
  assert.equal(sentryInitOptions(S, trial, "r1").environment, "trial");
  assert.equal(sentryInitOptions(S, trial, "r1").dsn, OWN_DSN);
  // ERP LIVE leaves VITE_ERP_INSTANCE unset -> "live"; an explicit VITE_SENTRY_ENVIRONMENT still wins
  const live = sentrySettings({ ...PROD, VITE_SUPABASE_URL: LIVE_URL, VITE_SENTRY_DSN: OWN_DSN }, {});
  assert.equal(sentryInitOptions(S, live, "r1").environment, "live");
  assert.equal(sentrySettings({ ...PROD, VITE_SUPABASE_URL: LIVE_URL, VITE_SENTRY_DSN: OWN_DSN, VITE_ERP_INSTANCE: "live", VITE_SENTRY_ENVIRONMENT: "prod" }, {}).environment, "prod");
  // Live can still never send to the Trial project
  assert.equal(sentrySettings({ ...PROD, VITE_SUPABASE_URL: LIVE_URL, VITE_SENTRY_DSN: TRIAL_SENTRY_DSN }, {}).enabled, false);
});

test("release: the dev placeholder 'auto' or an empty tag is never sent", () => {
  assert.equal(sentryRelease("auto"), undefined);
  assert.equal(sentryRelease(""), undefined);
  assert.equal(sentryRelease(undefined), undefined);
  assert.equal(sentryRelease(" 2026-12-11-abc1234 "), "2026-12-11-abc1234");
});

test("the app passes the build tag as release and init uses sentryInitOptions", () => {
  const src = read("src/shared/sentry.js");
  assert.match(src, /S\.init\(sentryInitOptions\(S, settings, release\)\)/);
  assert.match(read("src/main.jsx"), /startSentry\(APP_BUILD_TAG\)/);
  // APP_BUILD_TAG and APP_BUILD are both replaced by the same build id at build time
  assert.match(read("src/main.jsx"), /export const APP_BUILD_TAG = "auto";/);
  assert.match(read("src/shared/buildInfo.js"), /export const APP_BUILD = "auto";/);
  // no DSN or auth token is committed apart from the public Trial DSN fallback
  assert.doesNotMatch(src, /sntrys_|SENTRY_AUTH_TOKEN\s*=/);
});

// fix/session-user-race-0101 (owner 2027-01-01 10:15, security audit): a Content-Security-Policy in
// REPORT-ONLY mode (nothing is blocked yet; violations only appear in the browser console) so the real
// script / connect hosts can be confirmed before a policy is ever enforced. The existing enforcing header
// (frame-ancestors / object-src / base-uri / form-action) stays exactly as it was.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const cfg = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url), "utf8"));
const all = cfg.headers.find((h) => h.source === "/(.*)").headers;
const get = (k) => all.find((h) => h.key === k)?.value;
const dir = (csp, name) => (csp.split(";").map((d) => d.trim()).find((d) => d.startsWith(name + " ")) || "").split(/\s+/).slice(1);

test("the existing enforcing CSP and the other security headers are unchanged", () => {
  assert.equal(get("Content-Security-Policy"), "frame-ancestors 'self'; object-src 'none'; base-uri 'self'; form-action 'self'");
  assert.equal(get("X-Frame-Options"), "SAMEORIGIN");
  assert.equal(get("X-Content-Type-Options"), "nosniff");
  assert.equal(get("Referrer-Policy"), "strict-origin-when-cross-origin");
  assert.match(get("Permissions-Policy"), /camera=\(self\)/);
});

test("a Report-Only CSP is added (never enforcing) with script-src 'self' and the Supabase / Sentry / font hosts", () => {
  const csp = get("Content-Security-Policy-Report-Only");
  assert.ok(csp, "Report-Only header present");
  assert.ok(!/script-src/.test(get("Content-Security-Policy")), "script-src is NOT enforced yet");
  const script = dir(csp, "script-src");
  assert.equal(script[0], "'self'");
  assert.ok(!script.includes("'unsafe-inline'") && !script.includes("'unsafe-eval'") && !script.includes("*"), "no unsafe script sources");
  const connect = dir(csp, "connect-src");
  for (const h of ["'self'", "https://*.supabase.co", "wss://*.supabase.co", "https://*.ingest.us.sentry.io"]) assert.ok(connect.includes(h), `connect-src has ${h}`);
  assert.ok(!connect.includes("*") && !connect.includes("https:"), "no open connect-src");
  assert.ok(dir(csp, "style-src").includes("https://fonts.googleapis.com"));
  assert.ok(dir(csp, "font-src").includes("https://fonts.gstatic.com"));
  assert.deepEqual(dir(csp, "object-src"), ["'none'"]);
  assert.deepEqual(dir(csp, "frame-ancestors"), ["'self'"]);
});

test("the Sentry DSN host in the code is covered by connect-src", () => {
  const src = readFileSync(new URL("../src/shared/sentry.js", import.meta.url), "utf8");
  const host = /https:\/\/[^@"]+@([^/"]+)\//.exec(src)?.[1];
  assert.ok(host, "found the DSN host");
  const connect = dir(get("Content-Security-Policy-Report-Only"), "connect-src");
  assert.ok(connect.some((p) => p.startsWith("https://*.") && host.endsWith(p.slice("https://*".length))), `${host} matches a connect-src entry`);
});

test("the inline theme script in index.html matches the hash allowed in script-src", async () => {
  const { createHash } = await import("node:crypto");
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const body = /<script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(body && body.includes("erp_theme_mode"));
  const hash = `'sha256-${createHash("sha256").update(body).digest("base64")}'`;
  assert.ok(dir(get("Content-Security-Policy-Report-Only"), "script-src").includes(hash), "update the hash when this script changes");
});

// 2026-12-18 — the Trial Certificate modals load on demand from the Machine Tracker page
// (size budget: "the ERP must never get slower"). Guards: MachinePage takes them from the lazy
// wrapper, the wrapper keeps both names, loads through importWithReload + the module's index.js,
// and every lazy modal sits inside a SafeBoundary + Suspense.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const W = read("src/modules/machine-tracker/lazyTrialCert.jsx");

test("MachinePage imports the Trial Certificate modals from the lazy wrapper, not eagerly", () => {
  assert.match(MP, /import \{ TrialCertificateModal, TrialCertificatePrintModal \} from "\.\/lazyTrialCert\.jsx";/);
  assert.doesNotMatch(MP, /import \{[^}]*TrialCertificateModal[^}]*\} from "\.\.\/trial-certificate\//);
  assert.match(MP, /<TrialCertificateModal\b/);
  assert.match(MP, /<TrialCertificatePrintModal\b/);
});

test("lazyTrialCert.jsx: same names, importWithReload via index.js, SafeBoundary + Suspense", () => {
  assert.match(W, /export function TrialCertificateModal\(props\)/);
  assert.match(W, /export function TrialCertificatePrintModal\(props\)/);
  assert.match(W, /importWithReload\(\(\) => import\("\.\.\/trial-certificate\/index\.js"\)\)/);
  assert.equal((W.match(/<SafeBoundary /g) || []).length, 2);
  assert.equal((W.match(/render=\{\(\) => <Suspense fallback=\{null\}><Lazy(Fill|View) \{\.\.\.props\} \/><\/Suspense>\}/g) || []).length, 2);
  // "Try again" after a failed chunk load makes a fresh lazy component (React.lazy caches a failure)
  assert.match(W, /onError=\{\(\) => \{ LazyFill = mkFill\(\); \}\}/);
  assert.match(W, /onError=\{\(\) => \{ LazyView = mkView\(\); \}\}/);
  assert.match(W, /requestIdleCallback/);   // warmed when idle, so a tap opens at once
});

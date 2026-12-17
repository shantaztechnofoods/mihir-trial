// "Use my saved signature" (owner 2026-12-17 14:04) — src/utils/savedSignature.js.
// Per-user isolation, opt-in save, clear on sign-out, and the stored SVG is
// never trusted as markup (it is rebuilt from parsed strokes).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { execSync } from "node:child_process";
import {
  savedSigKey, strokesToSvg, svgToStrokes, readSavedSignature, writeSavedSignature,
  forgetSavedSignature, onSignerChange, getActiveSigner, purgeOtherSavedSignatures,
  setSavedSignatureAuditor, auditSavedSignature,
} from "../src/utils/savedSignature.js";

const memStore = () => {
  const m = new Map();
  return {
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _m: m,
  };
};
const SIG = strokesToSvg([[{ x: 10, y: 20 }, { x: 30, y: 40 }, { x: 50, y: 25 }], [{ x: 60, y: 60 }]]);

test("key is per user: erp_saved_sig_<userId>", () => {
  assert.equal(savedSigKey("u1"), "erp_saved_sig_u1");
  assert.equal(savedSigKey(7), "erp_saved_sig_7");
});

test("round trip: the pad's SVG parses back to the same strokes and the same SVG", () => {
  const strokes = svgToStrokes(SIG);
  assert.equal(strokes.length, 2);
  assert.deepEqual(strokes[0][1], { x: 30, y: 40 });
  assert.equal(strokesToSvg(strokes), SIG);
});

test("per-user isolation: user B never reads user A's saved signature", () => {
  const s = memStore();
  assert.equal(writeSavedSignature("A", SIG, s), true);
  assert.equal(readSavedSignature("A", s), SIG);
  assert.equal(readSavedSignature("B", s), null);
  // A record copied under B's key still names A: refused.
  s.setItem(savedSigKey("B"), s.getItem(savedSigKey("A")));
  assert.equal(readSavedSignature("B", s), null);
});

test("nothing is saved or read without a user id", () => {
  const s = memStore();
  assert.equal(writeSavedSignature(null, SIG, s), false);
  assert.equal(writeSavedSignature("", SIG, s), false);
  assert.equal(readSavedSignature(undefined, s), null);
  assert.equal(s.length, 0);
});

test("an empty or foreign SVG is never saved; stored markup is rebuilt, never passed through", () => {
  const s = memStore();
  assert.equal(writeSavedSignature("A", "<svg></svg>", s), false);
  assert.equal(writeSavedSignature("A", "<img src=x onerror=alert(1)>", s), false);
  const evil = '<svg onload="alert(1)"><polyline points="1,2 3,4" /><script>alert(1)</script></svg>';
  s.setItem(savedSigKey("A"), JSON.stringify({ userId: "A", svg: evil }));
  const got = readSavedSignature("A", s);
  assert.ok(got && !/script|onload/i.test(got), "rebuilt from strokes only");
  assert.equal(got, strokesToSvg([[{ x: 1, y: 2 }, { x: 3, y: 4 }]]));
  s.setItem(savedSigKey("A"), "not json");
  assert.equal(readSavedSignature("A", s), null);
});

test("points are clamped inside the pad", () => {
  const st = svgToStrokes('<svg><polyline points="-5,999 500,-1" /></svg>');
  assert.deepEqual(st, [[{ x: 0, y: 150 }, { x: 400, y: 0 }]]);
});

test("forget removes only that user's saved signature", () => {
  const s = memStore();
  writeSavedSignature("A", SIG, s);
  forgetSavedSignature("A", s);
  assert.equal(readSavedSignature("A", s), null);
});

test("sign-out of a user clears their saved signature and the signer", () => {
  const s = memStore();
  onSignerChange(null, "A", s);
  assert.equal(getActiveSigner(), "A");
  writeSavedSignature("A", SIG, s);
  onSignerChange("A", null, s);                    // sign-out
  assert.equal(getActiveSigner(), null);
  assert.equal(readSavedSignature("A", s), null);
});

test("switching user clears the previous user's and only offers the new user's", () => {
  const s = memStore();
  writeSavedSignature("A", SIG, s);
  writeSavedSignature("B", SIG, s);
  onSignerChange("A", "B", s);
  assert.equal(getActiveSigner(), "B");
  assert.equal(readSavedSignature("A", s), null);
  assert.equal(readSavedSignature("B", s), SIG);
});

test("a fresh sign-in (page load) keeps the same user's saved signature, drops others", () => {
  const s = memStore();
  writeSavedSignature("A", SIG, s);
  writeSavedSignature("C", SIG, s);
  s.setItem("erp_other_key", "keep");
  onSignerChange(null, "A", s);
  assert.equal(readSavedSignature("A", s), SIG);
  assert.equal(readSavedSignature("C", s), null);
  assert.equal(s.getItem("erp_other_key"), "keep");
  purgeOtherSavedSignatures(null, s);
  assert.equal(readSavedSignature("A", s), null);
  onSignerChange("A", null, s);
});

test("audit hook reports with the signed-in user only", () => {
  const s = memStore();
  const seen = [];
  setSavedSignatureAuditor((kind, uid) => seen.push([kind, uid]));
  onSignerChange(null, null, s);
  auditSavedSignature("saved");                    // nobody signed in: nothing
  onSignerChange(null, "A", s);
  auditSavedSignature("used");
  assert.deepEqual(seen, [["used", "A"]]);
  setSavedSignatureAuditor(null);
  onSignerChange("A", null, s);
});

test("wiring: the pad offers it only where asked, App sets the signer and logs both events", () => {
  const pad = readFileSync(new URL("../src/shared/ui/SignaturePad.jsx", import.meta.url), "utf8");
  assert.match(pad, /offerSaved = false/, "off unless the screen asks for it");
  assert.match(pad, /useState\(false\);\s*\/\/ "Save my signature" — off by default/);
  assert.match(pad, /readSavedSignature\(signer\)/);
  assert.match(pad, /Use my saved signature/);
  assert.match(pad, /Forget saved signature/);
  const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
  assert.match(app, /onSignerChange\(savedSigPrevUser\.current, uid\)/);
  assert.match(app, /"signature_used_saved"/);
  assert.match(app, /"signature_saved"/);
  const accept = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  assert.match(accept, /<SignaturePad onSave=\{\(svg\) => setField\(\{ sigSvg: svg[^\n]*onInk=\{[^\n]*\} offerSaved \/>/);
  // The part-received pad is another person's signature: never offered there.
  const jobs = readFileSync(new URL("../src/modules/machine-tracker/MachineJobsSheet.jsx", import.meta.url), "utf8");
  assert.doesNotMatch(jobs, /offerSaved/);
});

// Owner decision 2026-12-17: the Trial Certificate's three signature boxes (Trial By, Check By,
// Assisted By) belong to different people, so a saved signature must never land there.
test("NEVER-AGAIN: no Trial Certificate signature pad offers \"Use my saved signature\"", () => {
  const dir = new URL("../src/modules/trial-certificate/", import.meta.url);
  const files = readdirSync(dir).filter((f) => /\.(jsx?|mjs)$/.test(f));
  assert.ok(files.includes("TrialCertificateModal.jsx"));
  for (const f of files) {
    const src = readFileSync(new URL(f, dir), "utf8");
    assert.doesNotMatch(src, /offerSaved|savedSignature|Use my saved signature/, `${f} must not offer the saved signature`);
  }
  const tc = readFileSync(new URL("TrialCertificateModal.jsx", dir), "utf8");
  assert.match(tc, /<SignaturePad light\s*\n\s*onSave=/, "the TC pad stays a plain pad");
  // Only the Accept pad turns it on, anywhere in the app.
  const all = execSync("grep -rl \"offerSaved\" src --include=*.jsx --include=*.js", { cwd: new URL("..", import.meta.url) }).toString().trim().split("\n").sort();
  assert.deepEqual(all, ["src/modules/machine-tracker/MachinePage.jsx", "src/shared/ui/SignaturePad.jsx"]);
});

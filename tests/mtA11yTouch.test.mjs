// Machine Tracker / Pending Jobs / Trial Certificate accessibility + touch pack
// (2026-12-15, owner 23:37: a world-class Machine Tracker). UI only.
//  1. every pop-up / sheet in the three modules is a FocusDialog (Tab trap + focus back to the
//     control that opened it) or uses useDialogFocus; Esc closes the ones that have a close;
//  2. after Accept / Finish & Transfer focus goes back to the machine card (not <body>);
//  3. lite mode is wider (≤4 GB or ≤4 cores) and blur is off on phones (≤430px) and in lite mode;
//  4. small icon / close / Pending Jobs remove buttons get a 44 × 44 hit area without a layout jump;
//  5. contrast: no white text on #d97706 amber, no #94a3b8 / #9ca3af greys, strong focus ring.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSrc, srcFiles } from "./helpers/source.mjs";
import { isLiteDevice, LITE_MAX_MEMORY_GB, LITE_MAX_CORES } from "../src/utils/worldMotion.js";
import { cardFor, focusTargetIn, focusMachineCard } from "../src/shared/ui/focusCard.js";

const MODULE_DIRS = ["src/modules/machine-tracker", "src/modules/pending-jobs", "src/modules/trial-certificate"];
const jsxFiles = () => srcFiles().filter((p) => MODULE_DIRS.some((d) => p.startsWith(d)) && p.endsWith(".jsx"));
const css = readSrc("src/shared/ui/a11yTouch.css");
const page = readSrc("src/modules/machine-tracker/MachinePage.jsx");

// A backdrop line opens an overlay; its panel must be a FocusDialog within the next few lines.
const BACKDROP = /className="(?:[^"]*\s)?(modal-backdrop|rack-panel-backdrop|mt-report-modal|tc-form|rcs-view-backdrop|rcs-sheet-backdrop|mjs-backdrop|rp-backdrop)[\s"]/;

test("every Machine Tracker / Pending Jobs / Trial Certificate overlay uses FocusDialog", () => {
  const missing = [];
  let overlays = 0;
  for (const f of jsxFiles()) {
    const lines = readSrc(f).split("\n");
    lines.forEach((l, i) => {
      if (!BACKDROP.test(l) || /^\s*(\/\/|\*|\{\/\*)/.test(l)) return;
      overlays += 1;
      const near = lines.slice(i, i + 8).join("\n");
      if (!/<FocusDialog\b/.test(near)) missing.push(`${f}:${i + 1}`);
    });
  }
  assert.ok(overlays >= 25, `found only ${overlays} overlays — selector drifted?`);
  assert.deepEqual(missing, [], "overlay without a FocusDialog panel (Tab trap + focus restore)");
});

test("no plain <div role=\"dialog\"> is left in the three modules (Machine3DSheet uses useDialogFocus)", () => {
  const plain = [];
  for (const f of jsxFiles()) {
    const src = readSrc(f);
    if (/<div\b[^>]*role="dialog"/.test(src) && !/useDialogFocus\(/.test(src)) plain.push(f);
  }
  assert.deepEqual(plain, []);
  assert.match(readSrc("src/modules/machine-tracker/Machine3DSheet.jsx"), /useDialogFocus\(/);
});

test("both Trial Certificate modals are FocusDialogs with a name", () => {
  const tc = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.equal((tc.match(/<FocusDialog aria-label="Machine Trial Certificate"/g) || []).length, 2);
  assert.equal((tc.match(/<\/FocusDialog>/g) || []).length, 3, "two forms + the Discard ask");
  assert.match(tc, /import \{ FocusDialog \} from "\.\.\/\.\.\/shared\/ui\/useDialogFocus\.js"/);
});

test("Esc closes the file ask, rack send ask, Fill Rack and Start Production too (they have a close)", () => {
  const steps = page.slice(page.indexOf("const popupSteps = () => ["), page.indexOf("const closeTopPopupRef"));
  for (const s of ["attachAsk", "rackSendAsk", "fillSlot", "startProd", "trialCertModal", "trialCertViewModal", "finishModal", "acceptModal"]) {
    assert.match(steps, new RegExp(`\\[${s},`), `${s} missing from the Esc / Back list`);
  }
  // a pop-up opened from another one is listed first (closed first)
  assert.ok(steps.indexOf("[removeRackConfirm,") < steps.indexOf("[startProd,"));
  assert.ok(steps.indexOf("[fillSlot,") < steps.indexOf("[rackPanel,"));
  assert.ok(steps.indexOf("[rackSendAsk,") < steps.indexOf("[rackPanel,"));
});

test("after Accept / Finish & Transfer focus goes back to the machine card", () => {
  assert.match(page, /import \{ focusMachineCard \} from "\.\.\/\.\.\/shared\/ui\/focusCard\.js"/);
  assert.match(page, /afterPaint\(\(\) => \{[^\n]*\n\s*focusMachineCard\(machine\.id\);/, "Finish & Transfer success");
  assert.match(page, /afterPaint\(\(\) => \{[^\n]*\n\s*focusMachineCard\(handover\.machineId\);/, "Accept success");
});

// Tiny DOM fake for the focus helper.
function fakeDoc(cards) {
  const body = { tagName: "BODY" };
  const doc = { body, documentElement: {}, activeElement: body, dialogOpen: false };
  doc.querySelector = (sel) => (sel.includes("aria-modal") && doc.dialogOpen ? {} : null);
  doc.querySelectorAll = (sel) => cards.filter((c) => sel.includes(`"${c.mid}"`));
  return doc;
}
function fakeCard(doc, mid, { inSheet = false, button = true } = {}) {
  const attrs = {};
  const el = { mid, attrs, focused: 0,
    closest: () => (inSheet ? {} : null),
    hasAttribute: (k) => k in attrs, setAttribute: (k, v) => { attrs[k] = v; },
    focus() { el.focused += 1; doc.activeElement = el; } };
  const btn = { focused: 0, focus(o) { btn.focused += 1; btn.opts = o; doc.activeElement = btn; } };
  el.querySelector = () => (button ? btn : null);
  el.btn = btn;
  return el;
}

test("focusMachineCard focuses the card's first button, skips cards inside a sheet, never steals focus", () => {
  const cards = [];
  const doc = fakeDoc(cards);
  const ghost = fakeCard(doc, "7", { inSheet: true });
  const card = fakeCard(doc, "7");
  cards.push(ghost, card);
  assert.equal(cardFor(7, doc), card, "a card inside a pop-up is not the board card");
  const raf = globalThis.requestAnimationFrame;
  globalThis.requestAnimationFrame = (fn) => fn();
  try {
    focusMachineCard(7, { doc });
    assert.equal(card.btn.focused, 1);
    assert.deepEqual(card.btn.opts, { preventScroll: true }, "never scrolls the page");
    // focus already placed by someone else: left alone
    const other = {};
    doc.activeElement = other;
    focusMachineCard(7, { doc });
    assert.equal(card.btn.focused, 1);
    // a new sheet is open: it owns focus
    doc.activeElement = doc.body; doc.dialogOpen = true;
    focusMachineCard(7, { doc });
    assert.equal(card.btn.focused, 1);
    // no card for that machine (e.g. now in another department): nothing happens, no throw
    doc.dialogOpen = false;
    focusMachineCard(99, { doc, frames: 2 });
  } finally { globalThis.requestAnimationFrame = raf; }
  const bare = fakeCard(doc, "8", { button: false });
  assert.equal(focusTargetIn(bare), bare);
  assert.equal(bare.attrs.tabindex, "-1", "a card without a button becomes focusable from script only");
});

test("lite mode: ≤4 GB memory or ≤4 cores or Save-Data, in a browser; content never changes", () => {
  const win = { matchMedia: () => ({ matches: false }) };
  assert.equal(LITE_MAX_MEMORY_GB, 4);
  assert.equal(LITE_MAX_CORES, 4);
  assert.equal(isLiteDevice({ deviceMemory: 4, hardwareConcurrency: 8 }, win), true);
  assert.equal(isLiteDevice({ deviceMemory: 8, hardwareConcurrency: 4 }, win), true);
  assert.equal(isLiteDevice({ deviceMemory: 8, hardwareConcurrency: 8 }, win), false);
  assert.equal(isLiteDevice({ deviceMemory: 8, hardwareConcurrency: 8, connection: { saveData: true } }, win), true);
  assert.equal(isLiteDevice({ hardwareConcurrency: 8 }, win), false, "no deviceMemory (Safari / Firefox) and 8 cores: full");
  assert.equal(isLiteDevice({ deviceMemory: 2 }, undefined), true, "the old ≤2 GB rule still holds without a window");
  assert.equal(isLiteDevice({ hardwareConcurrency: 2 }, undefined), false, "Node's navigator (build machine cores) is not a phone");
});

test("blur is off on phones (≤430px) and in lite mode for every MT overlay, the header and the Trial Certificate", () => {
  const phone = css.match(/@media \(max-width: 430px\) \{([\s\S]*?)\n\}/);
  assert.ok(phone, "phone blur rule");
  for (const sel of [".mt-premium .modal-backdrop", ".mt-premium .mt-report-modal", ".mt-premium .rack-panel-backdrop",
    ".mt-premium .page-header", ".mt-premium [data-my-dashboard]", ".rcs-view-backdrop", ".rcs-sheet-backdrop", ".mjs-backdrop",
    "[data-trial-join-sheet]", ".tc-form"]) {
    assert.ok(phone[1].includes(sel), `phone blur rule misses ${sel}`);
    assert.ok(css.includes(`html.wu-lite ${sel}`), `lite blur rule misses ${sel}`);
  }
  assert.match(phone[1], /backdrop-filter: none !important; -webkit-backdrop-filter: none !important;/);
  assert.match(page, /import "\.\.\/\.\.\/shared\/ui\/a11yTouch\.css";/, "the tracker loads the pack");
});

test("44 × 44 hit area for icon / close / remove buttons via ::after (no layout change)", () => {
  assert.match(css, /width: max\(100%, var\(--hit\)\); height: max\(100%, var\(--hit\)\);/);
  assert.match(css, /--hit: 44px;/);
  for (const sel of ["button:is(.w-6, .w-7, .w-8, .w-9)", ".modal-x", 'button[aria-label="Close"]', ".pj-remove", ".tc-form button"]) assert.ok(css.includes(sel), sel);
  // the Active Builds machine cards are not touched (owner 2026-12-16 00:08)
  assert.doesNotMatch(css, /mt-card|wu-card|mt-card-actions/);
  // no width / height / padding / margin is set on the button itself
  const own = css.slice(css.indexOf("── 2."), css.indexOf("── 3."));
  assert.doesNotMatch(own.replace(/::after \{[\s\S]*?\}/, ""), /(^|[\s;{])(width|height|padding|margin|min-width|min-height):/);
  const pj = readSrc("src/modules/pending-jobs/PendingJobRows.jsx");
  const removes = (pj.match(/onClick=\{\(\) => onChange\(list\.filter\(\(_, idx\) => idx !== i\)\)\}/g) || []).length;
  assert.ok(removes >= 5);
  assert.ok((pj.match(/pj-remove/g) || []).length >= removes + 1, "every Remove button + the check-point ✕ carry pj-remove");
});

test("contrast: no white on #d97706 amber, no #94a3b8 / #9ca3af text greys, focus ring ≥ 3:1", () => {
  for (const f of jsxFiles()) {
    const src = readSrc(f);
    assert.doesNotMatch(src, /background: "#d97706", color: "#fff/i, `${f}: white on amber-600 is 3.19:1`);
    assert.doesNotMatch(src, /bg: "#d97706"/, `${f}: rack Assemble button`);
    assert.doesNotMatch(src, /"#94a3b8"|"#9ca3af"/, `${f}: grey below 4.5:1`);
  }
  assert.match(css, /:focus-visible:not\(\[data-focus-dialog\]\):not\(\[role="dialog"\]\) \{\s*outline: 2px solid #2E50D6 !important;/);
  assert.match(css, /box-shadow: 0 0 0 4px rgba\(46, 80, 214, 0\.35\) !important;/);
  assert.match(css, /outline-color: #8FA6FF !important;/, "dark theme ring");
});

test("Trial Certificate: Esc on a Standard form with changes asks Keep editing / Discard (no browser dialog)", () => {
  const tc = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(tc, /const \[discardAsk, setDiscardAsk\] = useState\(false\);/);
  assert.match(tc, /dirty: \(\) => !isSrm && \(dirtyRef\.current \|\| !!String\(narration \|\| ""\)\.trim\(\)\)/);
  // capture phase, so it runs before the Machine Tracker's Esc list closes the form
  assert.match(tc, /window\.addEventListener\("keydown", onKey, true\);/);
  assert.match(tc, /if \(!st\.dirty\(\)\) return;\s*\n\s*e\.stopImmediatePropagation\(\); e\.preventDefault\(\); setDiscardAsk\(true\);/);
  assert.match(tc, /if \(st\.busy( \|\| st\.videoBusy)?\) \{ e\.stopImmediatePropagation\(\);/, "Esc never closes the form while it saves (2027-01-02 #788 L2: nor while the video uploads)");
  assert.match(tc, />Keep editing<\/button>/);
  // 2026-12-21 (owner 18:15): Discard also drops the phone draft (TcPhoneEasy) before closing.
  assert.match(tc, /onClick=\{\(\) => \{ setDiscardAsk\(false\);( if \(easy\) easy\.clearStdDraft\(easy\.tcDraftId\(machine\.id, currentUser\)\);)? onClose\(\); \}\} data-tc-discard/);
  assert.doesNotMatch(tc, /window\.confirm\(/);
});

test("Trial Certificate: every Standard-form input has an accessible name", () => {
  const tc = readSrc("src/modules/trial-certificate/TrialCertificateModal.jsx");
  const fill = tc.slice(0, tc.indexOf("export function TrialCertificatePrintModal"));
  // each <input ...> tag (up to its closing />) must carry aria-label, or sit inside a <label>
  const tags = fill.match(/<input\b[\s\S]*?\/>/g) || [];
  assert.ok(tags.length >= 12);
  const unnamed = tags.filter((t) => !/aria-label/.test(t) && !/data-cert-confirm/.test(t));
  assert.deepEqual(unnamed, []);
  assert.match(fill, /aria-label=\{`Khakhra \$\{label\} – \$\{sl\}`\}/);
  assert.match(css, /\.tc-form label > input\[type="checkbox"\] \{ width: 24px !important; height: 24px !important; \}/);
});

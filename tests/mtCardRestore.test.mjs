// Owner 2026-12-16 00:08 / 00:12: the Active Builds machine card was good BEFORE PR #640 — bring the
// earlier card back and only polish it; every button must be VISIBLE on the card ("he will never open a
// More menu"), in tidy groups with equal heights, on laptop and phone. Nothing hidden or removed.
// This test fails on the #640 card (⋯ More menu, 6-stop journey, "Mark jobs done").
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const CSS = read("src/modules/machine-tracker/mtPolish.css");
const STEP = read("src/modules/machine-tracker/CardStepper.jsx");   // the card stepper, moved out of MachinePage (size cap)
const row = (() => {
  const i = MP.indexOf('<div className="mt-card-actions');
  const j = MP.indexOf("{/* ── Stage History + Phase B pending items + attachments ── */}", i);
  assert.ok(i > 0 && j > i, "card action row found");
  return MP.slice(i, j);
})();

test("no ⋯ More menu on the machine card — the component and its hooks are gone", () => {
  assert.doesNotMatch(MP, /CardMoreMenu|data-card-more/);
  assert.ok(!existsSync(new URL("../src/modules/machine-tracker/CardMoreMenu.jsx", import.meta.url)));
  assert.doesNotMatch(CSS, /mt-more/);
});

test("every card action sits directly in the visible action row, in the earlier order", () => {
  const hooks = [
    "Report Issue",                       // work
    "data-card-hold={machine.id}",        // ON HOLD
    "data-card-delete={machine.id}",      // Delete
    "Finish & Transfer →",
    "data-card-jobs={machine.id}",        // Pending Jobs · N (drawer)
    "data-card-jobs-done={machine.id}",
    "data-card-customer-report={machine.id}",
    "<PendingJobsButton machine={machine}",
    "<MachineSerialsButton machine={machine}",
    '{isExpanded ? "Hide" : "History"}',
  ];
  let last = -1;
  for (const h of hooks) {
    const at = row.indexOf(h);
    assert.ok(at > last, `${h} is in the card row, after the one before it`);
    last = at;
  }
  // same gates as before #640
  assert.match(row, /\{!isComplete && \(machine\.holdActive \? canReleaseMachine\(machine\) : canHoldMachine\(machine\)\) && \(/);
  assert.match(row, /currentUser\?\.role === "super_admin" && onDeleteMachine && machine\.stage !== "BOM Issued"/);
  assert.match(row, /onRaisePendingItem && canDo\("machines","accept"\)/);
  assert.match(row, /\{canOpenRep\("customer"\) && \(/);
});

test("earlier labels: Pending Jobs · N and Pending Jobs · all done (not 'Mark jobs done')", () => {
  assert.match(row, /`Pending Jobs · \$\{machineOpenAll\.length\}`/);
  assert.match(row, /Pending Jobs · all done \(/);
  assert.doesNotMatch(MP, /Mark jobs done|Mark done · /);
});

test("earlier 4-step stepper Mechanical → Electrical → Trial → Ready, with the Assembly line", () => {
  assert.doesNotMatch(MP, /JourneyPreStops|journeyIndex\(/);
  assert.ok(!existsSync(new URL("../src/modules/machine-tracker/JourneyPreStops.jsx", import.meta.url)));
  assert.match(MP, /\{!isFloorLogin && \(\s*<CardStepper dispIdx=\{dispIdx\} held=\{!!cardHold\} flags=\{tl\} mid=\{machine\.id\} jobs=\{machineOpenAll\.length\} onJobs=\{\(\) => setJobsSheet\(machine\.id\)\} machineStage=\{machine\.stage\} \/>/);
  assert.match(STEP, /\{DISPLAY_STAGES\.map\(\(stage, idx\) => \{/);
  assert.match(STEP, /data-step-glide=\{dispIdx\}/);
  assert.match(STEP, /done && !current \? "✓" : idx \+ 1\}/);
  assert.match(STEP, /Assembly in progress — production stages start at Mechanical\./);
  assert.match(STEP, /BOM issued — production starts at Mechanical\./);
  assert.match(STEP, /<OffTimelineHoldPill flags=\{flags\} mid=\{mid\} \/>/);
  assert.doesNotMatch(CSS, /mt-jlabel:not\(\.is-now\)\s*\{\s*visibility: hidden/, "no stage name is hidden on a phone");
});

test("polish: tidy groups main · work · records · danger, equal heights, Delete last and red", () => {
  for (const [hook, act] of [["data-card-release-hold={machine.id}", "main"], ["data-card-delete={machine.id}", "danger"],
    ["data-card-customer-report={machine.id}", "records"], ["data-card-history={machine.id}", "records"]])
    assert.match(row, new RegExp(`${hook.replace(/[{}.()]/g, "\\$&")} data-act="${act}"`), `${hook} is in group ${act}`);
  assert.match(row, /openFinishModal\(machine\)\} data-act="main"/);
  assert.equal((row.match(/className="mt-act-sep"/g) || []).length, 3, "three layout breaks between four groups");
  assert.match(CSS, /> \[data-act="main"\] \{ order: 10; \}/);
  assert.match(CSS, /> \[data-act="danger"\] \{ order: 40; margin-left: auto !important; \}/);
  assert.match(CSS, /\{\s*min-height: 40px; display: inline-flex;[^}]*border-radius: 10px !important; font-size: 13px !important;/, "one height, radius and size for every action");
  assert.match(CSS, /\.mt-act-sep \{ flex: 0 0 100%; height: 0; \}/, "phone: each group on its own row");
  // Delete red comes from the theme text token (dark #FF8F86, 7.8:1) — never a fixed red (2.4:1 in dark mode)
  assert.match(CSS, /\[data-act="danger"\] \{\s*color: var\(--p-badTx, #b42318\) !important;/);
  const ws = read("src/world-ui.css");
  assert.match(ws, /--p-badTx: #FF8F86;/, "dark theme defines a light red text token");
  assert.doesNotMatch(CSS, /\[data-act="danger"\] \{[^}]*color: #/, "no fixed hex text colour on Delete");
  // nothing hidden by the polish
  assert.doesNotMatch(CSS, /mt-card-actions[^{]*\{[^}]*(display:\s*none|visibility:\s*hidden)/);
});

test("polish: one colour for the open-jobs count (amber), zero is calm, CRITICAL one red chip", () => {
  assert.match(CSS, /> \[data-card-jobs\]:not\(\[data-card-issues\]\),[\s\S]*?\.mjs-card-btn\.is-hold\.has \{\s*background: var\(--p-warnBg/);
  assert.match(CSS, /\.mjs-card-btn\.is-hold:not\(\.has\) \{\s*background: var\(--p-s1/);
  assert.match(CSS, /\.mjs-crit,\s*html body \.mt-premium \[data-job-critical-chip\] \{[^}]*--p-badTx/);
});

test("ON HOLD stop on the stepper uses the theme red text token (AA in light and dark)", () => {
  assert.match(STEP, /data-stage-held=\{heldHere \? "" : undefined\}>\s*\{heldHere \? "⏸"/);
  assert.match(STEP, /className="mt-step-label /, "the held label follows the held circle");
  assert.match(CSS, /\.mt-card-stages \[data-stage-held\],\s*html body \.mt-premium \.mt-card-stages \[data-stage-held\] \+ \.mt-step-label \{ color: var\(--p-badTx, #B91C1C\) !important; \}/);
});

test("polish: name / serial / timer hierarchy with tabular numbers", () => {
  assert.match(MP, /className="mt-card-name /);
  assert.match(MP, /className="mt-card-sn /);
  assert.match(MP, /`mt-card-timer /);
  assert.match(CSS, /\.mt-card-name \{ font-size: 16px; font-weight: 800;/);
  assert.match(CSS, /\.mt-card-sn \{[^}]*tabular-nums/);
  assert.match(CSS, /\.mt-card-timer \{[^}]*tabular-nums/);
});

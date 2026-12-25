// Owner 2026-12-16 00:08 / 00:12: the Active Builds machine card was good BEFORE PR #640 — bring the
// earlier card back and only polish it; every button must be VISIBLE on the card ("he will never open a
// More menu"), in tidy groups with equal heights, on laptop and phone. Nothing hidden or removed.
// This test fails on the #640 card (⋯ More menu, 6-stop journey). Since 2026-12-17 10:56 (owner) the drawer
// button is named "Mark jobs done · N" again, inside the one Jobs row (review item 4).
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

// 2026-12-17 11:15 (owner: "TO JITNI GALTI DIKH RAHI HE VO SAB THIK KAR DO ..."): the DOM order is now the order you
// SEE — main (hold badge, Release hold, Finish, Accept) · Report Issue · Put on hold · Jobs row · records · Delete last.
test("every card action sits directly in the visible action row, DOM order = visual order", () => {
  const hooks = [
    "data-card-hold-badge={machine.id}",  // main: ON HOLD status badge
    "data-card-release-hold={machine.id}",// main: Release hold
    "Finish & Transfer →",                 // main: fallback when the next department is unknown (else "Finish → <Dept>")
    "data-card-accept={h.id}",            // main: Accept into <Dept>
    '<AlertOctagon size={16} aria-hidden="true" />Report Issue', // work
    "data-card-hold={machine.id}",        // Put on hold
    "data-card-jobs-row={machine.id}",    // 2026-12-17 10:56 (owner, item 4): the one Jobs row
    "data-card-jobs={machine.id}",        // Mark jobs done · N (drawer)
    "data-card-jobs-done={machine.id}",
    "<PendingJobsButton machine={machine}", // View pending (N) (sheet) — inside the Jobs row
    "data-card-customer-report={machine.id}",
    "<MachineSerialsButton machine={machine}",
    '{isExpanded ? "Hide" : "History"}',
    "data-card-delete={machine.id}",      // Delete, last
  ];
  let last = -1;
  for (const h of hooks) {
    const at = row.indexOf(h);
    assert.ok(at > last, `${h} is in the card row, after the one before it`);
    last = at;
  }
  // same gates as before #640
  // the same hold gate as before, split in two so each button sits where it is seen:
  // (machine.holdActive ? canReleaseMachine(machine) : canHoldMachine(machine))
  assert.match(row, /\{!isComplete && machine\.holdActive && canReleaseMachine\(machine\) && \(\s*<button data-needs-net type="button" data-card-release-hold=/);
  assert.match(row, /\{!isComplete && !machine\.holdActive && canHoldMachine\(machine\) && \(\s*<button data-needs-net type="button" data-card-hold=/);
  assert.match(row, /currentUser\?\.role === "super_admin" && onDeleteMachine && machine\.stage !== "BOM Issued"/);
  assert.match(row, /onRaisePendingItem && canDo\("machines","accept"\)/);
  assert.match(row, /\{canOpenRep\("customer"\) && \(/);
});

// 2026-12-17 10:56 (owner: "LIVE K LIA HA HE", review items 1 + 4) — the owner now approved new names:
// one name per action for every role and distinct verbs for the two jobs buttons. Replaces the
// 2026-12-16 check that kept "Pending Jobs · N" / "Pending Jobs · all done".
test("one name per action: Put on hold, Release hold, Accept into <Dept>, Finish → <Dept>; jobs: Mark jobs done · N / View pending (N)", () => {
  assert.match(row, /<LeadIcon e="⏸" \/>Put on hold\n/);
  assert.match(row, /<LeadIcon e="▶" \/>Release hold\{/);
  assert.match(row, /\{h\.toDepartment \? `Accept into \$\{h\.toDepartment\}` : "Accept"\}/);
  assert.match(row, /\? `Finish → \$\{nextDepartment\(machine\.currentDepartment \|\| machine\.stage\)\}` : "Finish & Transfer →"\}/);
  assert.match(row, /\{`Mark jobs done · \$\{machineOpenAll\.length\}`\}/);
  assert.match(row, /All jobs done · \{/);
  assert.doesNotMatch(row, />ON HOLD\n|Release ON HOLD\n|✓ Accept Machine|Pending Jobs · /, "no old button names on the card");
  // the red ON HOLD status badge keeps its text (only the action button was renamed)
  assert.match(row, /data-card-hold-badge=\{machine\.id\}[\s\S]*?<LeadIcon e="⏸" \/>ON HOLD\{machine\.holdReason/);
});

test("earlier 4-step stepper Mechanical → Electrical → Trial → Ready, with the Assembly line", () => {
  assert.doesNotMatch(MP, /JourneyPreStops|journeyIndex\(/);
  assert.ok(!existsSync(new URL("../src/modules/machine-tracker/JourneyPreStops.jsx", import.meta.url)));
  assert.match(MP, /\{!isFloorLogin && \(\s*<CardStepper dispIdx=\{dispIdx\} held=\{!!cardHold\} flags=\{tl\} mid=\{machine\.id\} jobs=\{machineOpenAll\.length\} onJobs=\{\(\) => setJobsSheet\(machine\.id\)\} machineStage=\{machine\.stage\} finished=\{!!isComplete\} \/>/);   // 2026-12-24 (leftover F): Ready card = one green
  assert.match(STEP, /\{DISPLAY_STAGES\.map\(\(stage, idx\) => \{/);
  assert.match(STEP, /data-step-glide=\{dispIdx\}/);
  assert.match(STEP, /done && !current \? "✓" : idx \+ 2\}/);   // 2026-12-23 (owner 18:22, MT audit fix 10): Assembly is step 1, so Mechanical is 2
  assert.match(STEP, /data-card-step="Assembly"/);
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

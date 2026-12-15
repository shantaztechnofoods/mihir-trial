// Machine Tracker UI polish, batch 1 (owner 2026-12-15 17:48: "basic problems ... minor
// animations UI, you do it"; logic unchanged). One test per finding, so none comes back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MT_JOURNEY, MT_JOURNEY_TEXT, journeyIndex, isPreStop } from "../src/modules/machine-tracker/mtPolish.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const CSS = read("src/modules/machine-tracker/mtPolish.css");
const slice = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, a); const j = src.indexOf(b, i); assert.ok(j > i, b); return src.slice(i, j); };

test("MT-04: the journey is Rack → Assembly → Mechanical → Electrical → Trial → Ready (display only)", () => {
  assert.deepEqual(MT_JOURNEY, ["Rack", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"]);
  assert.equal(MT_JOURNEY_TEXT, "Rack → Assembly → Mechanical → Electrical → Trial → Ready");
  assert.equal(journeyIndex("BOM Issued"), 0);
  assert.equal(journeyIndex("Assembly"), 1);
  assert.equal(journeyIndex("Mechanical"), 2);
  assert.equal(journeyIndex("Ready"), 5);
  assert.equal(journeyIndex("Nonsense"), -1);
  assert.ok(isPreStop(0) && isPreStop(1) && !isPreStop(2) && !isPreStop(-1));
  assert.match(MP, /subtitle="Rack → Assembly → Mechanical → Electrical → Trial → Ready"/);
  assert.match(MP, /<JourneyPreStops jIdx=\{jIdx\}/, "the card stepper draws Rack and Assembly before the production stages");
  assert.match(MP, /data-step-glide=\{jIdx\}/, "the stepper glide counts the whole journey");
  assert.match(MP, /done && !current \? "✓" : idx \+ 3\}/, "production stops are numbered 3-6 after Rack 1 and Assembly 2");
  assert.doesNotMatch(MP, /production stages start at Mechanical/, "no more empty bar + note for a machine in Assembly");
});

test("MT-03 / P-01: Delete, Report Issue, Put ON HOLD, Customer report, serials, History sit in ⋯ More; the gates are unchanged", () => {
  const more = slice(MP, "<CardMoreMenu mid={machine.id}>", "</CardMoreMenu>");
  for (const hook of ["Report Issue", "data-card-hold={machine.id}", "data-card-jobs={machine.id}", "data-card-jobs-done={machine.id}",
    "data-card-customer-report={machine.id}", "<MachineSerialsButton machine={machine}", '{isExpanded ? "Hide" : "History"}', "data-card-delete={machine.id}"])
    assert.ok(more.includes(hook), `${hook} is inside the More menu`);
  // same gates as before the move
  assert.match(more, /currentUser\?\.role === "super_admin" && onDeleteMachine && machine\.stage !== "BOM Issued"/);
  assert.match(more, /onRaisePendingItem && canDo\("machines","accept"\)/);
  assert.match(more, /\{canOpenRep\("customer"\) && \(/);
  assert.ok(more.indexOf("data-card-delete") > more.indexOf("History"), "Delete is the last action");
  assert.match(CSS, /\.mt-more-panel > \[data-card-delete\] \{\s*order: 99;[^}]*border-top/, "Delete last, behind a divider");
  // the primary actions stay on the card
  const row = slice(MP, 'className="mt-card-actions', "<CardMoreMenu mid={machine.id}>");
  for (const keep of ["Finish & Transfer →", "data-card-accept={h.id}", "data-card-release-hold={machine.id}", "data-card-report={machine.id}", "<PendingJobsButton machine={machine}"])
    assert.ok(row.includes(keep), `${keep} stays visible on the card`);
});

test("MT-02: one visible pending-jobs entry on the card; the drawer view is 'Mark jobs done' inside More", () => {
  const row = slice(MP, 'className="mt-card-actions', "<CardMoreMenu mid={machine.id}>");
  assert.doesNotMatch(row, /data-card-jobs=\{machine\.id\}/);
  assert.doesNotMatch(MP, /`⏳ Pending Jobs · \$\{machineOpenAll\.length\}`/, "no second, emoji-led 'Pending Jobs ·' button");
  assert.match(MP, /`Mark jobs done · \$\{machineOpenAll\.length\}`/);
});

test("More menu: accessible disclosure, children stay mounted, Escape closes, reduced motion", () => {
  const src = read("src/modules/machine-tracker/CardMoreMenu.jsx");
  assert.match(src, /aria-expanded=\{open\}/);
  assert.match(src, /aria-controls=\{panelId\}/);
  assert.match(src, /aria-label="More actions"/);
  assert.match(src, /hidden=\{!open\}/, "closed = hidden attribute, so the Serials sheet it owns stays mounted");
  assert.match(src, /e\.key !== "Escape"/);
  assert.match(src, /btnRef\.current\?\.focus\(\)/, "focus returns to the ⋯ button");
  assert.match(CSS, /\.mt-more-panel \{[^}]*animation: mtMoreIn \.18s ease-out/);
  assert.match(CSS, /prefers-reduced-motion: reduce\)[\s\S]*\.mt-card-actions \.mt-more-panel \{ animation: none; \}/);
});

test("MT-01: a summary tile tap scrolls the list header into view (motion-safe)", () => {
  assert.match(MP, /setMtTab\(c\.tab\); jumpToList\(\);/);
  const js = read("src/modules/machine-tracker/mtPolish.js");
  assert.match(js, /prefers-reduced-motion: reduce/);
  assert.match(js, /behavior: reduced\(\) \? "auto" : "smooth"/);
  assert.match(js, /\[data-view-header\]/);
});

test("MT-05: one word per rack state and the tile says what it counts", () => {
  const c = read("src/modules/machine-tracker/constants.js");
  assert.match(c, /set:\s+\{ label: "Filled",/);
  assert.match(c, /assembled:\s+\{ label: "Assembled",/);
  assert.doesNotMatch(MP, /"Ready for Assembly"|"Assembly complete"/);
  assert.match(MP, /label: "Waiting release",\s+value: onRackMachines\.length,/);
});

test("MT-07: timeline pending pill 28 px / 12 px with AA amber; Awaiting accept darker", () => {
  assert.match(CSS, /\.mt-tl-jobs \{\s*min-height: 28px;[^}]*font-size: 12px;[^}]*color: #92400e;/);
  assert.match(MP, /className="mt-tl-jobs"/);
  assert.match(MP, /mt-await-pill[\s\S]{0,140}color: "#92400e"/);
});

test("MT-09: the Machine Tracker sticky header has a solid backing", () => {
  assert.match(CSS, /\.mt-premium > \.page-header \{ background: var\(--g-env-solid/);
  assert.match(MP, /import "\.\/mtPolish\.css";/);
});

test("MT-11: the signature counts the moment the pen lifts; Save Signature still works", () => {
  const pad = read("src/shared/ui/SignaturePad.jsx");
  assert.match(pad, /onInk = null/);
  assert.match(pad, /if \(onInk && all\.length\) onInk\(toSvg\(all\)\);/);
  assert.match(pad, /onSave\(toSvg\(strokes\)\);/, "Save Signature stores the same SVG as before");
  assert.match(MP, /onInk=\{\(svg\) => setField\(\{ sigSvg: svg, sigLive: !!svg, error: "" \}\)\}/);
  assert.match(MP, /Signed ✓ — you can confirm now/);
  // the accept handler still demands a signature (rule 16) — untouched
  assert.match(MP, /if \(!sigSvg\) \{/);
});

test("MT-12 / P-07: Trial Certificate phone step bar has named 44 px chips; Trial Date has a name", () => {
  const f = read("src/modules/trial-certificate/TcPhoneForm.jsx");
  const bar = slice(f, "export function TcPhoneStepBar", "// One number box");
  assert.match(bar, /aria-label="Certificate steps"/);
  assert.match(bar, /min-h-\[44px\]/);
  assert.match(bar, /\{sl\}\n\s*<\/button>/, "each chip shows its step name");
  assert.match(bar, /data-tc-step-dot=\{sid\} data-state=\{st\}/);
  assert.match(bar, /\{f\.done\}\/\{f\.total\} filled/, "the count says what it counts");
  assert.match(read("src/modules/trial-certificate/TrialCertificateModal.jsx"), /type="date" value=\{cert\.trialDate\} aria-label="Trial Date"/);
});

test("MT-14: no emoji glyph left on the card buttons (🔖 is a line icon)", () => {
  assert.match(read("src/shared/components/LeadIcon.jsx"), /"🔖": Tag/);
  assert.doesNotMatch(MP, /🛑 ON HOLD/);
  assert.doesNotMatch(MP, /`⚠ \$\{machineOpenItems\.length\} open issue/);
});

test("MT-17: the search box has an accessible name", () => {
  assert.match(MP, /placeholder="Search machine or serial no\." aria-label="Search machine or serial number"/);
});

test("MT-18: on a closed day the timer pill itself says paused", () => {
  assert.match(MP, /closedToday && !t\.isOverrun \? " mt-timer-paused" : ""/);
  assert.match(MP, /Paused — closed day \(timers count working days only\)/);
  assert.match(MP, /\{closedToday \? " · paused" : ""\}/);
});

test("MT-20: card actions are 40 px on desktop and 44 px on touch", () => {
  assert.match(CSS, /@media \(min-width: 768px\) \{[\s\S]*?\.mt-card-actions > button,[\s\S]*?min-height: 40px;/);
  assert.match(CSS, /@media \(pointer: coarse\) \{\s*\.mt-premium \.mt-card-actions button, \.mt-premium \.mt-card-actions select \{ min-height: 44px; \}/);
});

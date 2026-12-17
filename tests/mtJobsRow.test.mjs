// Owner 2026-12-17 10:56 IST ("LIVE K LIA HA HE"): review items 1 and 4 (/notes/mt-final/review.md).
//  1. One name per action on every Machine Tracker card, for every role:
//     Put on hold · Release hold · Accept into <Dept> · Finish → <Dept> (fallback "Finish & Transfer →").
//  4. One amber "Jobs" row per card: the open-issue summary, "Mark jobs done · N" (checklist drawer),
//     Missing parts, "All jobs done · N" and "View pending (N)" (sheet) together; a zero count is muted,
//     never hidden; the stepper's "N pending" chip gets a 44 px tap area on a phone.
// Copy and layout only: the same buttons, gates and handlers as before.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { nextStepFor } from "../src/modules/machine-tracker/mtUx.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const SHEET = read("src/modules/machine-tracker/MachineJobsSheet.jsx");
const CSS = read("src/modules/machine-tracker/mtPolish.css");

const between = (src, a, b) => {
  const i = src.indexOf(a); const j = src.indexOf(b, i + a.length);
  assert.ok(i >= 0 && j > i, `found ${a}`);
  return src.slice(i, j);
};

test("item 1: staff next step for a held machine is 'Release hold' (was 'Resume')", () => {
  assert.deepEqual(nextStepFor({ held: true, canResume: true }), { kind: "resume", label: "Release hold" });
  assert.match(MP, /<NextStepButton step=\{\{ kind: "resume", label: "Release hold" \}\} data-staff-release-hold=\{m\.id\}/);
  assert.doesNotMatch(MP, /label: "Resume"/);
});

test("item 1: staff wording kept — Put on hold, Accept into <Dept>, Finish → <Dept>", () => {
  assert.match(MP, /data-staff-hold=\{m\.id\}[\s\S]{0,200}?Put on hold/);
  assert.match(MP, /step=\{\{ kind: "accept", label: `Accept into \$\{h\.toDepartment\}` \}\} data-staff-accept=\{h\.id\}/);
  assert.match(MP, /Finish → \{next\}/);
});

test("item 1: admin card buttons use the same names; the hold STATUS badge keeps 'ON HOLD'", () => {
  const hold = between(MP, "data-card-hold={machine.id}", "</button>");
  assert.match(hold, /<LeadIcon e="⏸" \/>Put on hold/);
  const rel = between(MP, "data-card-release-hold={machine.id}", "</button>");
  assert.match(rel, /<LeadIcon e="▶" \/>Release hold/);
  const acc = between(MP, "data-card-accept={h.id}", "</button>");
  assert.match(acc, /\{h\.toDepartment \? `Accept into \$\{h\.toDepartment\}` : "Accept"\}/);
  const fin = between(MP, "onClick={() => openFinishModal(machine)} data-act=\"main\"", "</button>");
  assert.match(fin, /`Finish → \$\{nextDepartment\(machine\.currentDepartment \|\| machine\.stage\)\}` : "Finish & Transfer →"/);
  assert.doesNotMatch(fin, /Send to →/, "floor logins see the same name");
  const badge = between(MP, "data-card-hold-badge={machine.id}", "</span>");
  assert.match(badge, /<LeadIcon e="⏸" \/>ON HOLD\{machine\.holdReason/);
});

test("item 4: admin card — one Jobs row holds every pending-jobs control, same gates", () => {
  const rowJsx = between(MP, '<div className="mt-jobs-row" data-card-jobs-row={machine.id}', "{isComplete && machine.trialCertificate && (");
  for (const hook of ['className="mt-jobs-label">Jobs', "data-card-jobs-sum={machine.id}", "data-card-jobs={machine.id}",
    "data-card-missing={machine.id}", "data-card-jobs-done={machine.id}", "<PendingJobsButton machine={machine} count={machineOpenAll.length}"])
    assert.ok(rowJsx.includes(hook), `${hook} is inside the Jobs row`);
  assert.match(rowJsx, /\{`Mark jobs done · \$\{machineOpenAll\.length\}`\}/);
  assert.match(rowJsx, /All jobs done · \{/);
  // gates unchanged
  assert.match(rowJsx, /\{machineOpenAll\.length > 0 && \(\s*<button type="button" data-card-jobs=/);
  assert.match(rowJsx, /\{notIssuedOpenFor\(machine\)\.length > 0 && \(/);
  assert.match(rowJsx, /\{machineOpenAll\.length === 0 && \(pendingHandoverItems \|\| \[\]\)\.some\(\(p\) => sameId\(p\.machineId, machine\.id\)\) && \(/);
  assert.equal((MP.match(/<PendingJobsButton machine=\{machine\}/g) || []).length, 1, "View pending (N) appears once on the card");
});

test("item 4: staff card — Mark jobs done · N and View pending (N) share one Jobs row", () => {
  const rowJsx = between(MP, '<div className="mt-jobs-row is-staff" data-staff-jobs-row={m.id}', "</div>");
  assert.match(rowJsx, /data-staff-jobs=\{m\.id\} onClick=\{\(\) => setJobsDrawer\(m\.id\)\}/);
  assert.match(rowJsx, /Mark jobs done · \{jobs\.length\}/);
  assert.match(rowJsx, /<PendingJobsButton machine=\{m\} count=\{jobs\.length\}/);
  assert.doesNotMatch(MP, /open job\{jobs\.length === 1/);
});

test("item 4: the sheet button reads 'View pending (N)'; distinct from the drawer verb", () => {
  assert.match(SHEET, /<LeadIcon e="⏳" \/>View pending \(\{count\}\)/);
  assert.doesNotMatch(SHEET, />Pending jobs \(\{count\}\)/);
});

test("item 4 CSS: amber band, zero muted but visible, 44 px stepper tap area on a phone", () => {
  assert.match(CSS, /\.mt-jobs-row \{\s*display: flex;[^}]*background: var\(--p-warnBg/);
  assert.match(CSS, /\.mt-jobs-row\[data-jobs-open="0"\] \{ background: var\(--p-s2/);
  assert.match(CSS, /\.mt-jobs-row > \.mjs-card-btn:not\(\.has\) \{\s*color: var\(--p-tx2/);
  assert.match(CSS, /\.mt-card-actions > \.mt-jobs-row \{ order: 22; flex: 0 1 auto; max-width: 100%;/);   // one cluster in the work row on a laptop
  assert.match(CSS, /\.mt-card-actions > \.mt-jobs-row \{ flex: 1 1 100%; \}/);   // its own full row on a phone
  assert.match(CSS, /\.mt-card-stages \.mt-tl-jobs::before \{[^}]*height: 44px; min-width: 44px;/);
  assert.doesNotMatch(CSS, /mt-jobs-row[^{]*\{[^}]*(display:\s*none|visibility:\s*hidden|opacity:\s*0)/, "nothing in the Jobs row is hidden");
  // MT-07 look kept: the chip itself is still 28 px / 12 px
  assert.match(CSS, /\.mt-card-stages \.mt-tl-jobs \{\s*min-height: 28px;/);
});

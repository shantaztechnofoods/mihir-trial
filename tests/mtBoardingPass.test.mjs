// Machine Tracker item 6 (owner 2026-12-15 23:20, UI only): the Finish & Transfer and Accept sheets
// open on a "boarding pass". Pins: the pass is display only, every field / button / gate of both
// sheets is still there, the "✓ Sent to" stamp runs only after a successful save, reduced motion.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const BP = read("src/modules/machine-tracker/BoardingPass.jsx");
const CSS = read("src/modules/machine-tracker/boardingPass.css");
const slice = (src, a, b) => { const i = src.indexOf(a); assert.ok(i >= 0, a); const j = src.indexOf(b, i); assert.ok(j > i, b); return src.slice(i, j); };
const finishSheet = slice(MP, "{/* ── Phase A — Finish & Transfer modal ── */}", "{/* ── Migration 032 — Trial Certificate");
const acceptSheet = slice(MP, "{/* ── Phase A — Accept modal (password re-auth + signature) ── */}", "{/* ── Migration 028 — During-Work checklist modal");

test("Finish & Transfer: the boarding pass shows From → To, model + serial, Target / Actual / Status and chips", () => {
  assert.match(finishSheet, /<FocusDialog aria-labelledby="mt-finish-title" className="bp-dialog /);
  assert.match(finishSheet, /<FinishPass machine=\{machine\} name=\{machine\.bomLabel/);
  assert.match(finishSheet, /fromDepartment=\{fromDepartment\}/);
  assert.match(finishSheet, /toLabel=\{rackReturn \? "Returns to" : "To"\} to=\{rackReturn \? `Rack \$\{slotLabel\(machine\.rackSlot\)\}` : toDepartment\}/);
  assert.match(finishSheet, /expectedMin=\{expectedMin\} actualMinutes=\{actualMinutes\} overrunMinutes=\{overrunMinutes\} isOverrun=\{isOverrun\}/);
  assert.match(finishSheet, /openN=\{\(pendingHandoverItems \|\| \[\]\)\.filter\(\(p\) => sameId\(p\.machineId, machine\.id\) && pendingItemIsOpen\(p\)\)\.length\}/, "the machine's open jobs, as on its card");
  assert.match(BP, /data-bp-pending>\{openN \? `\$\{openN\} open job/);
  assert.match(finishSheet, /owedN=\{cleanPendingJobs\(finishModal\.owedItems \|\| \[\]\)\.length\}/);
  const fp = slice(BP, "export function FinishPass", "\n}\n");
  for (const k of ['<BoardingPass kind="finish" model={machine.bomKey}', 'serial={machine.serialNo || ""}', 'k: "Target", v: formatDuration(expectedMin)',
    'k: "Actual", v: formatDuration(actualMinutes)', "`Delay ${formatDuration(overrunMinutes)}`", '"On time"', "<ChecklistChip", "<OpenJobsChip openN={openN} />", "data-bp-new-pending"])
    assert.ok(fp.includes(k), k);
  // the e2e pending-part-or-comment keeps the old short labels From / To / Time on the Transfer popup
  assert.ok(fp.includes('statsLabel="Time"'), "the Time label stays");
  assert.match(BP, /statsLabel && stats\.length > 0 \? <div className="bp-stats-k">\{statsLabel\}<\/div>/);
  assert.match(BP, /data-bp-checklist>Checklist · \{ckTotal - ckLeft\} of \{ckTotal\} done/);
});

test("Finish & Transfer: every existing field, hook, button and gate is unchanged", () => {
  for (const hook of ['id="mt-finish-title"', "data-wu-progress", "data-draft-restored", "data-transfer-delay", "Delay reason (required)",
    "data-transfer-checklist", "<ChecklistBulkBar", "<ChecklistRows answers={finishModal.answers}", "data-transfer-pending",
    "Anything still pending from {fromDepartment}?", 'addLabel="+ Add Pending Item"', "data-finish-left", "Cancel",
    "onClick={submitFinishTransfer} data-finish-confirm disabled={transferBusy || (isOverrun && !narration.trim())}",
    "`Finish & Transfer → ${toDepartment}`", "`✓ Assembled · Return to ${slotLabel(machine.rackSlot)}`", '"Finish Assembly · Return to Rack"'])
    assert.ok(finishSheet.includes(hook), hook);
  assert.doesNotMatch(finishSheet, /<canvas|SignaturePad/, "Transfer still asks for no signature");
});

test("Accept: the boarding pass uses the board's accept clock; every field, hook and gate is unchanged", () => {
  assert.match(acceptSheet, /<FocusDialog aria-labelledby="mt-accept-title" className="bp-dialog /);
  assert.match(acceptSheet, /<AcceptPass handover=\{handover\} machine=\{machineOfHandover\(handover\)\}/);
  assert.match(acceptSheet, /timing=\{acceptTiming\(handover, nowTick, undefined, machineOfHandover\(handover\)\)\}/);
  assert.match(acceptSheet, /late=\{acceptLateNow\(handover\)\} signed=\{!!sigSvg\}/);
  const ap = slice(BP, "export function AcceptPass", "\n}\n");
  for (const k of ['<BoardingPass kind="accept"', 'k: "Window"', 'k: "Waiting"', '"Accept overdue" : "On time"',   /* 2026-12-23 (owner 11:26, MT audit M12): an overdue hand-over is "Accept overdue", never "On hold" */ "data-bp-signed"]) assert.ok(ap.includes(k), k);
  for (const hook of ["Accept into {handover.toDepartment}", "data-wu-progress", "data-late-reasons", "Reason for late acceptance",
    "data-accept-as", "data-accept-people", "data-accept-main", "data-accept-add", "data-accept-signature", "<SignaturePad",
    "Signature saved", "Re-sign", "<AcceptStillPending", "data-accept-checklist", "acceptMayRaisePending(handover.toDepartment) && (",
    "data-accept-pending", "data-accept-left", "Cancel", "data-accept-confirm data-needs-net onClick={submitAcceptHandover}",
    "disabled={busy || !online || !sigSvg || (acceptDeptEmps.length > 0 && selectedTeam.filter(Boolean).length === 0) || (workflow.require_password_at_accept && !password)}",
    '"Verify & Accept" : "Confirm Acceptance"'])
    assert.ok(acceptSheet.includes(hook), hook);
});

test("The pass is display only: no handler, store, setState or permission inside BoardingPass.jsx", () => {
  assert.doesNotMatch(BP, /from "\.\.\/\.\.\/stores|handlers|canDo|setFinishModal|setAcceptModal|onFinishTransfer|onAcceptHandover|localStorage|supabase/i);
  for (const chunk of [slice(finishSheet, "<FinishPass", "/>"), slice(acceptSheet, "<AcceptPass", "/>")])
    assert.doesNotMatch(chunk, /onClick|onChange|set[A-Z]\w*\(/, "no handlers passed to the pass");
  assert.doesNotMatch(BP, /onClick|onChange|useState|useEffect/, "the pass has no interaction or state");
});

test("No extra success stamp: item 8 (a ✓ Done message after Accept / Finish) was rejected by the owner", () => {
  assert.ok(!existsSync(new URL("../src/modules/machine-tracker/passSent.js", import.meta.url)), "passSent.js is gone");
  assert.doesNotMatch(MP + BP + CSS, /showPassSent|bp-sent|data-pass-sent/);
  // the existing success signals stay exactly as they were (toast + appreciation moment)
  assert.match(MP, /appreciate\(res, \{ kind: backToRack \? "rack" : "transfer"/);
  assert.match(MP, /appreciate\(res, \{ kind: handover\.toDepartment === "Ready" \? "ready" : "accept"/);
});

test("Motion: slide-up entrance, transform / opacity only, off with prefers-reduced-motion; notch + perforation", () => {
  assert.match(CSS, /@media \(prefers-reduced-motion: no-preference\)/);
  assert.match(CSS, /@media \(prefers-reduced-motion: reduce\) \{\s*\.modal-backdrop > \.bp-dialog, \.bp-dialog \.bp-ticket, \.bp-dialog \.bp-arrow svg \{ animation: none; \}/);
  for (const kf of CSS.match(/@keyframes [\s\S]*?\n(?=@|\/\*|\.)/g) || [])
    assert.doesNotMatch(kf, /width|height|top|left|margin|padding/, `only transform / opacity: ${kf.slice(0, 30)}`);
  assert.match(CSS, /\.bp-perf \{[^}]*border-top: 2px dashed/);
  assert.match(CSS, /\.bp-perf::before, \.bp-perf::after \{[^}]*border-radius: 50%/);
  assert.match(CSS, /\.bp-serial \{[^}]*monospace/);
});

test("Phone: compact stub keeps the Accept signature pad in view (e2e offline-draft draws on it without scrolling)", () => {
  const phone = slice(CSS, "@media (max-width: 767.98px), (max-height: 1000px) {", "\n}\n");   // also short laptop screens (e2e motion3-moments at 1280×900)
  assert.match(phone, /\.bp-id \{ display: flex;/, "serial and model share one row");
  assert.match(phone, /\.bp-stats > \.is-bare dt \{[^}]*clip-path: inset\(50%\)/, "Status label kept for screen readers");
  assert.match(phone, /\[data-boarding-pass="accept"\] \.bp-chips \{ display: none; \}/);
  assert.equal((BP.match(/k: "Status", bare: true/g) || []).length, 2);
});

test("English only on the pass", () => {
  assert.doesNotMatch(BP + CSS, /[ऀ-ॿ]/);
});

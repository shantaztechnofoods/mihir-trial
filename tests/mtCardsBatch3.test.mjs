// Owner 2026-12-17 14:04 IST ("हाँ, तो आपने ABC तीनों काम कर लो जो आपने बताया वो सब") — Machine Tracker cards batch 3.
// Pure + source guards next to the browser suite tests/e2e/mt-card-guards-3.mjs:
//  4. one name for the checklist action ("Fill checklist (N left)" / "Fill checklist") for every role;
//  2. the card Pull back uses the SAME dialog + handler and the SAME hold gate as the Pending Acceptance list, admin only;
//  1. the Called badge is tagged, so the e2e can measure it; A. an overdue Accept says it releases the hold;
//  B. "Mark jobs done · N" never carries the ✅ icon; the new suite is picked for Machine Tracker changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checklistLabel, nextStepFor } from "../src/modules/machine-tracker/mtUx.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const CSS = read("src/modules/machine-tracker/mtCards3.css");

test("item 4: checklistLabel — one name, with the count when known", () => {
  assert.equal(checklistLabel(2), "Fill checklist (2 left)");
  assert.equal(checklistLabel(1), "Fill checklist (1 left)");
  assert.equal(checklistLabel(0), "Fill checklist");
  assert.equal(checklistLabel(undefined), "Fill checklist");
  assert.equal(checklistLabel(null), "Fill checklist");
  assert.equal(checklistLabel("3"), "Fill checklist (3 left)");
  assert.equal(checklistLabel(-1), "Fill checklist");
  // the staff next step says the same words
  assert.equal(nextStepFor({ checklistLeft: 2 }).label, checklistLabel(2));
});

test("item 4: no card button is named 'During-Work Checks' any more (admin and staff use checklistLabel)", () => {
  assert.ok(!/<LeadIcon e="📋" \/>During-Work Checks\s*<\/button>/.test(MP), "admin card label");
  assert.ok(!/data-staff-during=\{m\.id\}[\s\S]{0,400}?>\s*During-Work Checks\s*<\/button>/.test(MP), "staff secondary label");
  assert.match(MP, /data-card-checklist=\{machine\.id\}[\s\S]{0,700}\{checklistLabel\(checklistLeftOf\(machine\)\)\}/);
  assert.match(MP, /data-staff-during=\{m\.id\}[^\n]*mt-checklist-btn[\s\S]{0,400}\{checklistLabel\(checklistLeftOf\(m\)\)\}/);
  assert.ok(!/background: "#2640B0"[^\n]*\n[^\n]*data-hold-blocked=\{holdBlockMsg\(machine\) \? "checklist"/.test(MP), "admin checklist is not blue");
});

test("item 2: card Pull back = same dialog, same handler, same hold gate, admin only", () => {
  const i = MP.indexOf("data-card-pullback={h.id}");
  assert.ok(i > 0, "card Pull back present");
  const block = MP.slice(MP.lastIndexOf("{h && isAdminUser && onPullBackHandover && (", i), i + 900);
  assert.ok(block.startsWith("{h && isAdminUser && onPullBackHandover && ("), "admin / super admin only");
  assert.match(block, /onClick=\{\(\) => setPullBack\(\{ handover: h, reason: "", busy: false, error: "" \}\)\}/);
  assert.match(block, /disabled=\{!!holdBlockMsg\(machine\)\} data-hold-blocked=\{holdBlockMsg\(machine\) \? "pullback" : undefined\}/);
  assert.match(block, /title=\{holdBlockMsg\(machine\) \|\|/);
  // it sits in the awaiting-accept group, right after the "Awaiting accept · <Dept>" chip
  const chip = MP.lastIndexOf("Awaiting accept{h ? ` · ${h.toDepartment}` : \"\"}", i);
  assert.ok(chip > 0 && i - chip < 1200, "next to the Awaiting accept chip");
  // the Pending Acceptance list button stays
  assert.match(MP, /\{isAdminUser && onPullBackHandover && \(\s*<button type="button" onClick=\{\(\) => setPullBack\(\{ handover: h, reason: "", busy: false, error: "" \}\)\}\s*disabled=\{!!heldMsgById\(h\.machineId\)\}/);
});

test("item 1 / A / B: Called badge tagged, overdue Accept note, no ✅ on Mark jobs done", () => {
  assert.match(MP, /data-mt-called-btn data-has-count=\{calledN > 0 \? "1" : undefined\}/);
  assert.match(MP, /<span data-called-badge className="absolute/);
  assert.match(CSS, /\[data-called-badge\] \{ top: -8px !important; right: -8px !important;/);
  assert.match(MP, /\{machineOverdue && <span className="mt-accept-sub" data-accept-releases-hold=\{h\.id\}>· releases hold · reason needed<\/span>\}/);
  assert.ok(!/<LeadIcon e="✅" \/>\}\{`Mark jobs done/.test(MP), "admin Mark jobs done has no ✅");
  assert.ok(!/<LeadIcon e="✅" \/>Mark jobs done/.test(MP), "staff Mark jobs done has no ✅");
  assert.match(MP, /<ClipboardList size=\{16\} aria-hidden="true" \/>Mark jobs done · \{jobs\.length\}/);
});

test("item C: the PhoneCall / boarding-pass import lines carry no trailing // comment pile-up", () => {
  const lines = MP.split("\n").filter((l) => /^import .*(PhoneCall|FinishPass|ClipboardList)/.test(l));
  assert.equal(lines.length, 3);
  for (const line of lines) assert.ok((line.match(/\/\//g) || []).length <= 1, line.slice(0, 120));
  assert.match(MP, /^import \{ PhoneCall \} from "lucide-react";$/m);
});

test("items 3 / 5 / 6: phone compact rows and the chip tap area live in mtCards3.css, imported by MachinePage", () => {
  assert.match(MP, /^import "\.\/mtCards3\.css";/m);
  assert.match(CSS, /\.mt-card-stages \.mt-tl-jobs::before \{[^}]*height: 40px/);
  assert.match(CSS, /min-width: calc\(\(100% - 24px\) \/ 4\)/, "records four per row");
  assert.match(CSS, /:nth-child\(5 of \[data-act="records"\], \.rcs-card-btn, \[data-act="danger"\]\)/, "five records go three + two");
  assert.ok(!/display:\s*none/.test(CSS), "nothing hidden");
});

test("the new e2e suite is picked for Machine Tracker changes", () => {
  assert.match(read("scripts/e2e-pick.py"), /"mt-card-guards-3"/);
});

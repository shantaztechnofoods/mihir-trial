// Machine Tracker / Pending Jobs / Trial Certificate / BOM — clearer English copy
// (owner 2026-12-15 23:37). Pins the new wording so the old jargon never comes
// back: errors give a next step, confirm dialogs name the action, buttons are
// verbs, inputs have visible labels. Pinned older strings ("Are you sure?",
// "Item name *", "Quantity *", data-ready-ok …) are kept and checked here too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { failText, NO_NET_TEXT, NOT_AVAILABLE_TEXT } from "../src/modules/machine-tracker/failText.js";

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const MP = "modules/machine-tracker/MachinePage.jsx";
const HANDLERS = [
  "modules/machine-tracker/handlers.js",
  "modules/machine-tracker/trialGroupHandlers.js",
  "modules/pending-jobs/handlers.js",
  "modules/trial-certificate/handlers.js",
];

test("signed-out errors tell the worker what to do", () => {
  for (const p of HANDLERS) {
    const s = src(p);
    assert.ok(!s.includes('"Not authenticated"'), `${p} still says "Not authenticated"`);
    assert.match(s, /error: "You are signed out\. Sign in again\." \}/, `${p} has the signed-out message`);
  }
});

test("toast fallbacks never show 'Unknown error' or an empty body", () => {
  for (const p of [MP, "modules/machine-tracker/TrialGroupControls.jsx"]) {
    const s = src(p);
    assert.ok(!/"Unknown error"|"unknown error"/.test(s), `${p} still shows Unknown error`);
    assert.ok(!/showToast\([^;\n]*error\)? \|\| "", "urgent"\)/.test(s), `${p} has a toast with an empty error body`);
    assert.ok(!/\|\| "Check your internet and try again\."/.test(s), `${p}: use failText(), not a bare "check your internet" fallback`);
    assert.match(s, /import \{ failText[^}]*\} from "\.\/failText\.js";/);
  }
  const mpFail = (src(MP).match(/showToast\("[^"]+", failText\((?:r|res|e)\), "urgent"\)/g) || []).length;
  assert.ok(mpFail >= 16, `MachinePage failure toasts use failText (found ${mpFail})`);
  const mp = src(MP);
  assert.ok(!mp.includes("Remove unavailable") && !mp.includes("Permission missing") && !mp.includes('"Failed to remove"'));
  assert.match(mp, /showToast\("You can't remove this machine", "Ask your admin for permission\.", "warning"\)/);
  assert.match(mp, /showToast\("Could not remove the machine",/);
  assert.match(mp, /showToast\("Could not upload the file",/);
  assert.match(mp, /showToast\("Could not delete the file",/);
});

test("the file-open alert has no developer words (migration / bucket)", () => {
  const s = src("modules/machine-tracker/parts.jsx");
  assert.ok(!/migration 024|machine-attachments' bucket/.test(s));
  // 2026-12-23 (owner 11:26, MT audit M8): the same words, shown in the page — never alert()
  assert.match(s, /Could not open the file\. Try again, or tell your admin\./);
  assert.doesNotMatch(s, /\balert\(/);
});

test("'Not saved' is no longer shouted in capitals", () => {
  const mp = src(MP);
  assert.ok(!mp.includes("NOT SAVED"));
  assert.match(mp, /showToast\("❌ Not saved", "Check your internet, then press the button again\.", "urgent"\)/);
  assert.ok(!src("modules/machine-tracker/RackCriticalSerials.jsx").includes("NOT SAVED"));
});

test("send / take-back dialogs name the action; buttons are verbs; 'Are you sure?' kept", () => {
  const mp = src(MP);
  assert.match(mp, /<h3[^>]*>Send \{rackSendAsk\.name\} to \{rackSendAsk\.to\}\?<\/h3>/);
  assert.match(mp, /<h3[^>]*>Take \{name\} back from \{h\.toDepartment\}\?<\/h3>/);
  assert.equal((mp.match(/>Are you sure\?<\/p>/g) || []).length, 2, "both dialogs still ask 'Are you sure?'");
  assert.match(mp, />Keep here<\/button>/);
  assert.match(mp, /`Send to \$\{rackSendAsk\.to\}`/);
  assert.match(mp, /: "Take back"\}/);
  assert.ok(!mp.includes("Yes, send to") && !mp.includes("Yes, take it back"));
  assert.match(mp, />Delete this file\?<\/div>/);
  assert.match(mp, /"Delete file"\}<\/button>/);
  assert.match(mp, />Keep file<\/button>/);
});

test("Ready popup closes with 'Close', not 'OK' (data-ready-ok kept)", () => {
  const s = src("modules/machine-tracker/ReadyMachinesPopup.jsx");
  assert.match(s, /data-ready-ok onClick=\{onOk\}>Close<\/button>/);
});

test("empty Machine Tracker: short title, one short line, Go to Outward", () => {
  const mp = src(MP);
  assert.ok(!mp.includes("No Machines Tracked"));
  assert.match(mp, /"No machines here" : "No machines yet"/);
  assert.match(mp, /Issue a BOM in Outward to add a machine\.\{" "\}/);
  assert.match(mp, /Go to Outward →/);
});

test("placeholder-only inputs get visible labels; pinned placeholders kept", () => {
  const pj = src("modules/pending-jobs/PendingJobRows.jsx");
  for (const l of ["Item name", "Quantity", "Part code", "Reason", "Serial no. (optional)"]) {
    assert.match(pj, new RegExp(`<label className="block min-w-0[^"]*"><span [^>]*>${l.replace(/[.()]/g, "\\$&")}</span>`), `PendingJobRows label ${l}`);
  }
  assert.ok(!pj.includes(">Part name</span>"), "label matches the pinned Item name placeholder");
  assert.ok(pj.includes('placeholder="Item name *"') && pj.includes('placeholder="Quantity *"'), "e2e-pinned placeholders kept");
  const mp = src(MP) + src("modules/machine-tracker/RaiseIssueModal.jsx");   // 2026-12-17: Report-issue modal moved there verbatim
  for (const l of ["Part code", "Quantity", "Reason"]) assert.match(mp, new RegExp(`<span [^>]*>${l}</span>`));
  assert.match(src("modules/bom/BOMDrawer.jsx"), /text-slate-600">Quantity <input type="number" min="0\.1"/);
});

test("failText: permission refusals say 'not available', a real message stays, nothing says 'check your internet'", () => {
  assert.equal(NO_NET_TEXT, "Check your internet and try again.");
  assert.equal(NOT_AVAILABLE_TEXT, "This action is not available. Tell your admin.");
  // nothing at all → internet
  assert.equal(failText(undefined), NO_NET_TEXT);
  assert.equal(failText(null), NO_NET_TEXT);
  assert.equal(failText({ success: false }), NO_NET_TEXT);
  assert.equal(failText({ success: false, error: "" }), NO_NET_TEXT);
  assert.equal(failText({ success: false, error: "   " }), NO_NET_TEXT);
  assert.equal(failText(new Error("")), NO_NET_TEXT);
  // permission / RLS / 42501 → not available, never "check your internet"
  assert.equal(failText({ success: false, code: "42501" }), NOT_AVAILABLE_TEXT);
  assert.equal(failText({ success: false, error: { code: "42501", message: "" } }), NOT_AVAILABLE_TEXT);
  assert.equal(failText({ success: false, error: "permission denied for table machine_log" }), NOT_AVAILABLE_TEXT);
  assert.equal(failText({ success: false, error: 'new row violates row-level security policy for table "handover_events"' }), NOT_AVAILABLE_TEXT);
  assert.equal(failText(new Error("permission denied for function promote_handover")), NOT_AVAILABLE_TEXT);
  // a real handler message is shown as it is
  assert.equal(failText({ success: false, error: "You are signed out. Sign in again." }), "You are signed out. Sign in again.");
  assert.equal(failText({ success: false, error: "You do not have permission to issue a BOM" }), "You do not have permission to issue a BOM");
  assert.equal(failText({ success: false, error: { message: "Rack is full" } }), "Rack is full");
  assert.equal(failText(new Error("timeout")), "timeout");
});

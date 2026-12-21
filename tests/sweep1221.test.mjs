// tests/sweep1221.test.mjs — 2026-12-21 (owner 17:53: "जितने सुधार है वो कर दो ... पूछने का नहीं") — five
// fixes from the daily sweep. Each test fails on the code before the fix (owner rule 14).
//   1. Machine Tracker: the "late" chip count and the Late list are ONE list (lateNow).
//   2. Accept / Take from Rack: the busy ("Saving…" / "Please wait…") state always resets.
//   3. Pending Stock: "Could not issue" (type "urgent") shows as a red error, not a green ✅.
//   4. Phone "My work today": a "+N ›" scroll cue when chips are hidden on the right.
//   5. Dashboard 3D legend: Near limit ⏱ and Late ⚠ icons (colours unchanged).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const MP = read("modules/machine-tracker/MachinePage.jsx");

// ── 1 ──────────────────────────────────────────────────────────────────────────────────────────
test("fix 1: the Late list filter and the My work today Late row use the chip's own list (lateNow)", async () => {
  // The chip counts lateNow (department-scoped); the list used to re-count lateList(started) without the scope.
  assert.match(MP, /n: lateNow\.length,\s+word: "late"/, "the Today chip counts lateNow");
  assert.match(MP, /filter === "late" \? lateNow\b/, "the Late list shows exactly lateNow");
  assert.doesNotMatch(MP, /filter === "late" \? lateList\(/, "no second late count for the list");
  assert.match(MP, /buildMyWorkToday\(\{ lateNow,/, "My work today gets the same list");
  const { buildMyWorkToday } = await import("../src/modules/machine-tracker/mwtBuild.js");
  const started = [{ id: 1, currentDepartment: "Mechanical" }, { id: 2, currentDepartment: "Electrical" }];
  const ctx = { staffMode: false, isAdminUser: true, canDo: () => false, physicalFamilies: [], started, todayLate: () => true,
    pendingAccept: [], openJobsScoped: [], lateNow: [started[0]] };
  const late = buildMyWorkToday(ctx).groups[0].rows.find((r) => r.key === "late");
  assert.equal(late.n, 1, "the Late row counts the chip's list, not every late machine again");
});

// ── 2 ──────────────────────────────────────────────────────────────────────────────────────────
test("fix 2: withBusy always clears the busy flag (resolve, refusal, throw)", async () => {
  const { withBusy } = await import("../src/modules/machine-tracker/mtReliability.js");
  for (const fn of [async () => ({ success: true }), async () => ({ success: false, error: "no" }), async () => { throw new Error("net down"); }]) {
    const seen = [];
    const r = await withBusy((v) => seen.push(v), 42, fn, "Could not take.");
    assert.deepEqual(seen, [42, null], "on, then off");
    assert.ok(r && typeof r.success === "boolean", "always an answer");
  }
  const thrown = await withBusy(() => {}, 1, async () => { throw new Error("net down"); });
  assert.deepEqual(thrown, { success: false, error: "net down" });
});

test("fix 2: an 'already saving' answer turns the Accept sheet's busy off with a message", async () => {
  const { acceptBusyAnswer, BUSY_RESULT } = await import("../src/modules/machine-tracker/mtReliability.js");
  const next = acceptBusyAnswer({ handover: { id: 5 }, busy: true, error: "" }, BUSY_RESULT);
  assert.equal(next.busy, false);
  assert.equal(next.error, BUSY_RESULT.error);
  assert.deepEqual(next.handover, { id: 5 }, "the rest of the sheet is kept");
  assert.equal(acceptBusyAnswer(null, BUSY_RESULT), null, "a closed sheet stays closed");
});

test("fix 2: MachinePage wiring — busy result and Take from Rack", () => {
  assert.match(MP, /if \(isBusyResult\(res\)\) \{ setAcceptModal\(\(prev\) => acceptBusyAnswer\(prev, res\)\); return; \}/);
  assert.doesNotMatch(MP, /if \(isBusyResult\(res\)\) return;\n\s+if \(\(!res \|\| res\.success === false\) && handover\.toDepartment === "Ready"\)/);
  assert.match(MP, /await withBusy\(setRackTakeBusy, h\.id, \(\) => onReleaseHandover\(h\.id\)/, "Take from Rack always resets its busy flag");
  assert.doesNotMatch(MP, /setRackTakeBusy\(h\.id\);\s*\n\s*const r = await onReleaseHandover/);
});

// ── 3 ──────────────────────────────────────────────────────────────────────────────────────────
test("fix 3: Pending Stock toast — urgent / warning / error are red, success stays green", async () => {
  const { toastIsBad } = await import("../src/modules/pending-stock/toastTone.js");
  for (const t of ["error", "urgent", "warning", "URGENT"]) assert.equal(toastIsBad(t), true, t);
  for (const t of ["success", undefined, "", "info"]) assert.equal(toastIsBad(t), false, String(t));
  const pp = read("modules/pending-stock/PendingPage.jsx");
  assert.doesNotMatch(pp, /toast\.type === "error" \? "⚠️" : "✅"/, "the toast no longer knows only 'error'");
  assert.match(pp, /toastIsBad\(toast\.type\) \? "⚠️" : "✅"/);
  assert.match(read("modules/pending-stock/PartsArrivedPanel.jsx"), /onToast\("Could not issue", [^\n]*"urgent"\)/, "the failure type the panel sends is the one now drawn red");
});

// ── 4 ──────────────────────────────────────────────────────────────────────────────────────────
test("fix 4: hiddenRight counts chips cut off on the right, 0 at the end", async () => {
  const { hiddenRight } = await import("../src/modules/machine-tracker/MyWorkToday.jsx").catch(() => ({}));
  // JSX cannot load in node: check the pure rule through its source instead when the import fails.
  const src = read("modules/machine-tracker/MyWorkToday.jsx");
  assert.match(src, /export function hiddenRight\(strip, cue = 0\)/);
  const fn = hiddenRight || new Function(`return ${src.slice(src.indexOf("function hiddenRight"), src.indexOf("\n}\n", src.indexOf("function hiddenRight")) + 2)}`)();
  const chip = (right) => ({ getBoundingClientRect: () => ({ right }) });
  const strip = (scrollLeft, chips) => ({ scrollLeft, clientWidth: 300, scrollWidth: 600, getBoundingClientRect: () => ({ right: 340 }), querySelectorAll: () => chips });
  assert.equal(fn(strip(0, [chip(150), chip(280), chip(360), chip(500)])), 2, "the cut 'Pending jobs' chip and the hidden 'Racks to fill' chip");
  assert.equal(fn(strip(300, [chip(150), chip(340)])), 0, "scrolled to the end: no cue");
  assert.equal(fn(null), 0);
});

test("fix 4: the cue is a 44 px button with 12 px+ text, phone only, and every chip is kept", () => {
  const src = read("modules/machine-tracker/MyWorkToday.jsx");
  assert.match(src, /className="mwt-more" data-mwt-more=\{more\}/);
  assert.match(src, /aria-label=\{`\$\{more\} more — scroll right`\}/);
  assert.match(src, /\{body\}\{cue\}/);
  const css = read("world-ui.css");
  const phone = css.slice(css.indexOf("@media (max-width: 560px) {", css.indexOf(".mwt {")));
  const at = phone.indexOf("  .mwt-more { display: inline-flex"); const rule = phone.slice(at, phone.indexOf("}", at));
  assert.match(rule, /height: 44px/); assert.match(rule, /min-width: 48px/);
  const fs_ = Number((rule.match(/font-size: (\d+)px/) || [])[1]); assert.ok(fs_ >= 12, `cue text ${fs_}px >= 12px`);
  assert.ok(css.indexOf(".mwt-more { display: none; }") < css.indexOf("@media (max-width: 560px) {", css.indexOf(".mwt {")), "hidden on laptop, shown by the later phone rule");
  for (const kept of ["data-mwt-row={r.key}", "mwt-label", "mwt-n tabular-nums"]) assert.ok(src.includes(kept), `${kept} kept`);
});

// ── 5 ──────────────────────────────────────────────────────────────────────────────────────────
test("fix 5: 3D legend — Near limit has the Timer icon, Late the AlertTriangle icon, colours unchanged", () => {
  const v = read("modules/dashboard/Line3DView.jsx");
  assert.match(v, /import \{ Timer, AlertTriangle \} from "lucide-react";/);
  assert.match(v, /<span data-t="near"><Timer [^>]*\/>Near limit<\/span>/);
  assert.match(v, /<span data-t="late"><AlertTriangle [^>]*\/>Late<\/span>/);
  const css = read("modules/dashboard/line3d.css");
  assert.match(css, /\.f3-legend \[data-t="near"\]::before \{ background: var\(--wait, #d97706\); \}/, "Near limit colour unchanged");
  assert.match(css, /\.f3-legend \[data-t="late"\]::before \{ background: var\(--wait, #b45309\); \}/, "Late stays amber (owner)");
});

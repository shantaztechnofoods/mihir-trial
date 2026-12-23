// Machine Tracker phone a11y guard (2026-12-06). Markup / ARIA / CSS only — no logic.
// Found by the 390px light + dark audit (axe-core + keyboard + pixel contrast):
// the Accept, Finish & Transfer, Hold and Report-issue sheets had no dialog role,
// no focus move / trap / restore; the MT toast had no live region and an unnamed
// 10x16 ✕; the signature canvas had no name; the 3D sheet let Tab leave it; the
// dark section count was white on near-white (1.1:1).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
// 2026-12-17: the Report-issue and Start-production / Fill-rack sheets moved verbatim out of MachinePage.jsx
// (pure move, size cap) — read together, so every assertion below is unchanged.
const page = read("src/modules/machine-tracker/MachinePage.jsx") + "\n" + read("src/modules/machine-tracker/RaiseIssueModal.jsx") + "\n" + read("src/modules/machine-tracker/StartProductionModals.jsx");

test("Accept / Finish & Transfer / Hold / Report issue sheets are focus-managed dialogs with a name", () => {
  assert.match(page, /import \{ FocusDialog \} from "\.\.\/\.\.\/shared\/ui\/useDialogFocus\.js";/);
  for (const id of ["mt-accept-title", "mt-finish-title", "mt-hold-title", "mt-raise-title"]) {
    assert.match(page, new RegExp(`<FocusDialog aria-labelledby="${id}"`), `${id}: sheet panel is a <FocusDialog>`);
    assert.match(page, new RegExp(`id="${id}"`), `${id}: the title it points to exists`);
  }
  assert.equal((page.match(/<FocusDialog /g) || []).length, (page.match(/<\/FocusDialog>/g) || []).length, "every FocusDialog is closed");
});

test("FocusDialog: role=dialog, aria-modal, takes focus itself, traps Tab, restores focus (retrying while the opener is disabled)", () => {
  const src = read("src/shared/ui/useDialogFocus.js");
  assert.match(src, /export function FocusDialog\(/);
  assert.match(src, /role: "dialog", "aria-modal": "true", tabIndex: -1/);
  assert.match(src, /useDialogFocus\(ref, \{ initial: "dialog" \}\)/);
  assert.match(src, /initial === "dialog" \? dlg/);
  assert.match(src, /requestAnimationFrame\(restore\)/);
  assert.match(read("src/shared/ui/sheet.css"), /\[data-focus-dialog\]:focus \{ outline: none; \}/);
});

test("MT toast: always-mounted polite live region, named 44px dismiss button", () => {
  assert.match(page, /<div role="status" aria-live="polite" aria-atomic="true" data-mt-toast-live>/);
  assert.match(page, /aria-label="Dismiss notification"[\s\S]{0,120}w-11 h-11/);
});

test("Accept sheet: labelled selects, 44px remove chips and Re-sign", () => {
  assert.match(page, /htmlFor="mt-accept-main"[\s\S]{0,200}id="mt-accept-main" data-accept-main/);
  assert.match(page, /htmlFor="mt-accept-add"/);
  assert.match(page, /id="mt-accept-add" data-accept-add/);
  assert.match(page, /aria-label=\{`Remove \$\{n\}`\}[\s\S]{0,160}minHeight: 44/);
  assert.match(page, /min-h-\[44px\][^"]*">Re-sign</);
});

test("signature pad: named canvas tied to its live hint, 44px buttons, AA Save colour", () => {
  const sig = read("src/shared/ui/SignaturePad.jsx");
  assert.match(sig, /role="img" aria-label="Signature box: [^"]+" aria-describedby=\{hintId\}/);
  assert.match(sig, /id=\{hintId\} aria-live="polite"/);
  assert.equal((sig.match(/min-h-\[44px\]/g) || []).length, 5);
  const css = read("src/shared/ui/sheet.css");
  assert.match(css, /\.sig-pad-btns > button \{ min-height: 44px !important; \}/);
  assert.match(css, /button\.wu-sig-save[^{]*\{\s*background: linear-gradient\(180deg, #3a63e8/);
});

test("3D sheet keeps Tab inside and restores focus once", () => {
  const m3d = read("src/modules/machine-tracker/Machine3DSheet.jsx");
  assert.match(m3d, /useDialogFocus\(sheetRef\);/);
  assert.match(m3d, /<div ref=\{sheetRef\} className="m3d-sheet" role="dialog" aria-modal="true"/);
  assert.ok(m3d.indexOf("useDialogFocus(sheetRef)") < m3d.indexOf("closeRef.current?.focus()"), "the hook records the opener before the close button takes focus");
});

test("card list: count chip has no prohibited aria-label and reads in dark; zero step is AA in light", () => {
  assert.doesNotMatch(page, /wu-count[^>]*aria-label=/);
  // 2026-12-23 (owner 11:26, MT audit m10): "1 machine", never "1 machines"
  assert.match(page, /<span className="sr-only">\{count\} machine\{count === 1 \? "" : "s"\}<\/span>/);
  const css = read("src/world-ui.css");
  assert.match(css, /html\[data-theme="dark"\] \.wu-count\.is-on \{ color: #0B1220; \}/);
  assert.match(css, /\.wu-step:not\(\.has\):not\(\.is-now\) \.wu-step-n \{ color: #5B6475; \}/);
});

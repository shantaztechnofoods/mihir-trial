// tests/mtLayoutBatch3.test.mjs — Machine Tracker layout batch 3 (owner 2026-12-17 14:04 IST:
// "हाँ, तो आपने ABC तीनों काम कर लो जो आपने बताया वो सब"). Pure helpers + source pins. Browser guards:
// tests/e2e/mt-layout-batch3.mjs (items 1-4 + toast over dialogs) and tests/e2e/bom-trial-phone.mjs (item 5).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { jumpScrollTop, machinesChipLabel, rackWhyFirst } from "../src/modules/machine-tracker/mtJump.js";
import { dialogLaneTop, laneTopWithDialog } from "../src/shared/ui/toastLane.js";
import { pricesMissingText } from "../src/modules/bom/bomCostText.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");

test("item 1: jump math lands the target just under the sticky header, never above the page top", () => {
  assert.equal(jumpScrollTop({ scrollTop: 0, targetTop: 1982, headerBottom: 140 }), 1830);
  assert.equal(jumpScrollTop({ scrollTop: 500, targetTop: 300, headerBottom: 112 }), 676);
  assert.equal(jumpScrollTop({ scrollTop: 0, targetTop: 50, headerBottom: 140 }), 0, "never negative");
  assert.equal(machinesChipLabel(6), "Machines (6)");
  assert.equal(machinesChipLabel(undefined), "Machines (0)");
});

test("item 1: the admin Machines / Rack chips sit at the top (Factory line head); the source keeps its section order", () => {
  // 2026-12-24 16:30 (owner, MT world-class P1): the chips moved from the Today row into the Factory line head, the first
  // block on the page, so they stay on the first screen while the visual page order changed (src/mt-flow.css).
  const line = MP.indexOf("<FactoryLine "); const chip = MP.indexOf("jump={<MtJumpChips machines={mtTab !== \"pending\" ? tabList.length : null}");
  assert.ok(line > 0 && chip > line && chip < MP.indexOf("data-mt-today>"), "chip passed to the Factory line, above the Today row");
  assert.match(MP, /<div data-mt-rack-section>/, "the rack section is the Rack chip's target");
  // order unchanged: search → Today → Issue a BOM → tiles → delay card → rack → list header
  const at = ["data-mt-search>", "data-mt-today>", "id=\"mt-bom-section\"", "data-mt-nav>", "<DelayReasonsCard", "<div data-mt-rack-section>", "data-view-header>"].map((k) => MP.indexOf(k));
  assert.ok(at.every((x) => x > 0) && at.every((x, i) => i === 0 || x > at[i - 1]), JSON.stringify(at));
});

test("item 2: the staff 'Your machines' panel (already first on a phone) gets the same Machines chip to the full cards", () => {
  assert.match(MP, /\{staffMode && <MtJumpChips staff machines=\{ownRows\.length\} machineSel="\.wu-staff \.wu-card"/);
  assert.ok(MP.indexOf("<MyWorkPanel") < MP.indexOf("data-staff-dashboard>"), "own machines stay above the department board (dept-heads.mjs pins it at 390)");
});

test("item 4: a rack model's reason prints once; every slot keeps its Fill Rack", () => {
  const seen = new Set();
  assert.equal(rackWhyFirst(seen, "R-15", "Create the R-15 BOM first"), true);
  assert.equal(rackWhyFirst(seen, "R-15", "Create the R-15 BOM first"), false, "second slot of the same model is quiet");
  assert.equal(rackWhyFirst(seen, "M-15", "Create the M-15 BOM first"), true, "another model prints its own");
  assert.equal(rackWhyFirst(seen, "R-15", "2 parts short in store"), true, "a different reason still prints");
  assert.equal(rackWhyFirst(seen, "R-15", ""), false);
  assert.match(MP, /data-rack-fill-why-same=\{sl\.id\} aria-hidden="true" className="rack-why[^"]*" style=\{\{ color: "#64748b", visibility: "hidden" \}\}/, "quiet slots keep the same height (rows stay aligned), text hidden");
  assert.equal((MP.match(/data-rack-fill=\{sl\.id\}/g) || []).length, 1, "the Fill Rack button is still rendered for every empty slot");
});

test("item 3: the toast lane re-measures when the header / a dialog / a toast appears, and the arrival banner joins the lane", () => {
  const L = read("src/shared/ui/toastLane.js");
  assert.match(L, /new MutationObserver\(\(recs\)/, "watches the page for a header / dialog / toast being added or removed");
  assert.match(L, /\.page-header, \.modal-backdrop, \[aria-modal='true'\], \[data-sonner-toast\]/);
  assert.match(L, /new ResizeObserver\(queue\)/, "re-measures when the header changes size");
  assert.match(L, /bodyMo\.disconnect\(\)/, "cleans up");
  assert.match(read("src/shared/ui/toastLane.css"), /html body \.arrival-banner \{ top: max\(var\(--toast-lane-next, 12px\), env\(safe-area-inset-top, 0px\)\) !important;/);
});

test("item 3b: with a dialog open the toast finds a free band — never over the title, ✕, signature pad or primary button", () => {
  // phone Accept sheet: ✕ 79-123, title 88-110, pad 438-588, Confirm 764-820 → the top band above the sheet
  const must = [{ top: 79, bottom: 123, left: 336, right: 380 }, { top: 88, bottom: 110, left: 24, right: 220 }, { top: 438, bottom: 588, left: 33, right: 357 }, { top: 764, bottom: 820, left: 126, right: 370 }];
  const t = dialogLaneTop({ vh: 844, toastH: 60, toastX: [12, 378], must });
  assert.ok(t + 60 <= 79 && t >= 8, `top band: ${t}`);
  // a top-aligned dialog (title at 20) → below its header, not over it
  const t2 = dialogLaneTop({ vh: 844, toastH: 60, toastX: [12, 378], must: [{ top: 20, bottom: 60, left: 12, right: 378 }, { top: 700, bottom: 760, left: 12, right: 378 }] });
  assert.ok(t2 >= 60 && t2 + 60 <= 700, `between header and footer: ${t2}`);
  // soft controls are avoided when there is room
  const t3 = dialogLaneTop({ vh: 844, toastH: 60, toastX: [12, 378], must: [{ top: 20, bottom: 60, left: 12, right: 378 }], soft: [{ top: 68, bottom: 140, left: 12, right: 378 }] });
  assert.ok(t3 >= 140, `below the first field: ${t3}`);
  // a laptop toast lane on the right ignores a rect that is not under it
  assert.equal(dialogLaneTop({ vh: 768, toastH: 60, toastX: [986, 1342], must: [{ top: 0, bottom: 200, left: 400, right: 900 }] }), 16);
  // #690 kept: the old pure helper still says "top edge" with a dialog
  assert.equal(laneTopWithDialog(150, 844, true), 16);
});

test("item 5: the BOM cost button says 'N prices missing'", () => {
  assert.equal(pricesMissingText(2), "2 prices missing");
  assert.equal(pricesMissingText(1), "1 price missing");
  assert.equal(pricesMissingText(-3), "0 prices missing");
  const D = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(D, /pricesMissingText\(cs\.missingRate \+ cs\.missingItem\)/);
  assert.ok(!/` · \$\{cs\.missingRate \+ cs\.missingItem\} missing`/.test(D), "the bare 'N missing' is gone");
  assert.match(D, /\{!rackSet && canEditBOM && \(!editMode\) && \(/, "edit mode: one close control (✕ Close); Discard changes leaves edit mode");
  assert.match(D, /Discard changes<\/button>/);
});

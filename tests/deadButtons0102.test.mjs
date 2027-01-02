// tests/deadButtons0102.test.mjs — dead / silent buttons found by the per-role click audit (owner 2027-01-02 13:32:
// "department head ke kafi jagah button ya kuch sahi nai chal raha he dekh lo ... किसी को दिक्कत नहीं होनी चाहिए").
// Source pins + pure data. Browser guard: tests/e2e/dead-buttons.mjs (each fix really does something on tap).
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { STEP_EMPTY } from "../src/modules/machine-tracker/stepEmpty.js";
import { DEFAULT_ROLES } from "../src/auth/authStore.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const APP = read("src/app/App.jsx");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const DASH = read("src/modules/dashboard/DashboardPage.jsx");
const VEN = read("src/modules/vendors/VendorsPage.jsx");

test("Fill Rack: the BOM-issue section is given to every role that may issue a BOM, not only roles with the Outward page", () => {
  // The bug: bomSection={canView("outward") && canDo("outward","bom") ? ...}. A department head (Production) and the
  // Production Head have outward.bom but no Outward page, so "+ Fill Rack" was enabled and did nothing.
  assert.match(APP, /bomSection=\{canDo\("outward", "bom"\) \? <OutwardPage \{\.\.\.outwardPageProps\} embedded \/> : null\}/);
  assert.doesNotMatch(APP, /bomSection=\{canView\("outward"\) && canDo\("outward", "bom"\)/);
  // Every role whose Fill Rack is ON (outward.bom) gets the section; the roles the owner named are among them.
  for (const r of ["Production", "Production Head"]) {
    assert.equal(DEFAULT_ROLES[r].actions.outward.bom, true, `${r} may issue a BOM`);
    assert.ok(!DEFAULT_ROLES[r].pages.includes("outward"), `${r} has no Outward page — exactly the case that was dead`);
  }
  // Fill Rack still needs the same right (unchanged) and still opens the section through onFillRack.
  assert.match(MP, /const faceCanFill {2}= !!faceFillChk && faceFillChk\.fillable && canDo\("outward", "bom"\) && !!onFillRack;/);
});

test("Staff route steps (Rack · Accept · Work · Send): a step with no list says why on tap instead of doing nothing", () => {
  const route = MP.slice(MP.indexOf("const route = ["), MP.indexOf("const canActOn"));
  const secs = [...route.matchAll(/sec: "([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(secs, ["On the rack for you", "To accept", "In your department", "Sent on"]);
  for (const s of secs) assert.ok(typeof STEP_EMPTY[s] === "string" && STEP_EMPTY[s].length > 10, `plain message for "${s}"`);
  assert.ok(Object.isFrozen(STEP_EMPTY));
  assert.match(MP, /if \(el\) el\.scrollIntoView\(\{ behavior: "smooth", block: "start" \}\); else showToast\(sec, STEP_EMPTY\[sec\] \|\| "Nothing here right now\."\);/);
  assert.match(MP, /import \{ STEP_EMPTY \} from "\.\/stepEmpty\.js";/);
  for (const m of Object.values(STEP_EMPTY)) assert.doesNotMatch(m, /[\u0900-\u097F]/, "English only (rule 11)");
});

test("Dashboard: a tile this role cannot open stays visible and says why (title), never a silent dead button", () => {
  assert.match(DASH, /const VIEW_ONLY_TIP = "View only — your role cannot open this page";/);
  const tips = DASH.match(/aria-disabled=\{!canOpen\((k|a)\.nav\) \|\| undefined\} title=\{canOpen\(\1\.nav\) \? undefined : VIEW_ONLY_TIP\}/g) || [];
  assert.equal(tips.length, 2, "both the KPI tiles and the health row carry the reason");
  // never hidden: the tiles still render for every role (only the PO tiles follow the pipeline right, as before)
  assert.match(DASH, /const kpisShown = showPOs \? kpis : kpis\.filter\(\(k\) => k\.nav !== "pipeline"\);/);
});

test("Vendors: the Archive vendor confirm closes on Escape, like every other vendor dialog", () => {
  const i = VEN.indexOf("if (!confirmDelete) return undefined;");
  assert.ok(i > 0);
  const block = VEN.slice(i, i + 300);
  assert.match(block, /if \(e\.key === "Escape"\) setConfirmDelete\(null\);/);
  assert.match(block, /removeEventListener\("keydown", h\)/);
  // Cancel and tap-outside still close it (unchanged)
  assert.match(VEN, /onClick=\{\(e\) => e\.target === e\.currentTarget && setConfirmDelete\(null\)\}/);
});

test("AI Assistant: Send with an empty box puts the cursor in the question box instead of doing nothing", () => {
  const AI = read("src/modules/ai-assistant/AIPage.jsx");
  assert.match(AI, /onClick=\{\(e\) => \{ if \(!input\.trim\(\)\) \{ e\.currentTarget\.parentElement\?\.querySelector\("input"\)\?\.focus\(\); return; \} send\(input\); \}\}>Send ↗<\/Btn>/);
  assert.match(AI, /if \(!text\.trim\(\) \|\| busyRef\.current\) return;/, "send() itself unchanged");
});

test("Outward / Machine Tracker: Escape closes the ⋮ BOM actions menu (outside tap still does)", () => {
  const OUT = read("src/modules/outward/OutwardPage.jsx");
  assert.match(OUT, /const esc = \(e\) => \{ if \(e\.key === "Escape"\) setActionsKey\(null\); \};\s*document\.addEventListener\("keydown", esc\);/);
  assert.match(OUT, /document\.addEventListener\("mousedown", close\);/, "outside tap unchanged");
});

test("Phone, department login: the Issue a BOM card sits AFTER the department's own work (never hidden), laptop unchanged", () => {
  const CSS = read("src/modules/machine-tracker/deptPhone.css");
  const at = CSS.indexOf(".mtf-flow.mtf-staff:has([data-now-step]) > #mt-bom-section { order: 99; }");
  assert.ok(at > 0, "order rule present");
  const mq = CSS.lastIndexOf("@media (max-width: 767px) {", at);
  assert.ok(mq > 0 && !/\n\}/.test(CSS.slice(mq, at)), "inside a phone-only media block (laptop keeps the card where it was)");
  assert.doesNotMatch(CSS.slice(at - 200, at + 120), /#mt-bom-section[^{]*\{[^}]*display:\s*none/, "never hidden");
});

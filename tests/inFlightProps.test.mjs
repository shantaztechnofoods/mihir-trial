// Hardening H3 (2026-12-09) — double taps.
//
// Every saving handler that App.jsx hands to a page (an `on*` prop on a page in
// `pages`, or in `outwardPageProps`) must hold an in-flight lock, so a second tap
// while the first save is still running cannot write twice. Locked means one of:
//   * the prop is `guarded.<name>` (App.jsx `guarded` map, makeInFlight().guard), or
//   * the handler is defined as `const handleX = (...) => locked(key, ...)` /
//     `.run(key, ...)` in its module's handlers.js (vendors / order-pipeline style).
// Anything else must be listed below with the reason it is safe (screen-level lock,
// not a save, synchronous, or FROZEN module that only the owner may open).
// A new unlocked handler fails this test.
import test from "node:test";
import assert from "node:assert/strict";
import { srcFiles, readSrc } from "./helpers/source.mjs";

const APP = readSrc("src/app/App.jsx");

// Key: "handleName" (every page) or "page:handleName" (that page only) → reason.
const ALLOW = {
  handleListItemImports: "read only: lists the recent Item Master sheet imports (no write).",
  // ── FROZEN production flow (BOM out → Machine Tracker → Ready); owner lock ──
  handleUpdateBOM: "FROZEN bom/ module. BOMDrawer holds its own saving state; handleUpdateBOM's audit/save order needs the owner.",
  handleCreateBOM: "FROZEN bom/ module, synchronous (wrapping makes it return a Promise). Locked on screen instead: OutwardPage createBomLock (useInFlightLock).",
  handleRenameBOM: "FROZEN bom/ module (BOMDrawer rename save).",
  handleDuplicateBOM: "FROZEN bom/ module, synchronous; the duplicate gets a fresh -COPY-n key each time.",
  handleSaveBomChecklist: "FROZEN bom/ module (BomChecklistSlots).",
  handleAddOutward: "BOM issue / manual outward (FROZEN issue flow). OutwardPage manualLock and BOMDrawer issue lock (useInFlightLock, stress run E).",
  raiseNotIssuedJobs: "FROZEN BOM issue flow; called once by the issue that already holds the BOMDrawer issue lock.",
  handleCreateMachine: "FROZEN BOM issue flow; BOMDrawer issue lock (useInFlightLock) holds the button.",
  handleAbortMachineCreate: "FROZEN BOM issue flow; only called by the issue that created the machine.",
  handleUpdateTrialCertificate: "FROZEN trial-certificate module.",
  handleStartProduction: "FROZEN machine-tracker module.",
  handleFinishTransfer: "FROZEN machine-tracker module (3 s Finish lock work is in progress there).",
  handleReleaseHandover: "FROZEN machine-tracker module (releaseBusyRef).",
  handleAssignRackSlot: "FROZEN machine-tracker module.",
  handleReserveRackSlot: "FROZEN machine-tracker module (rackSlotReservationRef).",
  handleFillRack: "FROZEN machine-tracker module.",
  handleReceivePendingItem: "FROZEN pending-jobs module (receivePartRef).",
  handleIssuePendingPart: "FROZEN pending-jobs module (issuePendingRef).",
  "machines:handleRegisterSignature": "Passed to the FROZEN Machine Tracker Accept flow; the Settings pages use guarded.registerSignature.",
  // Checklist templates are also edited inside the FROZEN BOMDrawer checklist editor.
  handleCreateChecklistTemplate: "Also used by the FROZEN BOMDrawer checklist editor; OutwardPage awaits each create in turn under createBomLock.",
  handleUpdateChecklistTemplate: "Also used by the FROZEN BOMDrawer checklist editor (same handler); locking it changes frozen behaviour.",
  handleDeleteChecklistTemplate: "Switch-off through handleUpdateChecklistTemplate; also used by the FROZEN BOMDrawer checklist editor.",
  // ── Not frozen, safe without a handler lock ──
  handleAddInward: "InwardPage submitLock (useInFlightLock) holds Submit; a per-item key would drop a real second inward of the same item. Its save is retried + duplicate-safe (hunt #4, 2026-12-17).",
  handleInwardSave: "InwardPage submitLock (useInFlightLock) holds Submit (2026-12-21, migration 116); a per-item key would drop a real second inward of the same item. Its database save carries its own retry key, so a retried answer never adds stock twice.",
  handleAddOutwardAtomic: "BOM issue (FROZEN issue flow): BOMDrawer issue lock (useInFlightLock) holds the button (2026-12-21, migration 116); one atomic database save with its own retry key.",
  handleInwardComplete: "InwardPage submitLock (useInFlightLock) holds Submit; a per-item key would drop a real second inward of the same item.",
  handleReceivePO: "Own in-flight set: receivingRef.current.add(id) refuses a second receive of the same PO until the first finishes.",
  handleFollowUpDone: "Synchronous (wrapping makes it return a Promise); the follow-up modal closes on the first tap.",
  handleLowStockDraftsDone: "Audit only (one summary row, no data write); called once after the batch, which the sheet holds with its own busy flag (draftBusy) while each draft goes through the locked handleCreatePO.",
  handleSetItemDefaultRate: "Idempotent (the same rate written twice); POModal fires it once on save, BomCostPanel (FROZEN bom/) holds a per-line busy flag.",
  handleSaveSettings: "Idempotent whole-settings save; Settings and WhatsApp save different fields back to back, which one lock key would drop.",
  handleAdminCleanupDone: "Not a save: re-reads machines/handovers after the cleanup RPC (which ran under the panel's own busy state).",
};

// Handler names App.jsx gets from the module factories, plus its own `const handleX =`.
function handlerNames() {
  const names = new Set();
  for (const m of APP.matchAll(/const \{([^}]+)\} = create\w+Handlers\(shell\);/g)) {
    for (const n of m[1].split(",")) if (n.trim()) names.add(n.trim());
  }
  for (const m of APP.matchAll(/^\s{2}const (handle\w+)\s*=/gm)) names.add(m[1]);
  return names;
}

// Text of an expression starting at i: a {...} block for JSX props, else to end of line.
function exprAt(src, i) {
  if (src[i] === "{") {
    let depth = 0;
    for (let j = i; j < src.length; j++) {
      if (src[j] === "{") depth++;
      else if (src[j] === "}" && --depth === 0) return src.slice(i + 1, j);
    }
  }
  return src.slice(i, src.indexOf("\n", i));
}

// [{ page, prop, expr }] for every on* prop handed to a page.
function pageProps() {
  const start = APP.indexOf("const outwardPageProps = {");
  const pagesAt = APP.indexOf("const pages = {");
  const end = APP.indexOf("\n  };\n", pagesAt);
  assert.ok(start > 0 && pagesAt > start && end > pagesAt, "outwardPageProps / pages not found in App.jsx");
  const region = APP.slice(start, end);
  const out = [];
  const pageStarts = [...region.matchAll(/^ {4}(\w+):\s*</gm)].map((m) => ({ at: m.index, page: m[1] }));
  const pagesOffset = pagesAt - start;
  for (const m of region.matchAll(/\b(on[A-Z]\w*)\s*(=\{|:\s)/g)) {
    const page = m.index < pagesOffset ? "outward" : (pageStarts.filter((p) => p.at < m.index).pop() || {}).page;
    const exprStart = m.index + m[0].length - (m[2] === "={" ? 1 : 0);
    out.push({ page, prop: m[1], expr: exprAt(region, exprStart) });
  }
  return out;
}

// The handler's definition: its first line, plus the body when the first line opens a block.
function definitionLine(name) {
  // 2027-01-01: also a module's named handler file (item-master/importHandlers.js), re-exported through its handlers.js.
  const files = ["src/app/App.jsx", ...srcFiles("src/modules").filter((f) => f.endsWith("/handlers.js") || /\/\w+Handlers\.js$/.test(f))];
  for (const f of files) {
    const lines = readSrc(f).split("\n");
    const i = lines.findIndex((l) => new RegExp(`^\\s*const ${name}\\s*=`).test(l));
    if (i < 0) continue;
    const indent = lines[i].match(/^\s*/)[0];
    let end = i;
    if (/\{\s*$/.test(lines[i])) while (end < lines.length - 1 && lines[end] !== `${indent}};`) end++;
    return { file: f, line: lines[i], body: lines.slice(i, end + 1).join("\n") };
  }
  return null;
}

// Locked: `=> locked(key, ...)` / `=> G.run(...)` on the first line, or a block whose
// only write path is `return locked(...)` (vendors handleAddVendor style).
const isLockedDef = (def) => /=>\s*(locked|\w+\.run)\(/.test(def.line) || /\breturn (locked|\w+\.run)\(/.test(def.body);

test("guard: every saving handler passed to a page is locked or listed with a reason", (t) => {
  const names = handlerNames();
  const bad = [];
  const used = new Set();
  for (const { page, prop, expr } of pageProps()) {
    for (const m of expr.matchAll(/(guarded\.)?\b(\w+)\b/g)) {
      const name = m[2];
      if (m[1] || !names.has(name)) continue;
      const def = definitionLine(name);
      assert.ok(def, `definition of ${name} not found`);
      if (isLockedDef(def)) continue;
      const key = `${page}:${name}` in ALLOW ? `${page}:${name}` : name in ALLOW ? name : null;
      if (key) { used.add(key); continue; }
      bad.push(`${page} → ${prop}={${name}} (${def.file}) has no in-flight lock`);
    }
  }
  for (const k of Object.keys(ALLOW)) if (!used.has(k)) t.diagnostic(`stale allowlist entry (locked now or no longer passed? delete it): ${k}`);
  assert.deepEqual([...new Set(bad)], [],
    "Wrap the handler in guarded.<x> (App.jsx) or locked(key, ...) in its handlers.js, or list it in ALLOW with the reason:\n" + bad.join("\n"));
});

test("guard: every guarded.<x> a page uses exists in the guarded map", () => {
  const at = APP.indexOf("const guarded = {");
  const body = APP.slice(at, APP.indexOf("\n  };\n", at));
  const keys = new Set([...body.matchAll(/^\s{4}(\w+):\s*G\.guard\(/gm)].map((m) => m[1]));
  const missing = [...new Set([...APP.matchAll(/guarded\.(\w+)/g)].map((m) => m[1]))].filter((k) => !keys.has(k));
  assert.deepEqual(missing, [], `guarded.<x> used but not defined: ${missing.join(", ")}`);
});

test("H3 locks in place: Create BOM, item writes, undo, modules, departments, work day, signature", () => {
  const out = readSrc("src/modules/outward/OutwardPage.jsx");
  assert.match(out, /const createBomLock = useInFlightLock\(\);/);
  assert.match(out, /const submitCreateBOM = async \(\) => \{\n\s+if \(!createBomLock\.tryAcquire\(\)\) return;/);
  assert.match(out, /finally \{ createBomLock\.releaseAfterRender\(\); \}/);
  for (const name of ["handleCreateItemRow", "handleUpdateItemRow", "handleInventoryCorrection", "handleUndoStockEntry", "handleSaveModules", "handleSaveUserDepartments"]) {
    assert.ok(isLockedDef(definitionLine(name)), `${name} must be locked`);
  }
  assert.match(APP, /onSetWorkingDay=\{guarded\.setWorkingDay\}/);
  assert.match(APP, /onRegisterSignature=\{guarded\.registerSignature\}/);
});

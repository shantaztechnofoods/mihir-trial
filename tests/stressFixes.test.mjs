// 2026-12-07 — stress run E fixes (F1–F7). Fails on main before the fix (the
// helpers did not exist and the screens had no sync lock / checks), passes after.
// The browser side is tests/e2e/stress-fixes.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createInFlightLock } from "../src/shared/inFlightLock.js";
import { MAX_QTY, isWholeUnit, qtyProblem, issueQtyProblem } from "../src/shared/qtyRules.js";
import { activeSerialClash } from "../src/modules/outward/issueGuards.js";
import { readInwardDraft, writeInwardDraft, clearInwardDraft, inwardDraftKey, INWARD_DRAFT_MAX_AGE_MS } from "../src/modules/inward/inwardDraft.js";

const src = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m }; };

// ── in-flight lock (F2 F3 F4) ───────────────────────────────────────────────
test("lock: a second acquire in the same tick is refused; released only after render", () => {
  const timers = []; const lock = createInFlightLock({ setTimer: (f) => { timers.push(f); return timers.length; }, clearTimer: () => {} });
  assert.equal(lock.tryAcquire(), true);
  assert.equal(lock.tryAcquire(), false, "second click while the first runs");
  assert.equal(lock.tryAcquire(), false, "third click");
  lock.releaseAfterRender();
  assert.equal(lock.held, true, "still held until React has rendered the result");
  lock.onRender();
  assert.equal(lock.held, false);
  assert.equal(lock.tryAcquire(), true, "next real submit works");
});
test("lock: onRender before releaseAfterRender does not open it; the fallback timer always does", () => {
  let fire = null; const lock = createInFlightLock({ setTimer: (f) => { fire = f; return 1; }, clearTimer: () => {} });
  lock.tryAcquire(); lock.onRender();
  assert.equal(lock.held, true, "the render of busy=true must not release");
  lock.releaseAfterRender(); fire();
  assert.equal(lock.held, false, "no render followed → the timer opens it (button never stays dead)");
});

// ── quantity rules (F5 F6) ──────────────────────────────────────────────────
test("qty: max 1,000,000 and whole numbers for Nos", () => {
  assert.equal(MAX_QTY, 1000000);
  assert.equal(qtyProblem(1000000, "Kg"), "");
  assert.match(qtyProblem(99999999999999, "Nos"), /too large.*1,000,000/);
  assert.match(qtyProblem(1000001, "Kg"), /too large/);
  assert.match(qtyProblem(2.5, "Nos"), /whole numbers/);
  assert.match(qtyProblem(0.5, "nos"), /whole numbers/);
  assert.equal(qtyProblem(2.5, "Kg"), "", "Kg may be a decimal");
  assert.equal(qtyProblem(2.5, "Pcs"), "", "only Nos is a whole-number unit (owner named Nos)");
  assert.equal(qtyProblem(7, "Nos"), "");
  assert.ok(isWholeUnit("Nos") && isWholeUnit("No.") && isWholeUnit(" NOS ") && !isWholeUnit("Mtrs"));
});
test("BOM issue box: negative is an error, not a silent 0; blank still means 0", () => {
  assert.match(issueQtyProblem("-4", "Nos"), /cannot be negative/);
  assert.match(issueQtyProblem("2.5", "Nos"), /whole numbers/);
  assert.equal(issueQtyProblem("2.5", "Kg"), "");
  assert.equal(issueQtyProblem("", "Nos"), "");
  assert.equal(issueQtyProblem("0", "Nos"), "");
  assert.equal(issueQtyProblem("4", "Nos"), "");
});

// ── serial re-check at create (F2) ──────────────────────────────────────────
test("serial clash: active, READY and in-flight serials are refused at create", () => {
  const log = [{ bomKey: "M-10", serialNo: "SN-1", status: "active", stage: "Assembly" }, { bomKey: "M-10", serialNo: "SN-9", status: "completed", stage: "Ready" }];
  assert.match(activeSerialClash(log, "M-10", " sn-1 "), /already active/);
  assert.match(activeSerialClash(log, "M-10", "SN-9"), /READY/);
  assert.equal(activeSerialClash(log, "R-10", "SN-1"), "", "M and R serials are independent");
  assert.equal(activeSerialClash(log, "M-10", "SN-2"), "");
  assert.match(activeSerialClash(log, "M-10", "SN-2", new Set(["M-10::sn-2"])), /already being issued/);
  assert.equal(activeSerialClash(null, "M-10", "SN-2"), "");
});

// ── Inward draft (F1) ───────────────────────────────────────────────────────
test("inward draft: kept per user, restored, stale after a day, cleared", () => {
  const st = memStore(); const now = 1_000_000_000_000;
  assert.equal(writeInwardDraft(st, "u1", { vendor: "Acme", selectedCode: "", qty: "", notes: "" }, now), false, "vendor alone is not an entry");
  assert.equal(st.m.size, 0);
  assert.equal(writeInwardDraft(st, "u1", { vendor: "Acme", selectedCode: "BOLT-M8", qty: "7", notes: "INV-1", extra: "x" }, now), true);
  assert.deepEqual(readInwardDraft(st, "u1", now + 1000), { vendor: "Acme", selectedCode: "BOLT-M8", qty: "7", notes: "INV-1" });
  assert.equal(readInwardDraft(st, "u2", now), null, "another user never sees it");
  assert.equal(readInwardDraft(st, "u1", now + INWARD_DRAFT_MAX_AGE_MS + 1), null, "stale");
  clearInwardDraft(st, "u1");
  assert.equal(readInwardDraft(st, "u1", now), null);
  st.setItem(inwardDraftKey("u1"), "{bad json");
  assert.equal(readInwardDraft(st, "u1", now), null, "corrupt draft is ignored");
});

// ── wiring in the screens (source checks) ───────────────────────────────────
test("Inward: sync lock, qty rules, vendor typed-not-picked, draft", () => {
  const s = src("src/modules/inward/InwardPage.jsx");
  assert.match(s, /useInFlightLock\(\)/);
  assert.match(s, /submitLock\.tryAcquire\(\)/);
  assert.match(s, /submitLock\.releaseAfterRender\(\)/);
  assert.match(s, /qtyProblem\(n, selectedItem\.unit\)/);
  assert.match(s, /Pick a vendor from the list or add a new one/);
  assert.match(s, /readInwardDraft\(/);
  assert.match(s, /clearInwardDraft\(/);
  assert.match(s, /flagField\(/, "existing red-box + shake + scroll style");
  assert.doesNotMatch(s, /window\.confirm/);
});
test("Manual Outward: sync lock, stock re-checked inside the lock, qty rules", () => {
  const s = src("src/modules/outward/OutwardPage.jsx");
  const body = s.slice(s.indexOf("const handleManualSubmit"), s.indexOf("const handleManualSubmit") + 2500);
  assert.match(body, /manualLock\.tryAcquire\(\)/);
  assert.ok(body.indexOf("manualLock.tryAcquire()") < body.indexOf("inv.stock < n"), "stock check runs inside the lock");
  assert.match(body, /manualLock\.releaseAfterRender\(\)/);
  assert.match(body, /qtyProblem\(n, inv\.unit\)/);
  assert.match(s, /activeSerialClash\(machineLog, data\.bomKey, data\.serialNo, creatingSerialsRef\.current\)/, "serial re-check before create");
});
test("BOM issue: sync lock before the commit, inline issue-box errors, Back guard", () => {
  const s = src("src/modules/bom/BOMDrawer.jsx");
  assert.match(s, /if \(issuing \|\| issueLock\.held\) return;/);
  assert.ok(s.indexOf("if (!issueLock.tryAcquire()) return;") < s.indexOf("setIssuing(true);"), "lock taken before the commit");
  // 2026-12-21 (116): a third abort path — the atomic save refused (atomicIssue.js onFailed) — releases too.
  assert.equal((s.match(/setIssuing\(false\); issueLock\.releaseAfterRender\(\);/g) || []).length, 3, "all three abort paths release");
  assert.match(s, /applyIssueQtyInput\(e\.target\.value, item, setIssueQtys, setIssueQtyErr\)/);
  assert.match(src("src/modules/bom/issueQtyInput.js"), /issueQtyProblem\(raw, item\.unit\)/);
  assert.match(s, /useBackGuard\(\{ active: canIssueStock/);
  assert.match(s, /<DiscardEntryConfirm guard=\{backGuard\}/);
  assert.doesNotMatch(s, /have \$\{i\.available\}\)/, "rack/short message never quotes stock instead of the edited quantity");
});
test("New PO: Back guard with an in-page confirm (never window.confirm)", () => {
  const s = src("src/modules/order-pipeline/POModal.jsx");
  assert.match(s, /useBackGuard\(/);
  assert.match(s, /<DiscardEntryConfirm guard=\{backGuard\}/);
  const g = src("src/shared/components/BackGuard.jsx");
  assert.match(g, /Discard this entry\?/);
  assert.doesNotMatch(g, /window\.confirm\(/);
  assert.match(g, /addEventListener\("popstate", onPop, true\)/, "capture phase, so a Machine Tracker popup underneath stays open");
});

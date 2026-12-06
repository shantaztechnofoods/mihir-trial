// 2026-12-06 — Part received → fit_pending_part (migration 078) in Supabase mode.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fitCanIssue, fitRpcErrorMessage, planFitOnReceipt } from "../src/modules/pending-jobs/pendingJobs.js";
import { parseFitPendingPartResult, fitPendingPart } from "../src/stores/pendingItemsStore.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const handlerBody = () => {
  const src = read("src/modules/pending-jobs/handlers.js");
  return src.slice(src.indexOf("const handleReceivePendingItem"), src.indexOf("const handleIssuePendingPart"));
};
const supaBranch = () => {
  const b = handlerBody();
  return b.slice(b.indexOf("if (fitPlan.fit && supa)"), b.indexOf("} else if (fitPlan.fit) {"));
};
const localBranch = () => {
  const b = handlerBody();
  const i = b.indexOf("} else if (fitPlan.fit) {");
  return b.slice(i, b.indexOf("} else if (stockInwarded) {", i));
};

// ── permission: the RPC is the enforcer with the database ────────────────────
test("fitCanIssue: Supabase mode no longer needs outward/pending rights (Finish & Transfer-only user)", () => {
  assert.equal(fitCanIssue({ supabase: true, hasMachine: true, isAdmin: false, canOutward: false }), true);
  const plan = planFitOnReceipt({ stockInwarded: true, itemCode: "P-1", category: "Spares", qty: 1,
    canIssue: fitCanIssue({ supabase: true, hasMachine: true }) });
  assert.deepEqual(plan, { fit: true, why: "" });
});
test("fitCanIssue: local mode keeps the client rule", () => {
  assert.equal(fitCanIssue({ supabase: false, hasMachine: true, canOutward: false }), false);
  assert.equal(fitCanIssue({ supabase: false, hasMachine: true, canOutward: true }), true);
  assert.equal(fitCanIssue({ supabase: false, hasMachine: true, isAdmin: true }), true);
  assert.equal(fitCanIssue({ supabase: true, hasMachine: false }), false);
});

// ── RPC result mapping ───────────────────────────────────────────────────────
test("parseFitPendingPartResult: fresh fit", () => {
  const r = parseFitPendingPartResult({ success: true, fitted: true, already_fitted: false, fit_id: 3, qty: "2",
    issue_id: 1733470000000, outward_id: 55, stock_after: "4", fitted_total: 2, fittable_left: 0 });
  assert.deepEqual(r, { success: true, fitted: true, alreadyFitted: false, fitId: 3, qty: 2, issueId: 1733470000000,
    outwardId: 55, stockAfter: 4, fittedTotal: 2, fittableLeft: 0 });
});
test("parseFitPendingPartResult: already_fitted is a success, not an error", () => {
  const r = parseFitPendingPartResult({ success: true, fitted: true, already_fitted: true, fit_id: 3, qty: 2, issue_id: 9, outward_id: 55, stock_after: 4 });
  assert.equal(r.success, true); assert.equal(r.fitted, true); assert.equal(r.alreadyFitted, true);
  assert.equal(r.fittedTotal, null);
  assert.equal(parseFitPendingPartResult(null).fitted, false);
});
test("fitPendingPart refuses in local mode (no database)", async () => {
  const r = await fitPendingPart(1, { qty: 1, receiptId: 2 });
  assert.equal(r.success, false);
});

// ── clear English error when the RPC refuses ─────────────────────────────────
test("fitRpcErrorMessage: passes the database's real reason through", () => {
  const m = fitRpcErrorMessage({ error: "You can only issue parts for your own department's jobs", code: "42501" });
  assert.match(m, /NOT issued to the machine: You can only issue parts for your own department's jobs$/);
  assert.doesNotMatch(m, /ask Stores/);
  assert.match(fitRpcErrorMessage({ error: "Only 1 was received on this receipt — you entered 2" }), /Only 1 was received/);
  assert.match(fitRpcErrorMessage({}), /the database refused it/);
});
test("fitRpcErrorMessage: 'ask Stores' only when the database has no fit_pending_part", () => {
  assert.match(fitRpcErrorMessage({ code: "PGRST202", error: "Could not find the function public.fit_pending_part" }), /ask Stores/);
  assert.match(fitRpcErrorMessage({ error: "function public.fit_pending_part(bigint) does not exist" }), /ask Stores/);
});
test("UI strings are English only", () => {
  for (const s of [fitRpcErrorMessage({ error: "x" }), fitRpcErrorMessage({ code: "PGRST202" })]) assert.doesNotMatch(s, /[ऀ-ॿ]/);
});

// ── handler wiring ───────────────────────────────────────────────────────────
test("Supabase branch: one fit_pending_part call with receipt.id, after the receipt succeeded", () => {
  const b = handlerBody();
  assert.ok(b.indexOf("if (!res.success) return res;") < b.indexOf("await fitPendingPart("));
  assert.match(supaBranch(), /await fitPendingPart\(id, \{ qty: recvQty, receiptId: receipt\.id \?\? null, department: receivedInDepartment/);
});
test("Supabase branch: no client-side stock-out, outward insert or fitted audit (the RPC wrote them)", () => {
  const s = supaBranch();
  assert.doesNotMatch(s, /handleUpdateStock\(|updateStockAndHistory\(/);
  assert.doesNotMatch(s, /handleAddOutward\(/);
  assert.doesNotMatch(s, /logAudit\(/);
  assert.match(s, /reconcileItems\(\)/);
  // outward row mirrored into local state only, de-duplicated by issue id
  assert.match(s, /setOutwardLog\(\(prev\) => \(prev\.some\(/);
  assert.match(s, /id: fr\.issueId/);
  // already_fitted counts as success
  assert.match(s, /if \(!fr\.success \|\| !fr\.fitted\)/);
});
test("Supabase refusal keeps the pending_item_fit_failed audit + red toast", () => {
  const b = handlerBody();
  assert.match(supaBranch(), /fitError = fitRpcErrorMessage\(fr\)/);
  assert.match(b, /if \(fitError\) \{\s*logAudit\(\{\s*type: "pending_item_fit_failed"/);
});
test("local mode path unchanged: client stock-out + outward + audit", () => {
  const l = localBranch();
  assert.match(l, /handleUpdateStock\(cat, p\.itemCode, -recvQty, fitRef\)/);
  assert.match(l, /handleAddOutward\(\{/);
  assert.match(l, /type: "pending_item_fitted"/);
  assert.doesNotMatch(l, /fitPendingPart\(/);
});
test("fitPendingPart is gated by isSupabaseEnabled and calls the 078 RPC with the PR #422 contract", () => {
  const src = read("src/stores/pendingItemsStore.js");
  const body = src.slice(src.indexOf("export async function fitPendingPart"), src.indexOf("export function parseFitPendingPartResult"));
  assert.match(body, /if \(!isSupabaseEnabled\(\)\) return \{ success: false/);
  assert.match(body, /rpc\("fit_pending_part", \{\s*p_item_id: id, p_qty: Number\(qty\), p_receipt_id: receiptId \?\? null,\s*p_department: department \|\| null, p_notes:/);
});

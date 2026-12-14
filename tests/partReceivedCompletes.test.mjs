// 2026-11-03 — owner decision: for a PART job, receiving the part IS the
// completion. Work / comment jobs keep "Work completed", now with a required
// remark. No migration and no RLS change: the client runs the two existing,
// separately-allowed writes (receive_pending_part RPC, then the resolve update).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { appSource } from "./helpers/source.mjs";

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const app = appSource();
const handler = (() => {
  const i = app.indexOf("const handleReceivePendingItem = async");
  return app.slice(i, app.indexOf("const handleIssuePendingPart", i));
})();

test("full receipt of a part job also completes it (resolve after the receive RPC), with an audit event", () => {
  assert.match(handler, /if \(res\.fullyReceived && pendingItemIsPart\(p\) && mayComplete\) \{/);
  assert.match(handler, /const completionNote = String\(notes \|\| ""\)\.trim\(\) \|\| "Part received";/);
  assert.match(handler, /await resolvePendingItem\(id, \{ resolvedBy: currentUser\.id, resolvedInDepartment, notes: completionNote \}\)/);
  assert.match(handler, /type: "pending_item_completed_on_receipt"/);
  // completion happens only AFTER a successful receipt
  assert.ok(handler.indexOf("receivePendingPart(") < handler.indexOf("resolvePendingItem("), "receive first, then complete");
  // the same roles the resolve RLS policy allows (Finish & Transfer, or admin)
  // 2026-12-06 — and only the department the job is assigned to (or admin).
  assert.match(handler, /const mayComplete = isAdminUser\(\) \|\| canActOnPendingJob\(\{ job: p, machine, myDepartments: myDepts\(\), canFinish: canFinishTransfer\(authCanDo\), action: "complete", dbScoped: isSupabaseEnabled\(\), unscoped: dbUnscopedBy\(authCanDo\) \}\);/);
});

test("part jobs have no Work completed button anywhere; work jobs keep it", () => {
  const gates = app.match(/onResolvePendingItem && (?:p\.status === "open" && )?!pendingItemIsPart\(p\) && \(/g) || [];
  assert.equal(gates.length, 3, "Pending Jobs tab/drawer, staff dashboard, machine panel");
  // 2026-12-06 — three Work completed buttons for work jobs + three Close job
  // buttons for fully received part jobs that are still open.
  assert.equal((app.match(/action: "complete", notes:/g) || []).length, 6, "three Work completed + three Close job buttons");
  assert.equal((app.match(/pendingJobNeedsClose\(p\)/g) || []).length, 3, "Close job only on fully received open part jobs");
  assert.equal((app.match(/📦 Part received/g) || []).length, 3);
  // audit fix (c): Part received only on part jobs, never on fault / work / comment jobs
  assert.equal((app.match(/onReceivePendingItem && pendingItemIsPart\(p\) && canReceiveJob\(p\)/g) || []).length, 3);
});

test("audit fixes: quantity error only after a Save attempt; no 'undefined' part name", () => {
  assert.match(app, /\{qtyProblem && jobAction\.tried && <div data-receive-qty-error/);
  assert.match(app, /setJobAction\(\(prev\) => prev && !prev\.tried \? \{ \.\.\.prev, tried: true \} : prev\);/);
  assert.equal((app.match(/\(inv && inv\.name\) \|\| p\.itemName \|\| p\.itemCode \|\| p\.description \|\| "this part"/g) || []).length, 2);
});

test("Work completed requires a remark; a part job cannot be completed from the popup", () => {
  assert.match(app, /const remarkMissing = !isReceive && !String\(jobAction\.notes \|\| ""\)\.trim\(\);/);
  assert.match(app, /const partNotReceived = !isReceive && pendingItemIsPart\(p\) && !p\.receivedAt;/);
  assert.match(app, /if \(remarkMissing\) \{ flagMissing\(\); return; \}/);
  assert.match(app, /else if \(remarkMissing\) flagField\("\[data-job-remark\]"\);/);
  // 2026-12-14 (owner 11:57) — a missing "Received by" name or signature turns the signature box red.
  assert.match(app, /if \(isReceive\) flagField\(qtyProblem \? "\[data-receive-qty-box\]" : \(recvMissing === "receiver" \|\| recvMissing === "signature"\) \? "\[data-receive-sign\]" : "\[data-receive-verify\]"\);/);
});

test("DB: resolve policy + update guard allow the separate resolve write for the receiving department user (no migration)", () => {
  const rls = fs.readFileSync(path.join(root, "supabase/migrations/058_department_rls.sql"), "utf8");
  assert.match(rls, /CREATE POLICY pending_handover_items_resolve ON public\.pending_handover_items FOR UPDATE\n  USING \(status = 'open' AND public\.pending_can_act\(machine_id, assigned_department\)\)\n  WITH CHECK \(status = 'resolved' AND resolved_by = auth\.uid\(\) AND has_permission\('machines','finishTransfer'\)\);/);
  const guard = fs.readFileSync(path.join(root, "supabase/migrations/043_pending_item_receive_department.sql"), "utf8");
  // open -> resolved may change only the completion columns: so it must be its own update, after the receipt
  assert.match(guard, /complete_keys text\[\] := ARRAY\['status','resolved_at','resolved_by','resolved_in_department','resolution_notes'\];/);
  const files = fs.readdirSync(path.join(root, "supabase/migrations"));
  assert.ok(!files.some((f) => /part_received_complete/i.test(f)), "no migration for this change");
});

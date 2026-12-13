// 2026-12-07 — fix/outward-abort-cleanup (regression-hunt 04 B1, 10 #4/O9).
// An aborted BOM issue must let the user who created the machine in that same
// issue take it back out through an audited database path, instead of leaving
// an ON-HOLD empty machine that blocks the serial until a Super Admin deletes it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as abort from "../src/modules/outward/abortMachine.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("abort: the creator's undo RPC is named abort_machine_create", () => {
  assert.equal(abort.ABORT_CREATE_RPC, "abort_machine_create");
});

test("abortRpcArgs: sends machine id + the issue id of the action that created it", () => {
  assert.deepEqual(abort.abortRpcArgs({ issueId: 1765000000000 }, "42", "stock movement refused: Motor"),
    { p_machine_id: 42, p_issue_id: 1765000000000, p_reason: "stock movement refused: Motor" });
  assert.equal(abort.abortRpcArgs({ issueId: 7 }, 1, "").p_reason, "stock movement refused");
  assert.equal(abort.abortRpcArgs({ issueId: 7 }, 1, "x".repeat(900)).p_reason.length, 500);
});

test("abortRpcArgs: no issue id → no RPC (the database could not prove it is the same action)", () => {
  assert.equal(abort.abortRpcArgs(null, 1, "why"), null);
  assert.equal(abort.abortRpcArgs({}, 1, "why"), null);
  assert.equal(abort.abortRpcArgs({ issueId: null }, 1, "why"), null);
  assert.equal(abort.abortRpcArgs({ issueId: "" }, 1, "why"), null);
  assert.equal(abort.abortRpcArgs({ issueId: "abc" }, 1, "why"), null);
});

test("isMissingRpcError: only 'function not found' falls through silently", () => {
  assert.equal(abort.isMissingRpcError({ code: "PGRST202", message: "Could not find the function public.abort_machine_create" }), true);
  assert.equal(abort.isMissingRpcError({ code: "42883", message: "function abort_machine_create(bigint) does not exist" }), true);
  assert.equal(abort.isMissingRpcError({ message: "Could not find the function public.abort_machine_create(p_issue_id, p_machine_id, p_reason) in the schema cache" }), true);
  assert.equal(abort.isMissingRpcError({ code: "42501", message: "Only the user who created this machine can undo it" }), false);
  assert.equal(abort.isMissingRpcError(null), false);
});

test("handleAbortMachineCreate tries abort_machine_create first, then the old paths unchanged", () => {
  const src = read("src/modules/outward/handlers.js");
  const i = src.indexOf("const handleAbortMachineCreate");
  const body = src.slice(i, src.indexOf("const handleRemoveRackMachine"));
  const rpcAt = body.indexOf("c.rpc(ABORT_CREATE_RPC, rpcArgs)");
  assert.ok(rpcAt > 0, "abort_machine_create is called");
  // never a delete: offline mode cancels the local row too (owner rule: nothing disappears)
  assert.doesNotMatch(body, /machineDelete\(/);
  assert.match(body, /machineUpdate\(machine\?\.id \?\? machineId, \{ cancelledAt: new Date\(\)\.toISOString\(\), rackSlot: null \}\);\s*persisted = true; how = "local_cancel";/);
  // the new path runs before rack_remove_machine and the hold fallback
  assert.ok(rpcAt < body.indexOf('c.rpc("rack_remove_machine"'));
  assert.ok(rpcAt < body.indexOf("appendMachineHistory(machineId"));
  // success drops the machine locally and is audited as removed; refusal falls through
  assert.match(body, /if \(!abortErr\) \{\s*dropLocal\(\);\s*persisted = true; how = "abort_rpc";/);
  assert.match(body, /const path = persisted \? "done" : abortPathFor\(machine\);/);
  assert.match(body, /how === "abort_rpc" \? " \(machine cancelled and archived — serial free to re-use\)"/);
  assert.match(body, /type: "machine_issue_aborted"/);
  // a held machine is still reported as not cleaned up
  assert.match(body, /return \{ success: persisted && how !== "hold"/);
});

test("a cancelled machine is left out of the machine list and never blocks its serial", async () => {
  const store = read("src/stores/machinesStore.js");
  assert.match(store, /cancelledAt:\s+r\.cancelled_at \|\| null/);
  assert.match(store, /\(data \|\| \[\]\)\.filter\(\(r\) => !isCancelledMachine\(r\)\)\.map\(fromRow\)/);
  assert.match(store, /if \(!isSupabaseEnabled\(\)\) return getLocal\(\)\.filter\(\(m\) => !isCancelledMachine\(m\)\)/);
  const { isCancelledMachine } = await import("../src/stores/machinesStore.js");
  assert.equal(isCancelledMachine({ cancelledAt: "2026-12-07T10:00:00Z" }), true);
  assert.equal(isCancelledMachine({ cancelled_at: "2026-12-07T10:00:00Z" }), true);
  assert.equal(isCancelledMachine({ cancelledAt: null }), false);
  assert.equal(isCancelledMachine(null), false);
  // the "already active" serial check skips cancelled machines too
  assert.match(outwardPage(), /m\.status !== "completed" && !m\.cancelledAt && \(m\.serialNo/);
});

// ── Owner-approved restores (2026-12-07), outward module only ───────────────
const outwardPage = () => read("src/modules/outward/OutwardPage.jsx");
const menuBlock = () => {
  const s = outwardPage();
  const i = s.indexOf("Open BOM (Issue)");
  return s.slice(i, s.indexOf("{onDuplicateBOM", i));
};

test("04 B2: outward.bom users (Store Manager / Production) can open a BOM to view it again", () => {
  const m = menuBlock();
  assert.match(m, /\(canDo\("outward","editBOM"\) \|\| canDo\("outward","bom"\)\) && \(/);
  // opened without a serial → BOMDrawer keeps Issue Stock off and Edit behind editBOM
  assert.match(m, /setActiveSerial\(""\); setFillTarget\(null\); setOpenBOM\(bomKey\);/);
  assert.match(m, />View BOM</);
  assert.match(m, />Edit BOM</);
  const drawer = read("src/modules/bom/BOMDrawer.jsx");
  assert.match(drawer, /const canEditBOM\s+= canDo\("outward", "editBOM"\);/);
  assert.match(drawer, /const canIssueStock = canDo\("outward", "bom"\) && !!\(serialNo && String\(serialNo\)\.trim\(\)\);/);
});

test("10 #3: Duplicate / Archive BOM stay on outward.editBOM because the database refuses them without it", () => {
  // RLS (006): bom_definitions INSERT / UPDATE need outward.editBOM. Duplicate
  // inserts a row and Archive updates retired_at, so showing them to an
  // outward.bom-only user would only produce a refused save.
  const rls = read("supabase/migrations/006_rls.sql");
  assert.match(rls, /bom_insert ON public\.bom_definitions FOR INSERT WITH CHECK \(has_permission\('outward','editBOM'\)\)/);
  assert.match(rls, /bom_update ON public\.bom_definitions FOR UPDATE USING \(has_permission\('outward','editBOM'\)\)/);
  const s = outwardPage();
  assert.match(s, /\{onDuplicateBOM && canDo\("outward","editBOM"\) && \(/);
  assert.match(s, /\{onDeleteBOM && computeBOMDeletionInfo && canDo\("outward","editBOM"\) && \(/);
});

test("04 B3: no default role has machines.configDept without outward.editBOM (checklist step not lost for them)", () => {
  // The checklist step sits in BOMDrawer edit mode (src/modules/bom — out of
  // scope here). Until it moves, no default role may have configDept alone.
  const src = read("src/auth/authStore.js");
  // Parse each role's outward + machines blocks from the defaults source.
  const roles = [...src.matchAll(/outward:\s*\{([^}]*)\}[\s\S]*?machines:\s*\{([^}]*)\}/g)]
    .map(([, o, m]) => ({ editBOM: /editBOM:\s*true/.test(o), configDept: /configDept:\s*true/.test(m) }));
  assert.ok(roles.length >= 5, `default roles found: ${roles.length}`);
  assert.ok(roles.some((r) => r.configDept), "some role has configDept");
  for (const r of roles) if (r.configDept) assert.equal(r.editBOM, true);
});

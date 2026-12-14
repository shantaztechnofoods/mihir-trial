// 2026-12-14 (owner 17:56: "एक्सेप्ट से पहले बाकी का काम देखना ... वो करना ही है").
// While a machine waits to be accepted by department X, X may READ the machine's open pending
// jobs (checklist remarks, owed parts, faults) raised by the sending department — read-only.
// Pins: migration 106 (static shape: one SELECT arm, no write policy touched, helper locked
// down), the App realtime wiring (a hand-over change re-reads the pending jobs, so jobs raised
// BEFORE the hand-over reach the receiver's tablet) and the Accept screen's "Still pending"
// list rendering those jobs read-only. SQL behaviour per role:
// tests/db/106_accept_sees_sender_jobs_tests.sql (local Postgres, 36 checks; the two
// "before 106" checks prove the bug on a 105 build).
// Run:  node --test tests/acceptSeesSenderJobs106.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MIG = "supabase/migrations/106_accept_sees_sender_jobs.sql";
const sqlBody = (s) => s.split("\n").filter((l) => !l.trim().startsWith("--")).join("\n");

test("106: adds exactly one read arm to pending_handover_items_select and keeps every 069 arm", () => {
  const s = sqlBody(read(MIG));
  assert.match(s, /ALTER POLICY pending_handover_items_select ON public\.pending_handover_items/);
  assert.match(s, /OR \(status = 'open' AND machine_id = ANY \(\(SELECT public\.my_incoming_handover_machine_ids\(\)\)::bigint\[\]\)\)/);
  for (const arm of ["(SELECT public.dept_unscoped())", "raised_by = (SELECT auth.uid())", "public.eff_dept(assigned_department)",
    "public.eff_dept(raised_in_department)", "public.my_current_dept_machine_ids()", "public.has_permission('inward', 'submit')"]) {
    assert.ok(s.includes(arm), `069 arm kept: ${arm}`);
  }
});

test("106: read-only — no INSERT / UPDATE / DELETE policy, no other table, no data touched", () => {
  const s = sqlBody(read(MIG));
  assert.equal((s.match(/\b(CREATE|ALTER|DROP) POLICY\b/g) || []).length, 1, "only one policy statement");
  assert.doesNotMatch(s, /\bFOR (INSERT|UPDATE|DELETE|ALL)\b/);
  assert.doesNotMatch(s, /\b(INSERT INTO|UPDATE public\.|DELETE FROM|TRUNCATE|DROP TABLE|ALTER TABLE)\b/);
  assert.doesNotMatch(s, /\bGRANT (INSERT|UPDATE|DELETE|ALL)\b/);
});

test("106 helper: pending hand-overs INTO my departments only, SECURITY DEFINER, anon cannot run it", () => {
  const s = sqlBody(read(MIG));
  const fn = s.slice(s.indexOf("CREATE OR REPLACE FUNCTION public.my_incoming_handover_machine_ids"), s.indexOf("REVOKE ALL ON FUNCTION public.my_incoming_handover_machine_ids"));
  assert.match(fn, /SECURITY DEFINER SET search_path = public/);
  assert.match(fn, /h\.status = 'pending'/);
  assert.match(fn, /public\.eff_dept\(h\.to_department\) = ANY \(public\.my_departments\(\)\)/);
  assert.doesNotMatch(fn, /from_department/, "the sender side grants nothing new");
  assert.match(s, /REVOKE ALL ON FUNCTION public\.my_incoming_handover_machine_ids\(\) FROM PUBLIC, anon;/);
  assert.match(s, /GRANT EXECUTE ON FUNCTION public\.my_incoming_handover_machine_ids\(\) TO authenticated, service_role;/);
  assert.match(s, /106 aborted: pending_handover_items_select is not in the expected 069 form/, "guard against an unexpected policy");
  assert.ok(existsSync(new URL("../supabase/migrations/106_accept_sees_sender_jobs_rollback.sql", import.meta.url)));
  assert.ok(existsSync(new URL("../tests/db/106_accept_sees_sender_jobs_tests.sql", import.meta.url)));
});

test("App: a hand-over change also re-reads the pending jobs (jobs raised before the hand-over reach the receiver)", () => {
  const app = read("src/app/App.jsx");
  assert.match(app, /const rtHandoversAndJobs = useCallback\(\(\) => \{ rtHandovers\(\); rtPendingItems\(\); \}, \[rtHandovers, rtPendingItems\]\);/);
  assert.match(app, /onHandoversChange: rtHandoversAndJobs,/);
  assert.doesNotMatch(app, /onHandoversChange: rtHandovers,/);
});

test("Accept screen lists the sender's open jobs, remark and owed part read-only (number or string ids)", async () => {
  const J = await loadJsx({ S: "src/modules/machine-tracker/MachineJobsSheet.jsx" });
  const machine = { id: 601, bomKey: "M-106", serialNo: "SN-601", stage: "Assembly", currentDepartment: "Assembly", history: [] };
  const handover = { id: 9601, machineId: 601, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending" };
  const items = [
    { id: 16011, machineId: "601", raisedInHandoverId: 9601, description: "Checklist not completed (Before Transfer): Bolts tight", reason: "torque wrench broken", status: "open", kind: "owed", assignedDepartment: "Assembly", raisedInDepartment: "Assembly" },
    { id: 16012, machineId: 601, description: "Part not issued at BOM Outward: Motor", itemCode: "MTR-1", itemName: "Motor", qty: 2, receivedQty: 1, status: "open", kind: "owed", assignedDepartment: "Stores", raisedInDepartment: "Stores" },
    { id: 16013, machineId: 601, description: "Old job already done", status: "resolved", kind: "owed", assignedDepartment: "Assembly", raisedInDepartment: "Assembly" },
    { id: 16021, machineId: 602, description: "Job on another machine", status: "open", kind: "owed", assignedDepartment: "Assembly", raisedInDepartment: "Assembly" },
  ];
  const html = J.render(J.S.AcceptStillPending, { machine, handover, items, checklistResponses: [] });
  assert.match(html, /Still pending/);
  assert.match(html, /data-accept-still="16011"/);
  assert.match(html, /data-accept-still-remark="16011"/);
  assert.match(html, /torque wrench broken/);
  assert.match(html, /data-accept-still="16012"/);
  assert.match(html.replace(/<!-- -->/g, ""), /Owed part · qty 2 · 1 received/);
  assert.doesNotMatch(html, /data-accept-still="16013"/, "resolved job not listed");
  assert.doesNotMatch(html, /data-accept-still="16021"/, "other machine not listed");
  assert.doesNotMatch(html, /<button/, "read-only: no action button in the list");
});

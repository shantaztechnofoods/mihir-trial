// 2026-12-31 (owner 14:16 / 16:53 / 16:56 IST) — Sonu (Assembly) rack flow, Direct Production accept, one card per
// joined set for Trial logins. Pure helpers + source wiring. Browser flows: tests/e2e/sonu-rack-direct.mjs,
// tests/e2e/trial-join-card.mjs. Database: tests/db/118_direct_issue_handover_tests.sql.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rackStartList, rackBadgeOf } from "../src/modules/machine-tracker/sonuRackCards.js";
import { goesBackToRack, rackBackLabel, rackBackStep, sentOnText, fromDeptWord } from "../src/modules/machine-tracker/sonuStaffView.js";
import { isDirectIssueHandover, isDirectIssueAccept } from "../src/utils/directIssue.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const rackM = (o = {}) => ({ id: 72, bomKey: "M-10", serialNo: "SN-M72", stage: "BOM Issued", currentDepartment: "BOM Issued", status: "active", rackSlot: "M-10-1#2", ...o });

test("rack cards: only rack machines not started (BOM Issued, no hand-over), with the crate's reasons", () => {
  const log = [rackM(), rackM({ id: 73, stage: "Assembly", currentDepartment: "Assembly" }), rackM({ id: 74, pendingHandoverId: 9 }), rackM({ id: 75, rackSlot: "M-10-1#1" }), null];
  const rows = rackStartList(log, (m) => (m.id === 75 ? [{ item: "Bolt" }, { item: "Nut" }] : []), (m) => "");
  assert.deepEqual(rows.map((r) => r.m.id), [75, 72], "oldest rack slot first; started / sent machines are not offered");
  assert.equal(rows[0].why, "Waiting for material — 2 parts still to collect");
  assert.equal(rows[1].why, "");
  const held = rackStartList([rackM()], () => [], () => "On hold — release the hold first");
  assert.equal(held[0].why, "On hold — release the hold first", "ON HOLD keeps Start off (rule 17)");
});

test("badge: Rack <slot> or Direct — no rack, on Assembly cards only", () => {
  assert.deepEqual(rackBadgeOf(rackM()), { kind: "rack", text: "Rack M-10 (2)" });
  assert.deepEqual(rackBadgeOf(rackM({ stage: "Assembly", currentDepartment: "Assembly" })), { kind: "rack", text: "Rack M-10 (2)" });
  assert.deepEqual(rackBadgeOf({ id: 1, stage: "Assembly", currentDepartment: "Assembly", rackSlot: null }), { kind: "direct", text: "Direct — no rack" });
  assert.equal(rackBadgeOf({ id: 1, stage: "Mechanical", currentDepartment: "Mechanical" }), null);
  const h = { fromDepartment: "BOM Issued", toDepartment: "Assembly", releaseRequired: false };
  assert.deepEqual(rackBadgeOf({ id: 1, stage: "Assembly", currentDepartment: "Assembly" }, h), { kind: "direct", text: "Direct from Stores — no rack" });
  assert.equal(rackBadgeOf({ id: 1, stage: "Electrical" }, { fromDepartment: "Electrical", toDepartment: "Trial" }), null);
});

test("finish words: Done — put back on rack <slot> for a rack machine in Assembly, else unchanged", () => {
  const m = rackM({ stage: "Assembly", currentDepartment: "Assembly" });
  assert.equal(goesBackToRack(m), true);
  assert.equal(rackBackLabel(m), "Done — put back on rack M-10 (2)");
  assert.deepEqual(rackBackStep(m, { kind: "finish", label: "Finish → Mechanical" }), { kind: "finish", label: "Done — put back on rack M-10 (2)" });
  assert.deepEqual(rackBackStep(m, { kind: "checklist", label: "Fill checklist (2 left)" }), { kind: "checklist", label: "Fill checklist (2 left)" }, "only the finish step");
  const direct = { id: 2, stage: "Assembly", currentDepartment: "Assembly", rackSlot: null };
  assert.equal(rackBackLabel(direct), "");
  assert.deepEqual(rackBackStep(direct, { kind: "finish", label: "Finish → Mechanical" }), { kind: "finish", label: "Finish → Mechanical" });
  assert.equal(rackBackLabel(rackM({ stage: "Mechanical", currentDepartment: "Mechanical" })), "", "only Assembly returns to the rack");
});

test("Sent on row: rack-parked hand-over waits on the rack for the next department", () => {
  const m = rackM({ stage: "Assembly", currentDepartment: "Assembly" });
  assert.equal(sentOnText(m, { toDepartment: "Mechanical" }, true), "On rack M-10 (2) — assembled");   // 2027-01-01 (owner 12:08): on the rack, not sent
  assert.equal(sentOnText(m, { toDepartment: "Mechanical" }, false), "→ Mechanical · awaiting accept");
  assert.equal(fromDeptWord({ fromDepartment: "BOM Issued", toDepartment: "Assembly" }), "Stores", "the store's issue reads Stores");
  assert.equal(fromDeptWord({ fromDepartment: "Electrical", toDepartment: "Trial" }), "Electrical");
});

test("Direct Production hand-over: BOM Issued → Assembly, no rack; its accept skips only the stale-department check", () => {
  const h = { fromDepartment: "BOM Issued", toDepartment: "Assembly", releaseRequired: false };
  assert.equal(isDirectIssueHandover(h), true);
  assert.equal(isDirectIssueHandover({ ...h, releaseRequired: true }), false);
  assert.equal(isDirectIssueHandover({ fromDepartment: "Assembly", toDepartment: "Mechanical" }), false);
  assert.equal(isDirectIssueAccept(h, { stage: "Assembly", currentDepartment: "Assembly", rackSlot: null }), true);
  assert.equal(isDirectIssueAccept(h, { stage: "Assembly", currentDepartment: "Assembly", rackSlot: "M-10-1#2" }), false, "a rack machine never");
  assert.equal(isDirectIssueAccept(h, { stage: "Mechanical", currentDepartment: "Mechanical" }), false, "a machine that moved on is still refused as stale");
  const H = read("src/modules/machine-tracker/handlers.js");
  assert.match(H, /handover\.fromDepartment !== \(machine\.currentDepartment \|\| machine\.stage\) && !isDirectIssueAccept\(handover, machine\)/);
});

test("Outward: a Direct Production issue opens the hand-over (local + Supabase), a rack issue never", () => {
  const O = read("src/modules/outward/handlers.js");
  assert.equal((O.match(/if \(directMode\) await sendDirectToAssembly\(/g) || []).length, 2, "both create paths");
  const D = read("src/modules/outward/directIssue.js");
  assert.match(D, /createDirectIssueHandover\(machine/);
  assert.match(D, /pendingHandoverId: h\.id/);
  assert.match(D, /type: "handover_sent"/);
  const S = read("src/stores/handoverStore.js");
  assert.match(S, /c\.rpc\("mt_direct_issue_handover", \{ p_machine_id: Number\(machine\.id\)/);
  assert.match(S, /fromDepartment: "BOM Issued", toDepartment: "Assembly"/);
  const M = read("supabase/migrations/118_direct_issue_handover.sql");
  assert.match(M, /SECURITY DEFINER/);
  assert.match(M, /REVOKE ALL ON FUNCTION public\.mt_direct_issue_handover\(bigint, integer\) FROM PUBLIC, anon;/);
  assert.ok(!/DROP POLICY|ALTER POLICY|CREATE POLICY|DROP TABLE|ALTER TABLE/i.test(M.replace(/^--.*$/gm, "")), "additive: no policy or table change");
  assert.ok(read("supabase/migrations/118_direct_issue_handover_rollback.sql").includes("DROP FUNCTION IF EXISTS public.mt_direct_issue_handover"));
});

test("staff screen wiring: rack cards for the Assembly floor, badges, joined set = ONE card", () => {
  const P = read("src/modules/machine-tracker/MachinePage.jsx");
  // 2027-01-01 (owner 11:05): no first-screen Start assembly cards — a Go to rack line; Start assembly is on the crate
  assert.doesNotMatch(P, /<RackStartLazy/);
  assert.match(P, /\{isAssemblyFloor && <RackJumpLazy log=\{machineLog\} pend=\{pendingForMachine\} held=\{holdBlockMsg\} ready=\{dataReady\} \/>\}/);
  assert.ok(P.indexOf("<RackJumpLazy") < P.indexOf('<Section title="To accept"'), "the Go to rack line is near the top, above To accept");
  assert.match(P, /\{sl\.status === "set" && isAssemblyFloor && <CrateStartLazy m=\{m\} pend=\{pendingForMachine\} held=\{holdBlockMsg\} start=\{startWithChecklist\}/, "same handler as the crate's Assemble");
  assert.match(P, /\{sl\.status === "set" && <div data-rack-todo=\{sl\.id\}[^>]*>To assemble<\/div>\}/, "the crate says To assemble");
  assert.equal((P.match(/<RackBadgeLazy /g) || []).length, 2, "To accept + In your department cards");
  assert.match(P, /const stepForWorking = \(m\) => rackBackStep\(m, nextStepFor\(/);
  assert.match(P, /\{rackBackLabel\(m\) \|\| <>Finish → \{next\}<\/>\}/);
  assert.match(P, /\{sentOnText\(m, h, isAwaitingRelease\(h\)\)\}/);
  assert.match(P, /\}\} \/>\)\.reduce\(joinedCardReducer\(myWorking\), \[\]\)\.map\(joinedCardElement\(\{ bomDefs, canFinish, onFinishReady: openFinishModal, photo3d: true, ringOf: deptTimerOf \}\)\)/);   // 2027-01-02 (owner 10:57): + photos side by side at the top
  assert.match(P, /step\.kind === "finish" && !grpHide/, "a member's own Finish → Ready is left to the group card");
  const L = read("src/modules/machine-tracker/deptPhoneLazy.jsx");
  assert.match(L, /import\("\.\/SonuStaff\.jsx"\)/);
  const S = read("src/modules/machine-tracker/SonuStaff.jsx");
  assert.ok(!/from "\.\/(failText|mtReliability|sonuStaffView|MyWork)/.test(S), "imports nothing from the tracker page chunk");
  assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(S + read("src/modules/machine-tracker/sonuRackCards.js")), "no emoji (owner-rejected)");
});

test("store popup: plain words, Direct Production evidence kept, no Active Builds / R&D jargon", () => {
  const B = read("src/modules/bom/BOMDrawer.jsx");
  const pop = B.slice(B.indexOf("Where should this build go?"), B.indexOf("Tap one to issue the stock."));
  assert.match(pop, /Put on rack/);
  assert.match(pop, /Start now \(no rack\)/);
  assert.match(pop, /Direct Production/);
  assert.ok(!/Active Builds|R&D/.test(pop));
  assert.ok(!/text-\[1[01]px\]/.test(pop), "≥ 12 px text");
});

test("joined certificate: one Details block per machine, banner from the same on-demand chunk", () => {
  const T = read("src/modules/trial-certificate/TrialCertificateModal.jsx");
  assert.match(T, /<TcJoinedBanner members=\{trialGroup\} \/>/);
  assert.match(T, /import\("\.\/TcJoinedDetails\.jsx"\)/);
  assert.match(T, /<J\.JoinedDetails members=\{trialGroup\} style=\{ph\("details"\)\} \/>/);
  const D = read("src/modules/trial-certificate/TcJoinedDetails.jsx");
  assert.match(D, /data-tc-joined-machine=\{m\.id\}/);
  assert.match(D, /Serial No/);
});

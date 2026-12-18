// tests/mtTopActions.test.mjs — staff "Your machines" top card actions (owner 2026-12-18 11:04 IST:
// "ये 4 काम आपको शुरू तो करना है"). Pure rules + source pins that the top card uses the FULL card's own
// gates and openers. Browser guard: tests/e2e/mt-staff-top-actions.mjs.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { topActionsFor } from "../src/modules/machine-tracker/mtTopActions.js";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const MP = read("src/modules/machine-tracker/MachinePage.jsx");
const keys = (a) => a.map((x) => x.key);
const ctx = (o = {}) => ({ canFinish: true, canReport: true, canCert: true, canHold: () => true, blockMsg: (m) => (m.holdActive ? "Machine is on hold — release it first" : null),
  next: () => "Electrical", during: () => true, checklistLabel: () => "Checklist", jobsOf: () => [{ id: 1 }, { id: 2 }], ...o });

test("working machine, next step = checklist: Finish, Report, Jobs, Hold (checklist is the primary, not repeated)", () => {
  const a = topActionsFor({ m: { id: 1 }, step: { kind: "checklist" }, ctx: ctx() });
  assert.deepEqual(keys(a), ["finish", "issue", "jobs", "hold"]);
  assert.equal(a.find((x) => x.key === "finish").label, "Finish → Electrical");
  assert.equal(a.find((x) => x.key === "jobs").label, "Mark jobs done · 2");
});

test("next step = finish: Finish is not repeated, the checklist shows as a secondary", () => {
  assert.deepEqual(keys(topActionsFor({ m: { id: 1 }, step: { kind: "finish" }, ctx: ctx() })), ["checklist", "issue", "jobs", "hold"]);
});

test("held machine: no Finish, no Put on hold; Report / Checklist shown but blocked (as on the full card)", () => {
  const a = topActionsFor({ m: { id: 1, holdActive: true }, step: { kind: "resume" }, ctx: ctx() });
  assert.deepEqual(keys(a), ["checklist", "issue", "jobs"]);
  assert.ok(a.filter((x) => x.key !== "jobs").every((x) => x.blocked));
});

test("no permission → no button (the full card would not show it either)", () => {
  const a = topActionsFor({ m: { id: 1 }, step: null, ctx: ctx({ canFinish: false, canReport: false, canHold: () => false, during: () => false, jobsOf: () => [] }) });
  assert.deepEqual(a, []);
  assert.deepEqual(topActionsFor({ m: { id: 1 }, step: null, ctx: ctx({ next: () => null }) }).map((x) => x.key).includes("finish"), false);
});

test("a machine to accept gets no extra buttons (Accept is its primary); staff-only (ctx null → nothing)", () => {
  assert.deepEqual(topActionsFor({ m: { id: 2 }, step: { kind: "accept" }, toAccept: true, ctx: ctx() }), []);
  assert.deepEqual(topActionsFor({ m: { id: 2 }, step: null, ctx: null }), []);
});

test("Certificate only with a trial certificate, Finish permission and the handler", () => {
  assert.ok(keys(topActionsFor({ m: { id: 3, trialCertificate: {} }, step: null, ctx: ctx() })).includes("cert"));
  assert.ok(!keys(topActionsFor({ m: { id: 3, trialCertificate: {} }, step: null, ctx: ctx({ canCert: false }) })).includes("cert"));
});

test("source pin: top card gates are the full card's own expressions, openers are the full card's openers", () => {
  const line = MP.split("\n").find((l) => l.includes("const topActs = staffMode ?"));
  assert.ok(line, "topActs defined in MachinePage");
  assert.ok(line.includes("canHoldAny && canHoldMachine(m)") && MP.includes("const canHoldM = canHoldAny;") && MP.includes("(canHoldM && canHoldMachine(m))"), "hold gate = full card's holdBtn gate");
  for (const g of ["canFinishTransfer(canDo) && !!onFinishTransfer", "!!onRaisePendingItem && canDo(\"machines\", \"accept\")"]) {
    assert.ok(line.includes(g), `top card gate: ${g}`);
    assert.ok(MP.split(g).length >= 3, `same gate still used by the full card: ${g}`);
  }
  assert.match(MP, /run: \{ finish: openFinishModal, checklist: openDuringWorkModal,/);
  assert.match(MP, /topActs=\{topActs\}/);
  assert.ok(MP.split("\n").length < 5800, "MachinePage stays under 5800 lines");
});

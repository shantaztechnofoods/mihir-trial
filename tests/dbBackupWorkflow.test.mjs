// Guards .github/workflows/db-backup.yml (2026-12-11): the off-site backup job must stay
// schedulable (cron + manual run), SHA-pinned (no moving tags), read-only, and must not name a project.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const wf = fs.readFileSync(new URL("../.github/workflows/db-backup.yml", import.meta.url), "utf8");

test("db-backup.yml: has a valid daily schedule and a manual run trigger", () => {
  const on = wf.match(/^on:\n([\s\S]*?)\n\S/m);
  assert.ok(on, "top-level on: block");
  const cron = on[1].match(/schedule:\s*\n\s*- cron:\s*"([^"]+)"/);
  assert.ok(cron, "on.schedule[0].cron present");
  const f = cron[1].trim().split(/\s+/);
  assert.equal(f.length, 5, "5-field cron");
  assert.match(f[0], /^\d{1,2}$/); assert.ok(+f[0] < 60);
  assert.match(f[1], /^\d{1,2}$/); assert.ok(+f[1] < 24);
  assert.deepEqual(f.slice(2), ["*", "*", "*"], "runs every day");
  assert.match(on[1], /^\s{2}workflow_dispatch:/m, "manual run (workflow_dispatch) present");
});

test("db-backup.yml: every action is pinned to a full commit SHA", () => {
  const uses = [...wf.matchAll(/^\s*(?:-\s*)?uses:\s*(\S+)/gm)].map((m) => m[1]);
  assert.ok(uses.length >= 3);
  for (const u of uses) assert.match(u, /^[\w.-]+\/[\w.\/-]+@[0-9a-f]{40}$/, `not SHA-pinned: ${u}`);
});

test("db-backup.yml: read-only token, no secret value, no project ref", () => {
  assert.match(wf, /^permissions:\n\s+contents: read\s*$/m);
  assert.doesNotMatch(wf, /eyJ[A-Za-z0-9_-]{20,}|sb_secret_|ghp_|AIza/);
  for (const ref of ["kneklzurkwayfpawtdvf", "nwjlbrwqwdmrijnqeojy"]) assert.ok(!wf.includes(ref), ref);
});

// npm test runner `--list` (2026-12-16, fix/offline-page-load-dep-race).
// Flake seen in a full `npm test` on a busy box: chaukidar 11 got only the "# plain" group from
// `node scripts/run-tests.mjs --list` ("actual: ['plain']"). Cause: --list printed ~260 lines with
// console.log and then called process.exit(0) at once; Node writes stdout to a PIPE
// asynchronously, so process.exit could drop the tail (the "# mocks" header and its files).
// Fix: one stdout.write and process.exitCode, so the process ends only after the write flushed.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const runnerPath = fileURLToPath(new URL("../scripts/run-tests.mjs", import.meta.url));
const runner = readFileSync(runnerPath, "utf8");

test("--list never calls process.exit right after printing (pipe output could be cut)", () => {
  const i = runner.indexOf('if (process.argv.includes("--list")) {');
  assert.ok(i > 0, "--list branch exists");
  const branch = runner.slice(i, runner.indexOf("} else if (files.length === 0)", i));
  assert.ok(branch.length > 0, "--list branch is followed by the run branch (no fall-through)");
  assert.doesNotMatch(branch, /process\.exit\(/, "no process.exit in the --list branch");
  assert.match(branch, /process\.stdout\.write\(lines\.join\("\\n"\) \+ "\\n"\);\s*process\.exitCode = 0;/);
});

test("--list through a pipe prints both groups and every file, complete", () => {
  for (let n = 0; n < 5; n++) {
    const out = execFileSync(process.execPath, [runnerPath, "--list"], { encoding: "utf8" });
    const heads = out.split("\n").filter((l) => l.startsWith("# ")).map((l) => l.split(" ")[1]);
    assert.deepEqual(heads, ["plain", "mocks"]);
    const counts = [...out.matchAll(/^# \w+ \((\d+)\)$/gm)].reduce((a, m) => a + Number(m[1]), 0);
    assert.equal(out.trim().split("\n").length, counts + 2, "every listed file arrived");
  }
});

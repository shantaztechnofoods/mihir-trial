#!/usr/bin/env node
// `npm test` runner. Finds tests by glob so a new test file never has to be
// added to package.json (that list was a merge-conflict hot spot).
//
//   node scripts/run-tests.mjs          run every tests/*.test.mjs
//   node scripts/run-tests.mjs --list   print the files of each group, run nothing
//
// Picked up: every tests/*.test.mjs at the top level of tests/ (sub-folders
// tests/e2e, tests/db, tests/load, tests/helpers are NOT unit tests and are skipped).
// The Live repo's tests/mtLock.test.mjs is picked up the same way.
//
// Two groups, as before:
//   1. plain      `node --test <files>`
//   2. mocks      `node --test --experimental-test-module-mocks <files>` — every
//                 file that calls mock.module(), which needs that flag. Runs only
//                 when group 1 passed (same as the old `a && b` script).
// To keep a file out of npm test, add it to EXCLUDE below (empty today).
import { readdirSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const EXCLUDE = new Set([]);

const files = readdirSync(join(ROOT, "tests"), { withFileTypes: true })
  .filter((d) => d.isFile() && d.name.endsWith(".test.mjs") && !EXCLUDE.has(d.name))
  .map((d) => d.name)
  .sort()
  .map((n) => `tests/${n}`);

const needsMocks = (f) => /\bmock\.module\s*\(/.test(readFileSync(join(ROOT, f), "utf8"));
const groups = [
  { name: "plain", flags: [], files: files.filter((f) => !needsMocks(f)) },
  { name: "mocks", flags: ["--experimental-test-module-mocks"], files: files.filter(needsMocks) },
];

// 2026-12-16 (fix/offline-page-load-dep-race) — `--list` used to print with console.log and
// then call process.exit(0) at once. Into a pipe (chaukidar 11 reads it via execFileSync)
// Node writes stdout asynchronously, so on a busy machine the tail — the "# mocks" header —
// was cut off and chaukidar 11 failed now and then. Now --list writes one string and lets
// the process end by itself (process.exitCode), so every byte is flushed.
if (process.argv.includes("--list")) {
  const lines = [];
  for (const g of groups) {
    lines.push(`# ${g.name} (${g.files.length})`);
    for (const f of g.files) lines.push(f);
  }
  process.stdout.write(lines.join("\n") + "\n");
  process.exitCode = 0;
} else if (files.length === 0) {
  console.error("run-tests: no tests/*.test.mjs found");
  process.exit(1);
} else {
  for (const g of groups) {
    if (g.files.length === 0) continue;
    const r = spawnSync(process.execPath, ["--test", ...g.flags, ...g.files], { cwd: ROOT, stdio: "inherit" });
    if (r.status !== 0) process.exit(r.status ?? 1);
  }
}

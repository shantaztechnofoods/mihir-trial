// Module knowledge files (docs/DEVELOPMENT-SPEED-PROTOCOL.md §6, owner 2026-12-21 19:10).
// Agents read docs/modules/<module>.md before scanning the code, so it must not go missing or go stale:
//   1. every folder in src/modules/ has a docs/modules/<folder>.md;
//   2. every `handle*` handler a module file names is still defined somewhere in src/
//      (same definition patterns as scripts/feature-map-check.mjs).
// Cheap: one walk over src/, plain string/regex work, no imports of app code.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const MODULES = path.join(ROOT, "src", "modules");
const DOCS = path.join(ROOT, "docs", "modules");

const moduleDirs = fs.readdirSync(MODULES, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const docFiles = fs.readdirSync(DOCS).filter((f) => f.endsWith(".md") && f !== "README.md");

function definedHandlers() {
  const names = new Set();
  const RES = [
    /\bfunction\s+(handle[A-Z]\w*)/g,
    /\b(?:const|let)\s+(handle[A-Z]\w*)\s*=/g,
    /^\s*(?:async\s+)?(handle[A-Z]\w*)\s*[:(]/gm,
  ];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(jsx?|mjs)$/.test(e.name)) {
        const src = fs.readFileSync(p, "utf8");
        for (const re of RES) for (const m of src.matchAll(re)) names.add(m[1]);
      }
    }
  };
  walk(path.join(ROOT, "src"));
  return names;
}

test("every src/modules folder has a docs/modules/<module>.md knowledge file", () => {
  const missing = moduleDirs.filter((m) => !docFiles.includes(`${m}.md`));
  assert.deepEqual(missing, [], `write docs/modules/<module>.md for: ${missing.join(", ")} (see docs/modules/README.md)`);
});

test("every docs/modules file belongs to an existing module folder", () => {
  const orphans = docFiles.filter((f) => !moduleDirs.includes(f.replace(/\.md$/, "")));
  assert.deepEqual(orphans, [], `module folder gone or renamed for: ${orphans.join(", ")}`);
});

test("every handle* handler named in a module knowledge file still exists in src/", () => {
  const defined = definedHandlers();
  const stale = [];
  for (const f of docFiles) {
    const md = fs.readFileSync(path.join(DOCS, f), "utf8");
    for (const [, h] of md.matchAll(/\b(handle[A-Z]\w*)\b/g)) if (!defined.has(h)) stale.push(`${f}: ${h}`);
  }
  assert.deepEqual([...new Set(stale)], [], "handler named in docs/modules but not defined in src/ — update the module file");
});

test("each module knowledge file covers the required sections", () => {
  const REQUIRED = ["## Responsibilities", "## Key files", "## Pages and handlers", "## Stores", "## Database",
    "## Workflows and business rules", "## Permissions", "## Lock status", "## E2E suites",
    "## Known edge cases and past bugs", "## Common mistakes"];
  for (const f of docFiles) {
    const md = fs.readFileSync(path.join(DOCS, f), "utf8");
    const gaps = REQUIRED.filter((h) => !md.includes(h));
    assert.deepEqual(gaps, [], `${f} misses: ${gaps.join(", ")}`);
  }
});

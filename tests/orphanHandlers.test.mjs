// Orphan-handler guard (2026-12-05). handleInventoryCorrection sat defined but
// unreferenced for months: no screen could reach it. This test fails when any
// handle* handler defined in src/app or src/modules/*/handlers.js is never
// referenced anywhere in the screen code (src/app, src/modules, src/shared) —
// as a JSX prop, a guarded.* wrapper, or a call. Its own definition, the
// `const { ... } = createXHandlers(shell)` destructure and the factory's
// `return { ... }` do not count as uses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// Handlers that are genuinely internal (no screen should ever call them).
// One line each: name → reason. Keep it small; an entry here is a decision.
const ALLOWLIST = {
};

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const walk = (d) => readdirSync(d).flatMap((n) => {
  const p = join(d, n);
  return statSync(p).isDirectory() ? walk(p) : /\.(jsx?|mjs)$/.test(n) ? [p.slice(ROOT.length).replace(/^[\\/]/, "").replace(/\\/g, "/")] : [];
});
const files = ["src/app", "src/modules", "src/shared"].flatMap((d) => walk(join(ROOT, d)));
const src = Object.fromEntries(files.map((f) => [f, readFileSync(join(ROOT, f), "utf8")]));
const defFiles = files.filter((f) => f.startsWith("src/app/") || /^src\/modules\/[^/]+\/handlers\.js$/.test(f));

function collectHandlers() {
  const defs = new Map();
  for (const f of defFiles) {
    for (const m of src[f].matchAll(/^\s*(?:const|function|async function)\s+(handle[A-Z]\w*)\b/gm)) {
      if (!defs.has(m[1])) defs.set(m[1], f);
    }
  }
  return defs;
}

function countUses(name) {
  const re = new RegExp(`\\b${name}\\b`, "g");
  let uses = 0;
  for (const f of files) {
    if (!src[f].includes(name)) continue;
    for (const line of src[f].split("\n")) {
      if (!line.includes(name)) continue;
      const stripped = line
        .replace(new RegExp(`(?:const|function|async function)\\s+${name}\\b`, "g"), "")
        .replace(/^\s*(?:const|let)\s*\{[^}]*\}\s*=\s*create\w+Handlers\(.*$/, "")
        .replace(/^\s*return\s*\{[^}]*\};?\s*$/, "");
      uses += (stripped.match(re) || []).length;
    }
  }
  return uses;
}

const defs = collectHandlers();

test("the scan finds the ERP's handlers (sanity floor)", () => {
  assert.ok(defs.size >= 50, `only ${defs.size} handle* handlers found — scanner broken?`);
  assert.ok(defs.has("handleInventoryCorrection"));
  assert.ok(defs.has("handleInwardComplete"));
});

test("every handle* handler is referenced by the screen code (no lost buttons)", () => {
  const orphans = [...defs].filter(([name]) => !ALLOWLIST[name] && countUses(name) === 0)
    .map(([name, f]) => `${name} (${f})`);
  assert.deepEqual(orphans, [],
    `Handler(s) defined but never used by any screen/prop/call — a button was probably lost:\n  ${orphans.join("\n  ")}\n` +
    "Wire it back, delete it, or add it to ALLOWLIST in tests/orphanHandlers.test.mjs with a one-line reason.");
});

test("allowlist entries are real, still unreferenced, and carry a reason", () => {
  for (const [name, reason] of Object.entries(ALLOWLIST)) {
    assert.ok(defs.has(name), `ALLOWLIST: ${name} is no longer defined — remove the entry`);
    assert.equal(countUses(name), 0, `ALLOWLIST: ${name} is now referenced — remove the entry`);
    assert.ok(typeof reason === "string" && reason.trim().length >= 10, `ALLOWLIST: ${name} needs a one-line reason`);
  }
});

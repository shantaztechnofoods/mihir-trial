// tests/checkUndefined.test.mjs — proves scripts/check-undefined.mjs catches the 2026-12-14 14:39
// incident (PR #617: an import swallowed by a `//` comment on the same line → "TrialGroupControls is
// not defined" crashed every Active Builds machine card on Live) and keeps src/ clean.
// Owner rule 2026-12-14 14:40 (docs/OWNER-RULES.md): "No mistake may reach Live."
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { checkSource, checkFiles } from "../scripts/check-undefined.mjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = join(ROOT, "scripts", "check-undefined.mjs");

// The exact shape of the incident line in MachinePage.jsx (two imports, the second after a comment).
const INCIDENT = `import React from "react";
import { trialToReadyBlock } from "./readyRules.js";   // 2026-12-09 (owner): Trial → Ready refused; import { TrialGroupControls } from "./TrialGroupControls.jsx";
export function Card({ m }) {
  if (trialToReadyBlock(m)) return null;
  return <div className="card">{m.serial}<TrialGroupControls machine={m} /></div>;
}
`;

test("incident fixture: the import hidden in a comment fails the check (both rules)", () => {
  const f = checkSource(INCIDENT, "MachinePage.jsx");
  const rules = f.map((x) => `${x.rule}:${x.name}`);
  assert.ok(rules.includes("undefined-name:TrialGroupControls"), rules.join(", "));
  assert.ok(f.some((x) => x.rule === "import-in-comment" && /TrialGroupControls/.test(x.name)), rules.join(", "));
  const jsx = f.find((x) => x.rule === "undefined-name");
  assert.equal(jsx.line, 5);
  assert.match(jsx.message, /<TrialGroupControls> is not defined/);
});

test("incident fixture: the CLI exits non-zero and names file:line", () => {
  const dir = mkdtempSync(join(tmpdir(), "undef-"));
  try {
    writeFileSync(join(dir, "MachinePage.jsx"), INCIDENT);
    const r = spawnSync(process.execPath, [SCRIPT, dir], { encoding: "utf8" });
    assert.equal(r.status, 1, r.stdout + r.stderr);
    assert.match(r.stdout, /MachinePage\.jsx:5:\d+\s+undefined-name/);
    assert.match(r.stdout, /MachinePage\.jsx:2:\d+\s+import-in-comment/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test("the fixed line (import on its own line) passes", () => {
  const fixed = INCIDENT.replace(
    `;   // 2026-12-09 (owner): Trial → Ready refused; import { TrialGroupControls } from "./TrialGroupControls.jsx";`,
    `;   // 2026-12-09 (owner): Trial → Ready refused;\nimport { TrialGroupControls } from "./TrialGroupControls.jsx";`);
  assert.notEqual(fixed, INCIDENT);
  assert.deepEqual(checkSource(fixed), []);
  // a trailing comment after a live import is fine
  assert.deepEqual(checkSource(`import { a } from "./a.js"; // note\nexport default a;\n`), []);
});

test("undefined plain identifiers and member-expression JSX roots are caught", () => {
  const f = checkSource(`export const x = () => missingHelper(1);\nexport const Y = () => <Ui.Card />;\n`);
  assert.deepEqual(f.map((x) => x.name).sort(), ["Ui", "missingHelper"]);
});

test("no false positives: locals, hoisting, params, globals, DOM tags, typeof checks", () => {
  const ok = `
import * as Icons from "lucide-react";
import Default, { named as alias } from "./m.js";
export function A({ items = [] }) {
  const [v, setV] = React.useState?.(0) ?? [];
  later();
  for (const it of items) console.log(it, alias, Default);
  if (typeof SomeMaybeGlobal !== "undefined") window.addEventListener("x", () => {});
  try { localStorage.getItem("k"); } catch (e) { void e; }
  const el = document.createElement("div"); requestAnimationFrame(() => el.remove());
  return <section><Icons.Check /><motion-x />{v}{new Date().toISOString()}{JSON.stringify(Math.max(1, 2))}</section>;
}
function later() { return new URLSearchParams(location.search); }
class K { #p = 1; get p() { return this.#p; } }
export { K };
`;
  const f = checkSource(ok.replace("React.useState", "useStateX"));
  // only the deliberate one: useStateX is not declared
  assert.deepEqual(f.map((x) => x.name), ["useStateX"]);
});

test("a parse error fails (unreadable is not proven safe)", () => {
  const f = checkSource("export const = 1;");
  assert.equal(f[0].rule, "parse-error");
});

test("the whole of src/ has no undefined names and no import hidden in a comment", () => {
  const { files, findings } = checkFiles([join(ROOT, "src")]);
  assert.ok(files > 300, `only ${files} files scanned`);
  assert.deepEqual(findings.map((x) => `${x.file}:${x.line} ${x.rule} ${x.name}`), []);
});

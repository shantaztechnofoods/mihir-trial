// tests/splitAccountingExtract.test.mjs — pins section E of scripts/split-accounting.mjs (module-move
// mode, 2026-12-17): a JSX block moved VERBATIM out of a screen file into a new module-local component
// file is a pure move; a renamed prop, a changed JSX line, an extra logic line or a second call site is
// not. Also pins that one-line re-exports (`export { x } from "./y.js";`) count like imports, so
// machine-tracker/handlers.js (re-exports after its factory) no longer fails section D.
// Each case builds a tiny git repo in a temp folder with a copy of the script.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/split-accounting.mjs", import.meta.url));

const PAGE_BASE = `import React from "react";

export function Page({ open, setOpen, text }) {
  return (
    <div>
      {open && (() => {
        const n = text.length;
        return (
          <div data-x onClick={() => setOpen(false)}>{text} {n}</div>
        );
      })()}
      {open && (
        <span className="tag">{text}</span>
      )}
    </div>
  );
}
`;
const PAGE_HEAD = (call1 = `      {open && <Box open={open} setOpen={setOpen} text={text} />}`, call2 = `      {open && <Tag text={text} />}`) => `import React from "react";
import { Box, Tag } from "./Box.jsx";

export function Page({ open, setOpen, text }) {
  return (
    <div>
${call1}
${call2}
    </div>
  );
}
`;
const BOX = (bodyLine = `          <div data-x onClick={() => setOpen(false)}>{text} {n}</div>`, extra = "") => `// moved verbatim
import React from "react";

export function Box({ open, setOpen, text }) {
        const n = text.length;
        return (
${bodyLine}
        );
}
${extra}
export function Tag({ text }) {
  return (
        <span className="tag">{text}</span>
  );
}
`;
const HANDLERS = `export function createXHandlers(shell) {
  const { a } = shell;
  const go = () => a;
  return { go };
}

export { helper } from "./helper.js";
`;

function run(head) {
  const dir = mkdtempSync(join(tmpdir(), "split-acc-"));
  const git = (...a) => spawnSync("git", a, { cwd: dir, encoding: "utf8" });
  try {
    mkdirSync(join(dir, "scripts"));
    mkdirSync(join(dir, "src/modules/m"), { recursive: true });
    copyFileSync(SCRIPT, join(dir, "scripts/split-accounting.mjs"));
    writeFileSync(join(dir, "src/modules/m/Page.jsx"), PAGE_BASE);
    writeFileSync(join(dir, "src/modules/m/handlers.js"), HANDLERS);
    writeFileSync(join(dir, "src/modules/m/helper.js"), "export const helper = 1;\n");
    git("init", "-q"); git("add", "-A");
    git("-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "base");
    for (const [f, s] of Object.entries(head)) writeFileSync(join(dir, f), s);
    const r = spawnSync(process.execPath, ["scripts/split-accounting.mjs", "HEAD"], { cwd: dir, encoding: "utf8" });
    return { code: r.status, out: r.stdout + r.stderr };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

test("unchanged tree passes, including a handlers.js with a re-export after its factory", () => {
  const r = run({});
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /BAD:/);
});

test("a verbatim IIFE block and a JSX block moved into a component file is a PURE MOVE", () => {
  const r = run({ "src/modules/m/Page.jsx": PAGE_HEAD(), "src/modules/m/Box.jsx": BOX() });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /Box \(src\/modules\/m\/Box\.jsx, IIFE block\)/);
  assert.match(r.out, /Tag \(src\/modules\/m\/Box\.jsx, JSX block\)/);
});

test("a prop passed under another name fails", () => {
  const r = run({ "src/modules/m/Page.jsx": PAGE_HEAD(`      {open && <Box open={open} setOpen={setOpen} text={open} />}`), "src/modules/m/Box.jsx": BOX() });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /passes a prop under another name/);
});

test("a changed JSX line in the moved block fails", () => {
  const r = run({ "src/modules/m/Page.jsx": PAGE_HEAD(), "src/modules/m/Box.jsx": BOX(`          <div data-y onClick={() => setOpen(false)}>{text} {n}</div>`) });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /MISSING ×1/);
});

test("a new logic line outside the components fails", () => {
  const r = run({ "src/modules/m/Page.jsx": PAGE_HEAD(), "src/modules/m/Box.jsx": BOX(undefined, "const sneaky = 1;\n") });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /code outside an extracted component/);
});

test("an extra call site fails (exactly one per component)", () => {
  const r = run({ "src/modules/m/Page.jsx": PAGE_HEAD(undefined, `      {open && <Tag text={text} />}\n      {open && <Tag text={text} />}`), "src/modules/m/Box.jsx": BOX() });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /2 call sites/);
});

test("a condition changed at the call site fails (the base wrapper pair must match)", () => {
  const r = run({ "src/modules/m/Page.jsx": PAGE_HEAD(`      {text && <Box open={open} setOpen={setOpen} text={text} />}`), "src/modules/m/Box.jsx": BOX() });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /base has no `\{text && \(\(\) => \{`/);
});

// 2027-01-01 — E2: the moved components reached through a <name>Lazy.jsx wrapper of the fixed LAZY_SHEET_SRC shape
// (the Machine Tracker page chunk size budget: rarely opened windows load in their own chunk).
const LAZY = (extra = "", names = ["Box", "Tag"]) => `import React, { Suspense, lazy, useState } from "react";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { importWithReload } from "../../utils/lazyImport.js";
// comment lines are free
const load = () => import("./Box.jsx");
let Mod = null;
load().then((m) => { Mod = m; }).catch(() => null);
function sheet(name) {
  const Lazy = lazy(() => (Mod ? Promise.resolve(Mod) : importWithReload(load)).then((m) => ({ default: m[name] })));
  return function LazySheet(props) {
    const [C] = useState(() => (Mod && Mod[name]) || Lazy);
    return <SafeBoundary name={\`lazy-sheet-\${name}\`} label="this window"><Suspense fallback={null}><C {...props} /></Suspense></SafeBoundary>;
  };
}
${extra}${names.map((n) => `export const ${n} = sheet("${n}");`).join("\n")}
`;
const viaLazy = (s) => s.replace('import { Box, Tag } from "./Box.jsx";', 'import { Box, Tag } from "./boxLazy.jsx";');

test("E2: the moved components reached through a fixed-shape Lazy.jsx wrapper is a PURE MOVE", () => {
  const r = run({ "src/modules/m/Page.jsx": viaLazy(PAGE_HEAD()), "src/modules/m/Box.jsx": BOX(), "src/modules/m/boxLazy.jsx": LAZY() });
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /lazy wrapper src\/modules\/m\/boxLazy\.jsx → src\/modules\/m\/Box\.jsx \(Box, Tag\)/);
});

test("E2: a wrapper with one extra code line fails", () => {
  const r = run({ "src/modules/m/Page.jsx": viaLazy(PAGE_HEAD()), "src/modules/m/Box.jsx": BOX(), "src/modules/m/boxLazy.jsx": LAZY("const sneaky = 1;\n") });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /does not match the fixed LAZY_SHEET_SRC shape/);
});

test("E2: a wrapper exporting a name that is not an extracted component fails", () => {
  const r = run({ "src/modules/m/Page.jsx": viaLazy(PAGE_HEAD()), "src/modules/m/Box.jsx": BOX(), "src/modules/m/boxLazy.jsx": LAZY("", ["Box", "Tag", "Other"]) });
  assert.equal(r.code, 1, r.out);
  assert.match(r.out, /exports Other, not components extracted/);
});

test("a re-export line with a trailing /* … */ comment counts like an import (handlers.js after its factory)", () => {
  const r = run({ "src/modules/m/handlers.js": HANDLERS.replace('export { helper } from "./helper.js";', 'export { helper } from "./helper.js";   /* note */   // more') });
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /BAD:/);
});

// review-council #771: a re-export line that hides real code between two block comments is NOT a plain re-export
import test2 from "node:test";
import assert2 from "node:assert/strict";
import { readFileSync as rf2 } from "node:fs";
test2("split-accounting re-export filter does not swallow code between two block comments", () => {
  const src = rf2(new URL("../scripts/split-accounting.mjs", import.meta.url), "utf8");
  const m = src.match(/const REEXPORT = (\/.*\/);/);
  assert2.ok(m, "REEXPORT regex present");
  const R = eval(m[1]);
  assert2.equal(R.test('export { a } from "./x.js"; /* c */'), true);
  assert2.equal(R.test('export { a } from "./x.js"; /* c */ runSomething(); /* d */'), false);
});

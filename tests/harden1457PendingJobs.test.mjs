// Hardening 2026-12-14 (owner 14:57 "make the code strong where it is weak") — Pending Jobs.
// PendingJobRows (Finish & Transfer, Accept, Report Issue, BOM Outward → Add Pending Item)
// crashed the whole form into the error boundary when:
//   - inventory was null (the `= []` default covers only undefined), or
//   - one item row had no code (local / imported row): `it.code.toLowerCase()`.
// Renders the real component on the server (esbuild, as in reportsSettingsHardening).
// Fails on main ("Cannot read properties of null / undefined"); valid data renders the same.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(import.meta.url);

test("PendingJobRows renders with a null inventory and with an item row that has no code", async () => {
  const { build } = require("esbuild");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pj-render-"));
  const entry = path.join(dir, "entry.jsx");
  const imp = (p) => JSON.stringify(path.join(ROOT, p));
  fs.writeFileSync(entry, `
    import React from "react";
    import { renderToString } from "react-dom/server";
    import { PendingJobRows } from ${imp("src/modules/pending-jobs/index.js")};
    export function run() {
      const out = [];
      const r = (name, el) => { try { out.push([name, "ok", renderToString(el)]); } catch (e) { out.push([name, String(e && e.message || e)]); } };
      const rows = [{ description: "Fix motor", itemCode: "a1", itemName: "", qty: "1" }];
      const noop = () => {};
      r("null inventory", <PendingJobRows rows={rows} onChange={noop} inventory={null} />);
      r("row without code", <PendingJobRows rows={rows} onChange={noop} inventory={[null, { name: "No code" }, { code: "A1", name: "Bolt" }]} />);
      r("valid", <PendingJobRows rows={rows} onChange={noop} inventory={[{ code: "A1", name: "Bolt" }]} />);
      r("item mode, null inventory", <PendingJobRows rows={rows} onChange={noop} inventory={null} mode="item" />);
      return out;
    }`);
  const outfile = path.join(dir, "out.mjs");
  await build({
    entryPoints: [entry], bundle: true, platform: "node", format: "esm", outfile, jsx: "automatic", logLevel: "error",
    nodePaths: [path.join(ROOT, "node_modules")], absWorkingDir: ROOT,
    loader: { ".css": "empty", ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl", ".glb": "empty", ".woff2": "empty" },
    define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire as __cr } from "module"; const require = __cr(${JSON.stringify(path.join(ROOT, "package.json"))});` },
  });
  const saved = [console.error, console.info, console.log, console.warn];
  console.error = console.info = console.log = console.warn = () => {};
  let results;
  try { results = (await import(pathToFileURL(outfile).href)).run(); }
  finally { [console.error, console.info, console.log, console.warn] = saved; fs.rmSync(dir, { recursive: true, force: true }); }
  const crashed = results.filter((x) => x[1] !== "ok").map((x) => `${x[0]}: ${x[1]}`);
  assert.deepEqual(crashed, [], crashed.join("\n"));
  const html = Object.fromEntries(results.map((x) => [x[0], x[2]]));
  // Valid data: the code A1 is still found case-insensitively ("in Item Master"), and stays found next to a bad row.
  assert.match(html.valid, /in Item Master · no stock is deducted/);
  assert.match(html["row without code"], /in Item Master · no stock is deducted/);
  assert.doesNotMatch(html["null inventory"], /in Item Master · no stock is deducted/);
});

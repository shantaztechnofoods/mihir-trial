// Load JSX screen modules in node for unit tests (2026-12-07, dashboard/analytics/audit hardening).
//
// Bundles the given src/ files with esbuild (already installed: Vite's own bundler) into one
// CommonJS file in the OS temp folder, together with react + react-dom/server, and returns
// its exports plus `render(Component, props)` (react-dom/server renderToString). CSS and
// images load as empty. import.meta.env is empty, so the app runs in local mode: no
// Supabase, no network. Effects do not run in renderToString — this proves the render
// itself does not throw and shows what it draws.
import { build } from "esbuild";
import { createRequire } from "node:module";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** loadJsx({ Name: "src/path/File.jsx", ... }) → { render, Name: <that file's exports>, ... } */
export async function loadJsx(files) {
  const dir = mkdtempSync(join(tmpdir(), "erp-jsx-"));
  const entry = [
    `import React from "react";`,
    `import { renderToString } from "react-dom/server";`,
    `export const render = (C, p) => renderToString(React.createElement(C, p));`,
    ...Object.entries(files).map(([name, rel]) => `export * as ${name} from ${JSON.stringify(join(ROOT, rel))};`),
  ].join("\n");
  const entryFile = join(dir, "entry.jsx");
  writeFileSync(entryFile, entry);
  const out = join(dir, "bundle.cjs");
  await build({
    entryPoints: [entryFile], bundle: true, format: "cjs", platform: "node", outfile: out, jsx: "automatic",
    nodePaths: [join(ROOT, "node_modules")], logLevel: "silent",
    loader: { ".css": "empty", ".png": "empty", ".jpg": "empty", ".svg": "empty", ".webp": "empty", ".glb": "empty" },
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const info = console.info; console.info = () => {};   // env.js prints its config on load
  try { return createRequire(import.meta.url)(out); } finally { console.info = info; }
}

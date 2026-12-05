#!/usr/bin/env node
// scripts/feature-map-check.mjs — keeps docs/FEATURE-MAP.md from falling behind.
//
// Lists every exported page component (an exported name ending in "Page")
// and every `handle*` handler defined anywhere in src/, then reports the
// names that docs/FEATURE-MAP.md does not mention.
//
//   node scripts/feature-map-check.mjs            # list missing names, exit 1 if any
//   node scripts/feature-map-check.mjs --index    # print a markdown index of all names (file:line)
//
// Read-only: it never changes a file. tests/featureMap.test.mjs runs it in npm test.

import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const SRC = join(ROOT, "src");
const MAP = join(ROOT, "docs", "FEATURE-MAP.md");

const PAGE_RE = /export\s+(?:default\s+)?(?:async\s+)?(?:function|const|let|class)\s+([A-Z]\w*Page)\b/g;
// `function handleX`, `const handleX =`, or an object-method / key at line start: `handleX(` / `handleX:`
const HANDLER_RES = [
  /\bfunction\s+(handle[A-Z]\w*)/g,
  /\b(?:const|let)\s+(handle[A-Z]\w*)\s*=/g,
  /^\s*(?:async\s+)?(handle[A-Z]\w*)\s*[:(]/gm,
];

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(jsx?|mjs)$/.test(name)) out.push(p);
  }
  return out;
}

function lineOf(text, index) {
  let n = 1;
  for (let i = 0; i < index; i++) if (text.charCodeAt(i) === 10) n++;
  return n;
}

/** Every page component and handler name in src/, with its first file:line. */
export function collectNames(srcDir = SRC) {
  const pages = new Map();
  const handlers = new Map();
  for (const file of walk(srcDir).sort()) {
    const text = readFileSync(file, "utf8");
    const rel = relative(ROOT, file).split("\\").join("/");
    for (const m of text.matchAll(PAGE_RE)) {
      if (!pages.has(m[1])) pages.set(m[1], `${rel}:${lineOf(text, m.index)}`);
    }
    for (const re of HANDLER_RES) {
      for (const m of text.matchAll(re)) {
        if (!handlers.has(m[1])) handlers.set(m[1], `${rel}:${lineOf(text, m.index)}`);
      }
    }
  }
  return { pages, handlers };
}

/** Names that the map text does not mention as a whole word. */
export function missingFromMap(mapText, names) {
  return [...names.keys()].filter((n) => !new RegExp(`\\b${n}\\b`).test(mapText)).sort();
}

export function checkFeatureMap({ srcDir = SRC, mapPath = MAP } = {}) {
  const { pages, handlers } = collectNames(srcDir);
  const mapText = existsSync(mapPath) ? readFileSync(mapPath, "utf8") : "";
  return {
    mapExists: mapText.length > 0,
    pages, handlers,
    missingPages: missingFromMap(mapText, pages),
    missingHandlers: missingFromMap(mapText, handlers),
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const r = checkFeatureMap();
  if (process.argv.includes("--index")) {
    console.log("| name | defined at |\n|---|---|");
    for (const [n, at] of [...r.pages, ...r.handlers].sort((a, b) => a[0].localeCompare(b[0]))) console.log(`| \`${n}\` | \`${at}\` |`);
    process.exit(0);
  }
  if (!r.mapExists) { console.error("docs/FEATURE-MAP.md is missing."); process.exit(1); }
  console.log(`Pages: ${r.pages.size}, handlers: ${r.handlers.size}.`);
  if (r.missingPages.length || r.missingHandlers.length) {
    if (r.missingPages.length) console.error(`Pages not in docs/FEATURE-MAP.md: ${r.missingPages.join(", ")}`);
    if (r.missingHandlers.length) console.error(`Handlers not in docs/FEATURE-MAP.md: ${r.missingHandlers.join(", ")}`);
    console.error("Add each one to docs/FEATURE-MAP.md (what it does, file:line) in the same PR.");
    process.exit(1);
  }
  console.log("docs/FEATURE-MAP.md mentions every page and handler.");
}

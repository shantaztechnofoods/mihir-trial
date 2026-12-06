#!/usr/bin/env node
// scripts/featuremap-lines.mjs — refreshes the `file:line` references in docs/FEATURE-MAP.md.
//
// A reference is refreshed only when it sits right next to a named symbol:
//   `handleSave` `:28`            `handleCreatePO` `handlers.js:26`
//   (`LoginPage`, `app/LoginPage.jsx:120`)      | `handleX` | `src/modules/m/handlers.js:12` |
// The symbol's definition (`function X`, `const X =`, `X(` / `X:` at line start, `class X`) is
// looked up by grep in the referenced file. A bare `:N` uses the file named last before it in the same
// section (the last one named); a short path (`handlers.js`) is resolved to the one src/ file of that name that
// defines the symbol. Ranges (`:10-20`) and references with no symbol beside them are left alone.
// When a file defines the symbol more than once, the definition nearest the old line wins.
//
//   node scripts/featuremap-lines.mjs           # list the stale references (exit 1 if any)
//   node scripts/featuremap-lines.mjs --write   # rewrite them in docs/FEATURE-MAP.md
//
// Docs only: it never touches src/.

import { readFileSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const MAP = join(ROOT, "docs", "FEATURE-MAP.md");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "node_modules") walk(p, out); }
    else if (/\.(jsx?|mjs|ts|sql)$/.test(name)) out.push(relative(ROOT, p).split("\\").join("/"));
  }
  return out;
}
const FILES = [...walk(join(ROOT, "src")), ...walk(join(ROOT, "supabase")), ...walk(join(ROOT, "scripts"))];
const textCache = new Map();
const lines = (f) => {
  if (!textCache.has(f)) textCache.set(f, readFileSync(join(ROOT, f), "utf8").split("\n"));
  return textCache.get(f);
};

/** src/ files whose path ends with the written path (`handlers.js`, `app/App.jsx`, `src/...`). */
function candidates(written) {
  const w = written.replace(/^\.?\//, "");
  return FILES.filter((f) => f === w || f.endsWith("/" + w));
}

const esc = (s) => s.replace(/[$]/g, "\\$");
/** 1-based line numbers where `name` is defined in file `f`. */
function definitions(f, name) {
  const n = esc(name);
  const res = [
    new RegExp(`\\bfunction\\s*\\*?\\s+${n}\\b`),
    new RegExp(`\\b(?:const|let|var|class)\\s+${n}\\b`),
    new RegExp(`^\\s*(?:export\\s+)?(?:async\\s+)?${n}\\s*[:(]`),
  ];
  const out = [];
  lines(f).forEach((l, i) => { if (res.some((r) => r.test(l))) out.push(i + 1); });
  return out;
}

const SPAN = /`([^`]+)`/g;
const REF = /^((?:[\w.-]+\/)*[\w.-]+\.(?:jsx?|mjs|ts|sql))?:(\d+)$/; // `path:N` or `:N` (no ranges)
const FILE = /^((?:[\w.-]+\/)*[\w.-]+\.(?:jsx?|mjs|ts|sql))(?::[\d-]+)?$/;
const IDENT = /^[A-Za-z_$][\w$]*$/;
const GAP = /^[\s,(|]*$/;

export function refresh(mapText) {
  const out = [];
  const changes = [];
  const unresolved = [];
  let paraFiles = []; // files named so far in the current paragraph / bullet, newest last
  const src = mapText.split("\n");
  src.forEach((line, li) => {
    if (/^#/.test(line)) paraFiles = []; // file context lasts for one section
    const spans = [...line.matchAll(SPAN)];
    let newLine = line;
    let shift = 0;
    spans.forEach((m, k) => {
      const body = m[1];
      const fm = body.match(FILE);
      const rm = body.match(REF);
      if (rm && k > 0) {
        const prev = spans[k - 1];
        const gap = line.slice(prev.index + prev[0].length, m.index);
        const sym = prev[1];
        // a page component named in prose points at a place inside the page (a list, a form), not its definition
        const prosePage = /Page$/.test(sym) && !line.startsWith("|");
        if (IDENT.test(sym) && GAP.test(gap) && !prosePage) {
          const old = Number(rm[2]);
          const written = rm[1];
          // explicit path: every file with that path counts. Bare `:N`: the file named last before it in this
          // section; if that file does not define the symbol, the newest earlier file that does, and then the
          // reference is written out with that file's name so it stays unambiguous.
          // still correct somewhere (e.g. the same local name in a page that is named only as a component): leave it
          if (!written && FILES.some((f) => /\.(jsx?|mjs)$/.test(f) && definitions(f, sym).includes(old))) return;
          let best = null;
          let named = written || "";
          const tries = written ? [written] : [...new Set(paraFiles.slice().reverse())];
          for (const w of tries) {
            for (const f of candidates(w)) {
              for (const d of definitions(f, sym)) {
                if (!best || Math.abs(d - old) < Math.abs(best.d - old)) best = { f, d };
              }
            }
            if (best) { if (!written && w !== tries[0]) named = w; break; }
          }
          if (!best) unresolved.push(`line ${li + 1}: \`${sym}\` \`${body}\``);
          else if (best.d !== old || named !== (written || "")) {
            const repl = `\`${named}:${best.d}\``;
            const at = m.index + shift;
            newLine = newLine.slice(0, at) + repl + newLine.slice(at + m[0].length);
            shift += repl.length - m[0].length;
            changes.push(`line ${li + 1}: \`${sym}\` ${written || best.f}:${old} -> ${best.d}`);
          }
        }
      }
      if (fm) paraFiles.push(fm[1]);
    });
    out.push(newLine);
  });
  return { text: out.join("\n"), changes, unresolved };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const before = readFileSync(MAP, "utf8");
  const r = refresh(before);
  for (const c of r.changes) console.log(c);
  if (process.argv.includes("--verbose")) for (const u of r.unresolved) console.log(`skip (symbol not found) ${u}`);
  console.log(`${r.changes.length} stale reference(s); ${r.unresolved.length} symbol(s) not found next to a reference.`);
  if (process.argv.includes("--write")) {
    if (r.text !== before) writeFileSync(MAP, r.text);
    console.log(r.changes.length ? "docs/FEATURE-MAP.md updated." : "Nothing to update.");
  } else if (r.changes.length) process.exit(1);
}

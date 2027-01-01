// Static-import graph of a built dist/assets folder (Vite / Rollup ES chunks).
// Used by scripts/health-check.mjs (bundle group) and tests/mtReportsLazy.test.mjs.
//
// 2026-12-11 (owner item 10, MT speed): the Machine Tracker chunk must not pull
// the report screens (Company A–Z report, Customer / On-hold / Pending-jobs
// reports) in through a static import; they load on demand
// (src/modules/machine-tracker/lazyReports.jsx). A static import is
// `import … from "./x.js"` / `import "./x.js"`; `import("./x.js")` is dynamic and
// is NOT followed.
import { gzipSync } from "node:zlib";

/** Chunk file names a chunk imports statically. */
export function staticDeps(text) {
  const out = new Set();
  const src = String(text || "");
  for (const m of src.matchAll(/(?:^|[;}\s])import\s*(?:[\w$*{}\s,]+?\s*from\s*)?["']\.\/([^"']+\.js)["']/g)) out.add(m[1]);
  // Rollup also writes `export { a } from "./x.js"` and `export * from "./x.js"`.
  for (const m of src.matchAll(/(?:^|[;}\s])export\s*(?:\*|\{[^}]*\})\s*from\s*["']\.\/([^"']+\.js)["']/g)) out.add(m[1]);
  return [...out];
}

/** Every chunk loaded together with `root` (root included). files = { name: text }. */
export function staticClosure(files, root) {
  const seen = new Set();
  const stack = [root];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f) || files[f] == null) continue;
    seen.add(f);
    for (const d of staticDeps(files[f])) stack.push(d);
  }
  return seen;
}

// 2027-01-01: was "data-report-doc-print" — the report viewer moved to its own lazy chunk (MtRareSheets.jsx), so the
// marker is now the Reports chooser's machine picker, which stays in MachinePage.jsx (the Machine Tracker page chunk).
export const MT_CHUNK_MARKER = "data-report-machine-pick";         // MachinePage.jsx (Reports chooser machine picker)
export const MT_REPORT_MARKERS = [
  "Machine production report · Company full report",               // reports/AtoZMachineReport.jsx
  "Pick a machine to see its customer report.",                    // reports/MachineReports.jsx
];

/**
 * files = { "index-abc.js": "<chunk text>", … } (JS chunks only).
 * Returns { mtChunk, closure:[…], raw, gz, leaked:[{ chunk, marker }] } or null when
 * no Machine Tracker chunk is found.
 */
export function mtReportsCheck(files, { mtMarker = MT_CHUNK_MARKER, reportMarkers = MT_REPORT_MARKERS } = {}) {
  const mtChunk = Object.keys(files).find((f) => files[f].includes(mtMarker));
  if (!mtChunk) return null;
  const closure = staticClosure(files, mtChunk);
  let raw = 0, gz = 0;
  const leaked = [];
  for (const f of closure) {
    const t = files[f];
    raw += Buffer.byteLength(t);
    gz += gzipSync(t, { level: 9 }).length;
    for (const mk of reportMarkers) if (t.includes(mk)) leaked.push({ chunk: f, marker: mk });
  }
  return { mtChunk, closure: [...closure], raw, gz, leaked };
}

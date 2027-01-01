// 2026-12-11 — owner approved item 10 (11:47 IST; Machine Tracker is LOCKED):
//   (1) MT speed: the report screens load on demand, not in the Machine Tracker download;
//   (2) phone text floor: meta never under 12px, body never under 13px (CSS only);
//   (3) the keyboard lifts the focused box in the MT report forms, incl. the Critical
//       serials sheets portaled outside the tracker root (same lift as #569).
// Every test here fails on main 0a68073 (before the change) and passes after it.
// The real bundle proof is the CI step "Bundle budget" (scripts/health-check.mjs
// --only bundle --require-dist): it fails when a chunk loaded statically with the
// Machine Tracker chunk holds report-screen text.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readSrc } from "./helpers/source.mjs";
import { staticDeps, staticClosure, mtReportsCheck, MT_CHUNK_MARKER, MT_REPORT_MARKERS } from "../scripts/lib/chunk-graph.mjs";

const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
const MP = () => strip(readSrc("src/modules/machine-tracker/MachinePage.jsx"));

// ── (1) report screens on demand ───────────────────────────────────────────
test("(1) MachinePage no longer imports the report screens from the reports module statically", () => {
  // 2027-01-01: the report viewer moved verbatim into MtRareSheets.jsx (loaded on demand, MT chunk budget) — read both
  const src = MP() + strip(readSrc("src/modules/machine-tracker/MtRareSheets.jsx"));
  const fromReports = [...src.matchAll(/import\s*\{([^}]*)\}\s*from\s*"\.\.\/reports\/index\.js"/g)].map((m) => m[1]).join(",");
  for (const c of ["AtoZMachineReport", "CustomerMachineReport", "OnHoldReport", "PendingJobsReport"]) {
    assert.ok(!new RegExp(`\\b${c}\\b`).test(fromReports), `${c} still comes in statically from ../reports/index.js`);
  }
  assert.match(src, /import \{ AtoZMachineReport, CustomerMachineReport, OnHoldReport, PendingJobsReport \} from "\.\/lazyReports\.jsx";/);
  // the helpers it needs at once are still imported (unchanged behaviour)
  assert.match(fromReports, /RPT_PERIODS/); assert.match(fromReports, /canOpenReport/); assert.match(fromReports, /printWithTitle/);
});

test("(1) lazyReports: React.lazy + importWithReload + error box + skeleton, same component names", () => {
  const src = strip(readSrc("src/modules/machine-tracker/lazyReports.jsx"));
  assert.match(src, /\blazy\(\(\) => preloadMtReports\(\)\.then\(\(m\) => \(\{ default: m\[name\] \}\)\)\)/);
  assert.match(src, /importWithReload\(loadReports\)/);
  assert.match(src, /const \{ AtoZMachineReport, CustomerMachineReport, OnHoldReport, PendingJobsReport \} = await import\("\.\.\/reports\/index\.js"\);/, "dynamic import, through the module's index.js");
  assert.match(src, /<SafeBoundary[^>]*>\s*<Suspense fallback=\{<MtReportSkeleton \/>\}>/);
  assert.match(src, /data-report-loading/);
  for (const c of ["AtoZMachineReport", "CustomerMachineReport", "OnHoldReport", "PendingJobsReport"]) {
    assert.match(src, new RegExp(`export const ${c} = onDemand\\("${c}"\\);`));
  }
  assert.match(src, /^preloadMtReportsWhenIdle\(\);$/m, "the code is warmed in the background, so Print finds it there");
  assert.doesNotMatch(src, /^import[^;]*from "\.\.\/reports\/index\.js"/m, "no static import of the reports module");
});

test("(1) chunk graph: static imports are followed, dynamic import() is not", () => {
  assert.deepEqual(staticDeps('import{a as b}from"./x.js";import"./y.js";const z=()=>import("./lazy.js");export{q}from"./w.js";').sort(), ["w.js", "x.js", "y.js"]);
  const files = { "mt.js": 'import{a}from"./shared.js";x(()=>import("./rep.js"))', "shared.js": "export const a=1", "rep.js": "x" };
  assert.deepEqual([...staticClosure(files, "mt.js")].sort(), ["mt.js", "shared.js"]);
});

test("(1) chunk graph: a report screen statically loaded with the MT chunk is caught; on demand passes", () => {
  const [atoz, cust] = MT_REPORT_MARKERS;
  const before = {
    "index-mt.js": `import{R}from"./MachineReports-x.js";h("button",{"${MT_CHUNK_MARKER}":1})`,
    "MachineReports-x.js": `export const R=()=>h("div",null,"${atoz}","${cust}")`,
  };
  const b = mtReportsCheck(before);
  assert.equal(b.mtChunk, "index-mt.js");
  assert.equal(b.leaked.length, 2, "the old static import is flagged");
  const after = {
    "index-mt.js": `const L=()=>import("./index-reports.js");h("button",{"${MT_CHUNK_MARKER}":1})`,
    "index-reports.js": `export const R=()=>h("div",null,"${atoz}","${cust}")`,
  };
  const a = mtReportsCheck(after);
  assert.deepEqual(a.leaked, []);
  assert.ok(a.raw < b.raw, "the Machine Tracker download is smaller");
  // the markers really are the report screens' own text (and not in MachinePage)
  assert.ok(readSrc("src/modules/reports/AtoZMachineReport.jsx").includes(atoz));
  assert.ok(readSrc("src/modules/reports/MachineReports.jsx").includes(cust));
  assert.ok(readSrc("src/modules/machine-tracker/MachinePage.jsx").includes(MT_CHUNK_MARKER));
  assert.ok(!readSrc("src/modules/machine-tracker/MachinePage.jsx").includes(atoz) && !readSrc("src/modules/machine-tracker/MachinePage.jsx").includes(cust));
});

test("(1) CI bundle step checks the Machine Tracker chunk on the real build", () => {
  const hc = fs.readFileSync(new URL("../scripts/health-check.mjs", import.meta.url), "utf8");
  assert.match(hc, /import \{ mtReportsCheck \} from "\.\/lib\/chunk-graph\.mjs";/);
  assert.match(hc, /report\("bundle", "Machine Tracker report screens load on demand \(not in its static chunks\)"/);
  const ci = fs.readFileSync(new URL("../.github/workflows/ci.yml", import.meta.url), "utf8");
  assert.match(ci, /node scripts\/health-check\.mjs --only bundle --require-dist/);
});

// ── (2) phone text floor ───────────────────────────────────────────────────
const CSS = () => readSrc("src/modules/machine-tracker/mtMotion.css");
const phoneBlock = () => {
  const css = CSS();
  const i = css.indexOf("phone text floor for Machine");
  assert.ok(i > 0, "the phone text floor block exists");
  const at = css.indexOf("@media screen and (max-width: 767.98px) {", i);
  assert.ok(at > 0, "it is phone only (screen, max-width 767.98px) — desktop and print untouched");
  return css.slice(at, css.indexOf("\n}\n", at) + 2);   // this @media block only
};
const esc = (px) => `.text-\\[${px.replace(".", "\\.")}px\\]`;

test("(2) every text size under 12px used in Machine Tracker / Pending Jobs / Trial Certificate is lifted on a phone", () => {
  const block = phoneBlock();
  const meta = block.slice(0, block.indexOf("font-size: 12px !important;"));
  const used = new Set();
  for (const dir of ["machine-tracker", "pending-jobs", "trial-certificate"]) {
    for (const f of fs.readdirSync(new URL(`../src/modules/${dir}/`, import.meta.url))) {
      if (!/\.jsx?$/.test(f)) continue;
      for (const m of readSrc(`src/modules/${dir}/${f}`).matchAll(/text-\[(\d+(?:\.\d+)?)px\]/g)) if (Number(m[1]) < 12) used.add(m[1]);
    }
  }
  assert.ok(used.size >= 5, `found the small sizes (${[...used]})`);
  const missing = [...used].filter((px) => !meta.includes(esc(px)));
  assert.deepEqual(missing, [], `small sizes with no phone floor: ${missing.map((x) => x + "px")}`);
  assert.match(meta, /:is\(\.mt-premium, \.rcs-view-backdrop, \.rcs-sheet-backdrop\)/, "the portaled Critical serials sheets too");
  // CI caught this once: a line break before ":not(" is a DESCENDANT combinator, and the rule then
  // matched nothing. The exclusions must sit on the same compound selector.
  assert.doesNotMatch(block, /\)\s+:not\(\.mt-report-sheet/, "no whitespace before the :not() exclusions");
});

test("(2) Machine Tracker's own CSS classes under 12px are lifted too (print previews keep their scale)", () => {
  const block = phoneBlock();
  const meta = block.slice(0, block.indexOf("font-size: 12px !important;"));
  const body = block.slice(block.indexOf("font-size: 12px !important;"));
  for (const f of ["rackSerials.css", "machine3d.css"]) {
    const css = readSrc(`src/modules/machine-tracker/${f}`).replace(/\/\*[\s\S]*?\*\//g, "");
    for (const m of css.matchAll(/([^{}]+)\{[^{}]*?font-size:\s*(\d+(?:\.\d+)?)px/g)) {
      if (Number(m[2]) >= 12) continue;
      const sel = m[1].trim().split(",").map((s) => s.trim()).filter((s) => s.startsWith("."));
      for (const s of sel) assert.ok(meta.includes(s) || body.includes(s), `${f}: "${s}" is ${m[2]}px on a phone`);
    }
  }
  assert.match(meta, /\.mt-kpi-label/, "the 9px KPI labels (index.css phone rule)");
  for (const keep of [".mt-report-sheet *", ".mr-paper *", ".r4-doc *", ".tc-sheet *", "svg *"]) assert.ok(block.includes(`:not(${keep})`), `${keep} keeps its print scale`);
});

test("(2) body text (sentences, labels, typed text) is 13px on a phone; nothing gets smaller", () => {
  const block = phoneBlock();
  const bodyRule = block.slice(block.indexOf("font-size: 12px !important;"), block.indexOf("font-size: 13px !important;"));
  for (const el of ["p, li, label, .rcs-fix-note", ".leading-snug", String.raw`.text-\[12px\]`, ".text-xs"]) assert.ok(bodyRule.includes(el), `body rule covers ${el}`);
  assert.match(block, /font-size: 13px !important;/);
  // CI caught this once: fields are 16px on a touch phone (shared/ui/touch.css, no iPhone zoom); a 13px
  // !important rule made the SRM certificate boxes SMALLER. The floor never targets typed-text fields.
  assert.doesNotMatch(block, /\b(input|textarea|select)\b/, "no field selectors in the phone text floor");
  assert.match(block, /:not\(\[class\]\)[\s\S]*?font-size: max\(13px, 1em\) !important;/, "class-less body text: at least 13px, never below what it inherits");
  // size only: the block sets nothing but font-size
  const decls = [...block.slice(0, block.lastIndexOf("}")).matchAll(/([a-z-]+)\s*:\s*[^;{}]+;/g)].map((m) => m[1]).filter((p) => !/^(not|is)$/.test(p));
  assert.deepEqual([...new Set(decls)], ["font-size"]);
});

// ── (3) keyboard lift in the MT report forms ───────────────────────────────
test("(3) the Reports sheet and the report viewer sit inside the tracker root, where #569's lift is installed", () => {
  const src = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  const root = src.indexOf('<div className="flex-1 overflow-y-auto mt-premium" ref={mtRootRef}>');
  assert.ok(root > 0);
  // 2027-01-01: the report viewer moved verbatim into MtRareSheets.jsx (MT chunk budget); it is rendered in place at
  // its old spot (<ReportDocSheet … /> inside the root), and that file portals nothing out of the root either.
  const rare = readSrc("src/modules/machine-tracker/MtRareSheets.jsx");
  assert.ok(src.indexOf("data-reports-chooser") > root && src.indexOf("{reportDoc && <ReportDocSheet ") > root);
  assert.ok(rare.includes("data-report-viewer="));
  assert.doesNotMatch(src, /createPortal/, "no MachinePage sheet is portaled out of the root");
  assert.doesNotMatch(rare, /createPortal/, "no moved sheet is portaled out of the root");
  assert.match(readSrc("src/modules/machine-tracker/mtMotion.js"), /installKeyboardLift\(rootRef\.current\)/);
});

test("(3) the Critical serials sheets (portaled to <body>) install the same keyboard lift on their backdrop", () => {
  const src = strip(readSrc("src/modules/machine-tracker/RackCriticalSerials.jsx"));
  assert.match(src, /import \{ installKeyboardLift \} from "\.\/mtKeyboard\.js";/);
  assert.match(src, /useEffect\(\(\) => \(on && ref\.current \? installKeyboardLift\(ref\.current\) : undefined\), \[on\]\);/);
  assert.match(src, /const kbRef = useKeyboardLift\(open\);/);
  assert.match(src, /<div ref=\{kbRef\} className="modal-backdrop rcs-view-backdrop" data-machine-serials-sheet/);
  assert.match(src, /const kbRef = useKeyboardLift\(true\);/);
  assert.match(src, /<div ref=\{kbRef\} className="modal-backdrop rcs-sheet-backdrop" data-serial-fix-sheet/);
  const css = CSS();
  assert.match(css, /@media \(max-width: 767\.98px\) \{\s*:is\(\.rcs-view-backdrop, \.rcs-sheet-backdrop\)\[data-kb-open\] \{\s*padding-bottom: var\(--mt-kb, 0px\) !important;/);
  assert.match(css, /:is\(\.rcs-view-backdrop, \.rcs-sheet-backdrop\)\[data-kb-open\] > div \{\s*max-height: calc\(100dvh - var\(--mt-kb, 0px\) - 12px\) !important;/);
});

test("(3) the lift on a portaled backdrop really marks the keyboard and scrolls the box up (fake phone)", async () => {
  const { installKeyboardLift } = await import("../src/modules/machine-tracker/mtKeyboard.js");
  // A minimal DOM: backdrop > panel > body(scrolls) > input, a 780px phone, keyboard takes 340px.
  const listeners = {}; const vvL = {}; const timers = [];
  const attrs = {}; const style = { setProperty: (k, v) => { attrs[k] = v; }, removeProperty: (k) => { delete attrs[k]; } };
  const body = { scrollTop: 0, scrollHeight: 2000, clientHeight: 400, parentElement: null, tagName: "DIV" };
  const input = { tagName: "INPUT", type: "text", isConnected: true, parentElement: body, closest: () => null,
    getBoundingClientRect: () => ({ top: 600 - body.scrollTop, bottom: 644 - body.scrollTop }) };
  const root = { style, setAttribute: (k) => { attrs[k] = ""; }, removeAttribute: (k) => { delete attrs[k]; },
    addEventListener: (t, f) => { listeners[t] = f; }, removeEventListener: (t) => { delete listeners[t]; }, contains: () => true };
  const vv = { height: 780, offsetTop: 0, addEventListener: (t, f) => { vvL[t] = f; }, removeEventListener: () => {} };
  const doc = { body: {} }; body.parentElement = doc.body;
  const win = { document: doc, innerHeight: 780, visualViewport: vv, matchMedia: () => ({ matches: true }),
    setTimeout: (fn) => { timers.push(fn); return timers.length; }, clearTimeout: () => {}, addEventListener: () => {}, removeEventListener: () => {} };
  const g = globalThis.getComputedStyle, gd = globalThis.document; globalThis.document = doc; globalThis.getComputedStyle = (el) => ({ overflowY: el === body ? "auto" : "visible", position: "static" });
  try {
    const off = installKeyboardLift(root, win);
    listeners.focusin({ target: input });
    vv.height = 440;                       // keyboard up
    while (timers.length) timers.shift()();
    assert.equal(attrs["--mt-kb"], "340px");
    assert.ok("data-kb-open" in attrs);
    const r = input.getBoundingClientRect();
    assert.ok(r.bottom <= 440 - 16 + 0.5, `box bottom ${r.bottom} is above the keyboard`);
    off();
    assert.ok(!("data-kb-open" in attrs));
  } finally { globalThis.getComputedStyle = g; globalThis.document = gd; }
});

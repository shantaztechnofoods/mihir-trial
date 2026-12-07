// CHAUKIDAR — module-folder guards (draft, 2026-12-07, hardening D).
// Same style as tests/chaukidar.test.mjs: fail only on NEW offenders; every
// offender that exists today sits in an ALLOWLIST with a reason. When a fix PR
// removes an offender, delete its allowlist line in the same PR.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, readSrc, srcFiles, stripComments } from "./helpers/source.mjs";

const MODULES = fs.readdirSync(path.join(ROOT, "src/modules"), { withFileTypes: true })
  .filter((d) => d.isDirectory()).map((d) => d.name).sort();
const rel = (abs) => path.relative(ROOT, abs).split(path.sep).join("/");
const lineCount = (f) => readSrc(f).split("\n").length;
const stale = (t, allow, seen) => {
  for (const k of Object.keys(allow)) if (!seen.has(k)) t.diagnostic(`stale allowlist entry (fixed?) — delete it: ${k}`);
};

// Every import specifier in a file: static from, bare side-effect, dynamic import(), CSS @import.
function specifiers(code) {
  const out = [];
  const res = [
    /\bfrom\s*["']([^"']+)["']/g,
    /^\s*import\s*["']([^"']+)["']/gm,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /@import\s+(?:url\()?["']([^"']+)["']/g,
  ];
  for (const re of res) { let m; while ((m = re.exec(code))) out.push(m[1]); }
  return out;
}
const codeFiles = (dir) => {
  const out = [];
  const walk = (d) => { for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
    const r = `${d}/${e.name}`; if (e.isDirectory()) walk(r); else if (/\.(js|jsx|mjs|css)$/.test(e.name)) out.push(r); } };
  walk(dir); return out;
};

// ── 14. Folder rules, including dynamic import() and CSS @import ────────────
// scripts/health-check.mjs checks static imports in Trial CI only (job health);
// ERP LIVE CI has no health job. This puts the same rules inside npm test so
// both repos enforce them.
test("chaukidar 14: folder rules — modules ↛ app, shared ↛ app/modules, cross-module only via index.js", () => {
  const bad = [];
  for (const f of [...codeFiles("src/modules"), ...codeFiles("src/shared")]) {
    const code = stripComments(readSrc(f));
    for (const s of specifiers(code)) {
      if (!s.startsWith(".")) continue;
      const target = rel(path.resolve(path.join(ROOT, path.dirname(f)), s));
      const from = f.split("/");
      if (target.startsWith("src/app/") || target === "src/app") {
        bad.push(`${f} imports ${s} (no module/shared file may import src/app)`);
      } else if (from[1] === "shared" && target.startsWith("src/modules/")) {
        bad.push(`${f} imports ${s} (src/shared must not import a module)`);
      } else if (from[1] === "modules" && target.startsWith("src/modules/")) {
        const tm = target.split("/")[2];
        if (tm !== from[2] && target !== `src/modules/${tm}/index.js`) {
          bad.push(`${f} imports ${s} (use ../${tm}/index.js)`);
        }
      }
    }
  }
  assert.deepEqual(bad, [], `Folder-rule breaks:\n${bad.join("\n")}`);
});

// ── 15. README lists every file in its folder (health-check WARN → FAIL) ────
// The 14 gaps found at guard creation (audit D 2026-12-07) were fixed in the same PR
// (README rows only), so nothing is allowlisted. Add a row to the README instead.
const README_ALLOW = {};
test("chaukidar 15: every module README names every code file in its folder", (t) => {
  const bad = [], seen = new Set();
  for (const m of MODULES) {
    const dir = `src/modules/${m}`;
    const md = readSrc(`${dir}/README.md`);
    for (const f of fs.readdirSync(path.join(ROOT, dir))) {
      if (!/\.(js|jsx|mjs)$/.test(f) || md.includes(f)) continue;   // same file set as health-check CODE_EXT
      const k = `${dir}::${f}`;
      if (README_ALLOW[k]) { seen.add(k); continue; }
      bad.push(`${dir}/README.md does not list ${f}`);
    }
  }
  stale(t, README_ALLOW, seen);
  assert.deepEqual(bad, [], bad.join("\n"));
});

// ── 16. File size ceiling: no NEW file over 1500 lines; big ones may not grow ─
const SIZE_CEILING = 1500;
const SIZE_ALLOW = {
  "src/modules/machine-tracker/MachinePage.jsx": 5800,  // 5773 today — split later (frozen; pure-move PR, owner OK)
  "src/modules/whatsapp/WhatsAppPage.jsx": 1900,        // 1881 today
  "src/modules/bom/BOMDrawer.jsx": 1780,                // 1756 today — frozen
};
test("chaukidar 16: module/shared files stay under 1500 lines (listed big files may not grow)", (t) => {
  const bad = [], seen = new Set();
  for (const f of [...srcFiles("src/modules"), ...srcFiles("src/shared")]) {
    const n = lineCount(f);
    const cap = SIZE_ALLOW[f] ?? SIZE_CEILING;
    if (SIZE_ALLOW[f]) seen.add(f);
    if (n > cap) bad.push(`${f}: ${n} lines (cap ${cap}) — move a sub-component into its own file`);
  }
  stale(t, SIZE_ALLOW, seen);
  assert.deepEqual(bad, [], bad.join("\n"));
});

// ── 17. One pending-fulfil reducer, one duration formatter ─────────────────
// The "reduce pendingLog by a fulfil map" logic exists 4× and has ALREADY
// drifted (inward + order-pipeline skip roundQty, pending-stock rounds).
// Any NEW copy fails; the fix moves all four onto one pure helper.
const FULFIL_ALLOW = {
  "src/modules/inward/handlers.js": "copy 1 at guard creation (no roundQty)",
  "src/modules/order-pipeline/handlers.js": "copy 2 (no roundQty)",
  "src/modules/pending-stock/handlers.js": "copies 3+4 (roundQty)",
};
// Minutes → "1h 40m" text. Allowed homes only; screens import formatDuration / rptDur / shortLeft.
const DUR_ALLOW = {
  "src/utils/handoverLogic.js": "formatDuration — the canonical one",
  "src/modules/reports/reportFormat.js": "rptDur — long words for printed reports",
  "src/modules/machine-tracker/timeRing.js": "fmt — duplicate of formatDuration short form; MT frozen",
  "src/modules/machine-tracker/mtUx.js": "shortLeft — phone strip ('2d 5h left'); MT frozen",
  "src/modules/reports/ReportCenterPage.jsx": "mins (:669) — '30h 5m' with no days, differs from formatDuration; fix: use rptDur",
};
test("chaukidar 17: no new copy of the pending-fulfil reducer or a minutes→text formatter", (t) => {
  const bad = [], seen = new Set();
  for (const f of [...srcFiles("src/modules"), ...srcFiles("src/shared"), ...srcFiles("src/app"), ...srcFiles("src/utils")]) {
    const c = stripComments(readSrc(f));
    if (/pendingQty\s*-\s*[\w.()[\]]+[\s\S]{0,80}issueQty:\s*(roundQty\()?\(?\s*\w+\.issueQty\s*\|\|\s*0\)/.test(c)
        && /\.reduce\(\s*\(acc,\s*p\)/.test(c)) {
      if (FULFIL_ALLOW[f]) seen.add(f); else bad.push(`${f}: new pending-fulfil reducer copy — use the shared helper`);
    }
    if (/Math\.floor\(\s*\w+\s*\/\s*(1440|60)\s*\)/.test(c) && /%\s*(1440|60)\b/.test(c) && /`\$\{\w+\}(h|d| day| h|m)\b/.test(c)) {
      if (DUR_ALLOW[f]) seen.add(f); else bad.push(`${f}: new minutes→text formatter — import formatDuration (utils/handoverLogic.js)`);
    }
  }
  stale(t, { ...FULFIL_ALLOW, ...DUR_ALLOW }, seen);
  assert.deepEqual(bad, [], bad.join("\n"));
});

// ── 18. Every module is covered by regression floors + FEATURE-MAP section ─
test("chaukidar 18: every src/modules/<m> has a regression floor, a FEATURE-MAP section, MODULE.json", () => {
  const reg = fs.readFileSync(path.join(ROOT, "tests/regression.test.mjs"), "utf8");
  const fm = fs.readFileSync(path.join(ROOT, "docs/FEATURE-MAP.md"), "utf8");
  const bad = [];
  for (const m of MODULES) {
    if (!reg.includes(`"src/modules/${m}":`)) bad.push(`${m}: no FOLDER_FLOORS entry in tests/regression.test.mjs`);
    if (!new RegExp(`^## .*\\(\`modules/${m}/\``, "m").test(fm)) bad.push(`${m}: no "## … (\`modules/${m}/\`)" section in docs/FEATURE-MAP.md`);
    if (!fs.existsSync(path.join(ROOT, `src/modules/${m}/MODULE.json`))) bad.push(`${m}: no MODULE.json`);
  }
  assert.deepEqual(bad, [], bad.join("\n"));
});

// Page-level components a module exports must be in regression PAGE_COMPONENTS.
const PAGE_ALLOW = {
  AuditHistoryPage: "not in PAGE_COMPONENTS at guard creation — add it",
  UserManagementPage: "same", RoleManagementPage: "same",
  TrialCertificateModal: "same (frozen module)", TrialCertificatePrintModal: "same", TrialCertificateSheet: "same",
  ReadyMachinesPopup: "same", JobHistory: "same", PendingJobRows: "same", BomLineCheckPointsModal: "same (frozen module)",
};
test("chaukidar 18b: every *Page/*Modal/*Sheet/*Drawer a module exports is in the regression inventory", (t) => {
  const reg = fs.readFileSync(path.join(ROOT, "tests/regression.test.mjs"), "utf8");
  const bad = [], seen = new Set();
  for (const m of MODULES) {
    const idx = readSrc(`src/modules/${m}/index.js`);
    const names = [...idx.matchAll(/export\s*\{([^}]*)\}/g)].flatMap((x) => x[1].split(","))
      .map((s) => s.trim().split(/\s+as\s+/).pop()).filter((n) => /(Page|Modal|Sheet|Drawer|Popup|Rows|History)$/.test(n || ""));
    for (const n of names) {
      if (reg.includes(`"${n}"`)) continue;
      if (PAGE_ALLOW[n]) { seen.add(n); continue; }
      bad.push(`${m}: ${n} is exported but not in PAGE_COMPONENTS`);
    }
  }
  stale(t, PAGE_ALLOW, seen);
  assert.deepEqual(bad, [], bad.join("\n"));
});

// ── 19. Dead files: every module/shared file is imported by something ───────
const DEAD_ALLOW = {
  "src/modules/order-pipeline/PurchasePage.jsx": "old screen, not in menu (FEATURE-MAP §7); delete with its chaukidar/deadButtons allowlist lines",
  "src/modules/order-pipeline/ApprovalsPage.jsx": "old screen, not in menu; delete or wire",
  "src/shared/coreVersion.js": "read by scripts/module-check + core-package, not by the app",
  "src/shared/motion/MotionProvider.jsx": "built for UI P0 but never mounted",
};
test("chaukidar 19: no unreferenced file in src/modules or src/shared", (t) => {
  const all = codeFiles("src").map((f) => [f, readSrc(f)]);
  const bad = [], seen = new Set();
  for (const f of [...codeFiles("src/modules"), ...codeFiles("src/shared")]) {
    const b = path.basename(f);
    if (b === "index.js") continue;
    const used = all.some(([g, s]) => g !== f && specifiers(s).some((sp) => sp.split("?")[0].endsWith(`/${b}`)));
    if (used) continue;
    if (DEAD_ALLOW[f]) { seen.add(f); continue; }
    bad.push(`${f} is not imported anywhere — wire it or delete it`);
  }
  stale(t, DEAD_ALLOW, seen);
  assert.deepEqual(bad, [], bad.join("\n"));
});

// ── 20. Every React.lazy in a module has an error boundary + reload-on-stale ─
const LAZY_ALLOW = {
  "src/modules/machine-tracker/Machine3DButton.jsx": "lazy 3D sheet with no boundary and no importWithReload; frozen MT — fix with owner OK",
};
test("chaukidar 20: lazy() chunks in modules use importWithReload and sit inside an error boundary", (t) => {
  const bad = [], seen = new Set();
  for (const f of srcFiles("src/modules")) {
    const c = stripComments(readSrc(f));
    if (!/\blazy\s*\(/.test(c)) continue;
    const reload = /importWithReload/.test(c);
    const boundary = /getDerivedStateFromError|SafeBoundary|ErrorBoundary/.test(c);
    if (reload && boundary) continue;
    if (LAZY_ALLOW[f]) { seen.add(f); continue; }
    if (f === "src/modules/dashboard/ProductionLinePanel.jsx" && boundary) continue; // own boundary; loader retries on tap
    bad.push(`${f}: lazy() without ${reload ? "" : "importWithReload "}${boundary ? "" : "an error boundary"}`);
  }
  stale(t, LAZY_ALLOW, seen);
  assert.deepEqual(bad, [], bad.join("\n"));
});

// ── 21. Admin check written inline instead of one helper ────────────────────
const ADMIN_RE = /role\s*===\s*["']super_admin["']\s*\|\|\s*[\w?.]*role\s*===\s*["']Admin["']/g;
const ADMIN_ALLOW = {
  "src/modules/machine-tracker/handlers.js": 4, "src/modules/machine-tracker/MachinePage.jsx": 1,
  "src/modules/pending-jobs/handlers.js": 1, "src/modules/pending-jobs/pendingJobs.js": 1,
  "src/modules/reports/ReportCenterPage.jsx": 1, "src/modules/reports/reportCenterLogic.js": 1,
};
test("chaukidar 21: no new inline 'super_admin || Admin' check — use isAdminUser()", (t) => {
  const bad = [], seen = new Set();
  for (const f of [...srcFiles("src/modules"), ...srcFiles("src/shared")]) {
    const n = (stripComments(readSrc(f)).match(ADMIN_RE) || []).length;
    if (!n) continue;
    const cap = ADMIN_ALLOW[f] ?? 0;
    if (ADMIN_ALLOW[f] != null) seen.add(f);
    if (n > cap) bad.push(`${f}: ${n} inline admin checks (allowed ${cap}) — import isAdminUser`);
  }
  stale(t, ADMIN_ALLOW, seen);
  assert.deepEqual(bad, [], bad.join("\n"));
});

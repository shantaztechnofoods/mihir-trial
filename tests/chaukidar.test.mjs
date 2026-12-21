// CHAUKIDAR — the watchman (2026-12-06).
//
// On 2026-12-06 twenty audit agents found ~70 bugs. Most of them belong to a
// handful of bug CLASSES. This file scans src/ for each class and fails only on
// NEW occurrences: every offender that existed when the guard was written sits in
// that check's ALLOWLIST with a one-line reason. When a fix PR removes an
// offender, delete its allowlist line in the same PR (a stale entry is reported
// as a test diagnostic, not a failure, so in-flight fix PRs stay green).
//
// Never add an allowlist line just to make a red test green: fix the code, or
// write down the real reason the hit is safe. docs/CHAUKIDAR.md says, per check,
// what it prevents and how to fix a hit.
//
// Two classes live in older guard files and are extended there, not duplicated:
//   check 3 (dead buttons)      → tests/deadButtons.test.mjs
//   check 6 (UTC / raw dates)   → tests/bugClassGuards.test.mjs
// Checks 9-13 (chaukidar 2, same day) guard the crash / CI-gap classes: TDZ at
// login, backup vs migrations, npm test list, e2e suite map, timer text.
//
// Allowlist keys are "file::key" (the key is stable across line moves: a
// function name, a field, a storage key ...). Set CHAUKIDAR_PRINT=1 to print
// every hit with its key.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, readSrc, srcFiles } from "./helpers/source.mjs";
import { tdzHits } from "./helpers/tdz.mjs";
import { BACKUP_TABLES, BACKUP_EXCLUDED_TABLES } from "../src/modules/settings/backupData.js";
import { formatDuration } from "../src/utils/handoverLogic.js";
import { shortLeft } from "../src/modules/machine-tracker/mtUx.js";
import { ringState } from "../src/modules/machine-tracker/timeRing.js";
import { humanTarget } from "../src/modules/dashboard/productionLine.js";
import { spawnSync, execFileSync } from "node:child_process";

const SCAN_DIRS = ["src/app", "src/modules", "src/shared", "src/stores"];
const scanFiles = (dirs = SCAN_DIRS) => dirs.flatMap((d) => srcFiles(d));

// Blank out comments but keep every newline, so line numbers stay true.
export function blankComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[\s;{}()])\/\/.*$/gm, (m, pre) => pre + " ".repeat(m.length - pre.length));
}

const cache = new Map();
function code(f) {
  if (!cache.has(f)) cache.set(f, blankComments(readSrc(f)));
  return cache.get(f);
}
const lineOf = (src, idx) => src.slice(0, idx).split("\n").length;

// hits: [{ file, line, key, text }]. Fails on hits whose "file::key" is not
// allowlisted; reports allowlist entries that no longer match.
function judge(t, name, hits, allow) {
  if (process.env.CHAUKIDAR_PRINT) {
    for (const h of hits) console.log(`[${name}] "${h.file}::${h.key}"  (${h.file}:${h.line}: ${h.text})`);
  }
  for (const [k, why] of Object.entries(allow)) {
    assert.ok(typeof why === "string" && why.trim().length > 5, `${name}: allowlist entry ${k} needs a one-line reason`);
  }
  const fresh = hits.filter((h) => !(`${h.file}::${h.key}` in allow));
  const seen = new Set(hits.map((h) => `${h.file}::${h.key}`));
  const stale = Object.keys(allow).filter((k) => !seen.has(k));
  if (stale.length) t.diagnostic(`${name}: allowlist entries no longer hit — delete them: ${stale.join(", ")}`);
  assert.deepEqual(
    fresh.map((h) => `${h.file}:${h.line} [${h.key}] ${h.text}`),
    [],
    `${name}: NEW occurrence(s). Fix them (see docs/CHAUKIDAR.md), do not allowlist without a real reason.`,
  );
}

// ═══ 1. Success toast after an un-awaited async save ═══════════════════════
// `onSave(x); showToast("Saved")` shows "Saved" before the save ran. If the save
// fails (RLS, network, validation) the worker has already been told it worked.
// Await the call (or show the toast in its .then / on its returned result).
const TOAST_WORDS = /\b(Saved|Updated|Added|Received|Issued|Archived|Created|Deleted|Removed|Restored|Submitted|Transferred|Accepted|Approved)\b/;
const TOAST_CALL = /\b(showToast|setToast|toast|flash[A-Z]\w*|setFlash|setSuccess\w*|setSaved\w*)\s*\(/;
const CHECK1_ALLOW = {
  "src/modules/order-pipeline/PurchasePage.jsx::onUpdatePO": "PO edit/approve toast shown before handleUpdatePO resolves; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/order-pipeline/PurchasePage.jsx::onCreatePO": "'PO Created' toast before handleCreatePO resolves; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/order-pipeline/PurchasePage.jsx::onDeletePO": "'PO Deleted' toast before handleDeletePO resolves; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/outward/OutwardPage.jsx::onAddOutward": "'Issued' toast before handleAddOutward resolves; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/pending-stock/PendingPage.jsx::onFulfillPending": "'Issued' toast before handleFulfillPending resolves; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/pending-stock/PendingPage.jsx::onFulfillGroup": "'Issued' toast before handleFulfillGroup resolves; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
};
function check1Hits() {
  const hits = [];
  const callRe = /(^|[^\w.])((?:on|handle)[A-Z]\w*)\s*\(/g;
  for (const f of scanFiles()) {
    const lines = code(f).split("\n");
    lines.forEach((line, i) => {
      callRe.lastIndex = 0;
      let m;
      while ((m = callRe.exec(line))) {
        const fn = m[2];
        const before = line.slice(0, m.index + m[1].length);
        if (/\bawait\s*$/.test(before) || /\bfunction\s*$/.test(before) || /\.then\s*\(\s*$/.test(before)) continue;
        if (/\breturn\s*$/.test(before)) continue;                       // result handed to the caller
        if (/(const|let|var)\s+\w+\s*=\s*$/.test(before)) continue;      // result captured and (usually) checked
        if (/=\s*(async\s*)?\(?[^)]*\)?\s*=>\s*$/.test(before) && /^\s*(const|let)\s/.test(line)) continue; // a definition
        const rest = line.slice(m.index);
        const windowTxt = [rest, ...lines.slice(i + 1, i + 4)].join("\n");
        // stop the window at the end of the enclosing block if the call is a .then chain
        if (/^\s*\w+\s*\([^)]*\)\s*\.then\(/.test(rest.slice(m[1].length))) continue;
        const tm = TOAST_CALL.exec(windowTxt);
        if (!tm) continue;
        const after = windowTxt.slice(tm.index, tm.index + 160);
        if (!TOAST_WORDS.test(after)) continue;
        hits.push({ file: f, line: i + 1, key: fn, text: line.trim().slice(0, 120) });
        break;
      }
    });
  }
  return hits;
}
test("chaukidar 1: no success toast right after an un-awaited save/handler call", (t) => {
  judge(t, "check1", check1Hits(), CHECK1_ALLOW);
});

// ═══ 2. Enter key bypasses a canDo-gated button ═══════════════════════════
// The button is hidden/disabled by canDo(...), but the input's onKeyDown Enter
// calls the same function, so a role without the right can still submit by
// pressing Enter. Gate the key handler the same way (or check canDo inside the
// function itself).
const CHECK2_ALLOW = {
  "src/modules/outward/OutwardPage.jsx::handleManualSubmit": "Enter submits manual outward while the button is canDo-gated; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
};
function check2Hits() {
  const hits = [];
  for (const f of scanFiles(["src/app", "src/modules", "src/shared"])) {
    const src = code(f);
    if (!/\bcanDo\s*\(/.test(src)) continue;
    const lines = src.split("\n");
    lines.forEach((line, i) => {
      if (!/onKey(Down|Press)\s*=/.test(line)) return;
      const handler = [line, lines[i + 1] || ""].join(" ");
      if (!/["']Enter["']/.test(handler)) return;
      const calls = [...handler.matchAll(/\b([A-Za-z_]\w*)\s*\(/g)].map((x) => x[1])
        .filter((n) => !/^(if|e|preventDefault|stopPropagation|trim|set[A-Z]\w*|onKeyDown|onKeyPress|onEnter|Number|String)$/.test(n));
      const fn = calls[calls.length - 1];
      if (!fn) return;
      if (/\bcanDo\s*\(|\bcan[A-Z]\w*|\ballowed\b|\bdisabled\b|\breadOnly\b/.test(handler)) return;
      // Is a button that runs fn gated by canDo / a can* flag?
      const btnRe = new RegExp(`onClick=\\{[^}]*\\b${fn}\\b`, "g");
      let bm, gated = false;
      while ((bm = btnRe.exec(src))) {
        const ctx = src.slice(Math.max(0, bm.index - 400), bm.index + 200);
        if (/\bcanDo\s*\(|\{\s*!?can[A-Z]\w*\s*&&|disabled=\{[^}]*\bcan[A-Z]\w*/.test(ctx)) gated = true;
      }
      if (!gated) return;
      // Does fn check the permission itself?
      const def = src.search(new RegExp(`(const|function)\\s+${fn}\\b`));
      if (def >= 0 && /\bcanDo\s*\(|\bcan[A-Z]\w*/.test(src.slice(def, def + 500))) return;
      hits.push({ file: f, line: i + 1, key: fn, text: line.trim().slice(0, 120) });
    });
  }
  return hits;
}
test("chaukidar 2: Enter-key submit is gated like its canDo-gated button", (t) => {
  judge(t, "check2", check2Hits(), CHECK2_ALLOW);
});

// ═══ 4. Supabase query names a column the table does not have ═════════════
// audit_log has `ts`, not `created_at` — the undo-marker reload asked for
// created_at and failed on Trial and Live (PR #399). Columns come from
// supabase/migrations (CREATE TABLE + ALTER TABLE ADD/RENAME/DROP COLUMN).
// Best effort: only literal .from("table") chains and literal column names.
export function migrationColumns() {
  const dir = path.join(ROOT, "supabase/migrations");
  const cols = new Map();
  const add = (t, c) => { if (!cols.has(t)) cols.set(t, new Set()); cols.get(t).add(c); };
  const files = fs.readdirSync(dir).filter((n) => n.endsWith(".sql") && !/rollback/i.test(n)).sort();
  for (const n of files) {
    const sql = fs.readFileSync(path.join(dir, n), "utf8").replace(/--.*$/gm, "");
    for (const ct of sql.matchAll(/create\s+table\s+(?:if\s+not\s+exists\s+)?(?:public\.)?"?(\w+)"?\s*\(/gi)) {
      const t = ct[1].toLowerCase();
      let depth = 1, j = ct.index + ct[0].length, start = j;
      const parts = [];
      for (; j < sql.length && depth > 0; j++) {
        const ch = sql[j];
        if (ch === "(") depth++;
        else if (ch === ")") { depth--; if (depth === 0) parts.push(sql.slice(start, j)); }
        else if (ch === "," && depth === 1) { parts.push(sql.slice(start, j)); start = j + 1; }
      }
      for (const p of parts) {
        const w = p.trim().match(/^"?(\w+)"?/);
        if (w && !/^(constraint|primary|unique|foreign|check|exclude|like)$/i.test(w[1])) add(t, w[1].toLowerCase());
      }
      if (!cols.has(t)) cols.set(t, new Set());
    }
    for (const st of sql.split(";")) {
      const at = st.match(/alter\s+table\s+(?:if\s+exists\s+)?(?:only\s+)?(?:public\.)?"?(\w+)"?/i);
      if (!at) continue;
      const t = at[1].toLowerCase();
      for (const a of st.matchAll(/add\s+column\s+(?:if\s+not\s+exists\s+)?"?(\w+)"?/gi)) add(t, a[1].toLowerCase());
      for (const r of st.matchAll(/rename\s+column\s+"?(\w+)"?\s+to\s+"?(\w+)"?/gi)) add(t, r[2].toLowerCase());
    }
  }
  return cols;
}
// Column names a query chain (the text after .from("t")) mentions.
export function chainColumns(chain) {
  const used = [];
  const sel = chain.match(/\.select\(\s*["'`]([^"'`]*)["'`]/);
  if (sel) {
    const flat = sel[1].replace(/\w+(:\w+)?(!\w+)?\s*\([^)]*\)/g, ""); // drop embedded relations
    for (let c of flat.split(",")) {
      c = c.trim().replace(/::\w+$/, "");
      if (!c || c === "*" || c.includes("(")) continue;
      if (c.includes(":")) c = c.split(":").pop().trim();
      if (/^\w+$/.test(c)) used.push(c);
    }
  }
  for (const m of chain.matchAll(/\.(eq|neq|gt|gte|lt|lte|like|ilike|is|in|order|contains|not|filter)\(\s*["'](\w+)["']/g)) used.push(m[2]);
  return used;
}
const CHECK4_ALLOW = {
};
function check4Hits() {
  const cols = migrationColumns();
  const hits = [];
  const allSrc = srcFiles("src");
  for (const f of allSrc) {
    const src = code(f);
    for (const fm of src.matchAll(/\.from\(\s*["'](\w+)["']\s*\)/g)) {
      const table = fm[1];
      if (!cols.has(table)) continue; // view or table not created by a migration: skip
      const known = cols.get(table);
      let chain = src.slice(fm.index + fm[0].length, fm.index + fm[0].length + 700);
      const cut = chain.search(/\.from\(|\n\s*\n|\bfunction\b|=>\s*\{\s*\n\s*(const|let)\b.*\.from/);
      if (cut > 0) chain = chain.slice(0, cut);
      const used = chainColumns(chain);
      if (process.env.CHAUKIDAR_PRINT) console.log(`[check4-scan] ${f} ${table}: ${used.join(",")}`);
      for (const c of used) {
        if (known.has(c.toLowerCase())) continue;
        hits.push({ file: f, line: lineOf(src, fm.index), key: `${table}.${c}`, text: `.from("${table}") uses column "${c}" (not in supabase/migrations)` });
      }
    }
  }
  return hits;
}
test("chaukidar 4: migration column parser sees audit_log.ts and not created_at", () => {
  const cols = migrationColumns();
  assert.ok(cols.get("audit_log")?.has("ts"), "audit_log.ts");
  assert.ok(!cols.get("audit_log")?.has("created_at"), "audit_log has no created_at");
  assert.ok(cols.get("items")?.has("is_active"), "ALTER TABLE ADD COLUMN parsed");
  assert.deepEqual(chainColumns(`.select("type, ref, created_at").eq("type", t).order("created_at", { ascending: false })`), ["type", "ref", "created_at", "type", "created_at"]);
});
test("chaukidar 4: Supabase queries only name columns the table has", (t) => {
  judge(t, "check4", check4Hits(), CHECK4_ALLOW);
});

// ═══ 5. Chronological order by string-comparing display dates ═════════════
// createdDate / date / completedDate are often display strings ("06-Dec-2026",
// "6/12/2026"). localeCompare or < on them sorts alphabetically: 10-Jan comes
// before 9-Jan and every December lands before February. Sort on a timestamp
// (ts / createdAt) or parse with parseDate() first.
const DATE_FIELDS = "(createdDate|date|completedDate|receivedDate|dueDate|issuedDate|inwardDate|updatedDate)";
const CHECK5_ALLOW = {
  "src/modules/item-master/ItemDetailModal.jsx::date": "item history sorted by display date string; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/machine-tracker/MachinePage.jsx::createdDate": "machine queue sorted by createdDate string (Machine Tracker is frozen; fix only with owner OK); known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/machine-tracker/StartProductionModals.jsx::createdDate": "the same known offender as MachinePage.jsx::createdDate (Fill rack candidates sorted by createdDate string), moved there verbatim on 2026-12-17 (pure move, size cap) — delete this line when fixed",
  "src/modules/order-pipeline/POModal.jsx::date": "last PO rate picked by string-sorted po.date; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/reports/ReportCenterPage.jsx::createdDate": "report rows sorted by createdDate string; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/vendors/VendorsPage.jsx::date": "vendor last-PO date picked by string-sorted po.date; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
};
function check5Hits() {
  const hits = [];
  const lc = new RegExp(`\\.${DATE_FIELDS}\\b[^;\\n]{0,60}localeCompare|localeCompare\\(\\s*(?:String\\()?\\s*\\w+\\??\\.${DATE_FIELDS}\\b`);
  const cmp = new RegExp(`\\b\\w+\\??\\.${DATE_FIELDS}\\s*[<>]=?\\s*\\w+\\??\\.\\1\\b`);
  for (const f of scanFiles()) {
    const lines = code(f).split("\n");
    lines.forEach((line, i) => {
      const m = line.match(lc) || line.match(cmp);
      if (!m) return;
      const field = m[1] || m[2];
      hits.push({ file: f, line: i + 1, key: field, text: line.trim().slice(0, 120) });
    });
  }
  return hits;
}
test("chaukidar 5: no chronological sort by string-comparing display date fields", (t) => {
  judge(t, "check5", check5Hits(), CHECK5_ALLOW);
});

// ═══ 7. Export / backup reads localStorage directly in Supabase mode ═══════
// In Supabase mode localStorage is a stale cache (or empty on a new device). An
// Excel export or backup built from it silently ships old/missing data. Read the
// in-memory state / store (which is Supabase-backed), or gate the localStorage
// read behind !isSupabaseEnabled().
const CHECK7_ALLOW = {
  "src/modules/item-master/InventoryPage.jsx::ATTENTION_KEY": "per-device UI preference (attention filter), not business data — safe",
  "src/modules/settings/SettingsPage.jsx::k": "full backup dumps localStorage keys even in Supabase mode (stale cache); known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/settings/SettingsPage.jsx::\"erp_items\"": "backup/export reads erp_items from localStorage in Supabase mode; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
};
function check7Hits() {
  const hits = [];
  for (const f of scanFiles()) {
    const src = code(f);
    if (!/\bXLSX\b|\bwriteFile\w*\s*\(|\bdownload\w*\s*\(|\.download\s*=/.test(src)) continue;
    const lines = src.split("\n");
    lines.forEach((line, i) => {
      const m = line.match(/localStorage\.getItem\(\s*([^)]*)\)/);
      if (!m) return;
      const ctx = lines.slice(Math.max(0, i - 6), i + 1).join("\n");
      if (/!\s*isSupabaseEnabled\(\)|isSupabaseEnabled\(\)\s*\)?\s*return|isSupabaseEnabled\(\)\s*\?/.test(ctx)) return;
      hits.push({ file: f, line: i + 1, key: m[1].trim().replace(/\s+/g, " ").slice(0, 40), text: line.trim().slice(0, 120) });
    });
  }
  return hits;
}
test("chaukidar 7: exports/backups do not read localStorage directly in Supabase mode", (t) => {
  judge(t, "check7", check7Hits(), CHECK7_ALLOW);
});

// ═══ 8. Navigation to a page the user cannot open ═════════════════════════
// A notification, search result or dashboard tile that calls goToPage /
// onNavigate without canOpenPage (module ON and role may view) sends the user to
// a blank or "no access" page, or reveals a module that is switched off. Filter
// the targets with canOpenPage / canView before rendering the link.
const CHECK8_ALLOW = {
  "src/app/layout/GlobalSearch.jsx::onNavigate(flatRows[activeIdx].nav)": "search rows built in App.jsx; verify targets are filtered by canOpenPage; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/app/layout/GlobalSearch.jsx::onNavigate(r.nav)": "search rows built in App.jsx; verify targets are filtered by canOpenPage; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/app/layout/GlobalSearch.jsx::onNavigate(cat.rows[0]?.nav)": "search category jump; verify target is filtered by canOpenPage; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/app/layout/NotificationPanel.jsx::onNavigate(cfg.nav)": "notification nav targets built in App.jsx without canOpenPage check; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/bom/BOMDrawer.jsx::onNavigate(\"inventory\")": "BOM drawer link to Item Master shown without canOpenPage; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
  "src/modules/pending-stock/PendingPage.jsx::onNavigate(\"pipeline\")": "Pending Stock link to Order Pipeline shown without canOpenPage; known offender at guard creation (audit 2026-12-06) — delete this line when fixed",
};
function check8Hits() {
  const hits = [];
  for (const f of scanFiles(["src/app", "src/modules", "src/shared"])) {
    const src = code(f);
    if (/\bcanOpenPage\b|\bcanView\b/.test(src)) continue;
    const lines = src.split("\n");
    lines.forEach((line, i) => {
      const m = line.match(/\b(goToPage|onNavigate)\s*\(\s*([^)]{0,40})\)/);
      if (!m) return;
      hits.push({ file: f, line: i + 1, key: `${m[1]}(${m[2].trim()})`, text: line.trim().slice(0, 120) });
    });
  }
  return hits;
}
test("chaukidar 8: page navigation lives in files that check canOpenPage/canView", (t) => {
  judge(t, "check8", check8Hits(), CHECK8_ALLOW);
});

// ═══ 9. App crash at login: a const read before its declaration (TDZ) ══════
// 2026-12-06: App.jsx read canDo in render-time code above `const canDo = ...`.
// That is a ReferenceError ("Cannot access 'canDo' before initialization") on
// the very first render, so every user saw a white screen at login, and no
// unit test noticed because none of them renders App. tests/helpers/tdz.mjs
// walks every straight-line body (module top level + every top-level function
// / component / hook body) and reports a read of a same-body const/let/class
// that RUNS before its declaration: plain expressions, hook deps arrays,
// useMemo/useState initialisers, .map/.filter callbacks, IIFEs and calls to a
// local function (followed transitively). Handlers, useCallback/useEffect
// bodies and functions that are only defined are not "run" and are skipped.
// Fix a hit by moving the declaration up above its first render-time read.
const CHECK9_ALLOW = {
};
function check9Hits() {
  return srcFiles("src").filter((f) => /\.(js|jsx|mjs)$/.test(f)).flatMap((f) => tdzHits(readSrc(f), f));
}
test("chaukidar 9: TDZ finder catches the canDo-before-declaration crash (self-test)", () => {
  // the exact class: a render-time read of canDo above `const canDo = ...`
  const bad = [
    `export default function App() { const nav = useMemo(() => items.filter((n) => canDo(n.id, "view")), [items]); const canDo = authCanDo; return <div />; }`,
    `function App() { const save = useCallback(() => canDo("a", "b"), [canDo]); const canDo = authCanDo; }`,   // deps array runs now
    `function App() { const allowed = () => canDo("a", "b"); const ok = allowed(); const canDo = authCanDo; }`, // via a local function
    `function App() { const tile = <Card on={canDo("a", "b")} />; const canDo = authCanDo; }`,
    `const A = B + 1; const B = 2;`,                                                                           // module top level
  ];
  for (const s of bad) assert.equal(tdzHits(s).length, 1, `missed: ${s}`);
  // runs later (handlers, effects, callbacks) or is shadowed: not a TDZ
  const ok = [
    `function App() { const h = () => canDo(); const e = useCallback(() => canDo(), []); useEffect(() => { canDo(); }, []); const canDo = a; return <B onClick={() => canDo()} />; }`,
    `function App() { const loop = () => requestAnimationFrame(tick); const tick = () => loop(); loop; }`,
    `function f(m) { if (m) { const h = 1; return h; } const h = 2; return h; }`,
    `function App() { const canDo = authCanDo; const nav = useMemo(() => items.filter((n) => canDo(n.id)), [canDo]); }`,
  ];
  for (const s of ok) assert.deepEqual(tdzHits(s).map((h) => h.text), [], `false alarm: ${s}`);
  // and on the real App.jsx: a render-time read of canDo right after useAuth() must be caught
  const app = readSrc("src/app/App.jsx");
  const anchor = app.indexOf("= useAuth();");
  assert.ok(anchor > 0 && /\n  const canDo = authCanDo;/.test(app), "App.jsx still declares canDo from useAuth()");
  const nl = app.indexOf("\n", anchor);
  const mutated = app.slice(0, nl + 1) + `  const __probe = useMemo(() => canDo("inventory", "view"), [currentUser]);\n` + app.slice(nl + 1);
  assert.ok(tdzHits(mutated, "src/app/App.jsx").some((h) => h.key === "App:canDo"), "a canDo read above its declaration in App.jsx is caught");
});
test("chaukidar 9: no const/let is read before its declaration at render/module-load time", (t) => {
  judge(t, "check9", check9Hits(), CHECK9_ALLOW);
});

// ═══ 10. Backup table list vs supabase/migrations ═════════════════════════
// PR #406 found the backup read 10 of 25 tables; migration 078 then added
// pending_item_fits and the backup had to be patched (a0698f3). The #406 test in
// settingsAuditAnalyticsAi.test.mjs covers unquoted CREATE TABLE names; this one
// uses the same comment-aware, quote-aware parser as check 4, and also checks the
// other direction: a backup table that no migration creates makes EVERY backup
// fail (a file is built only when every table read succeeds).
test("chaukidar 10: every migration table is in the backup or the explicit excluded list", () => {
  const tables = [...migrationColumns().keys()].sort();
  assert.ok(tables.length >= 25, `parser found ${tables.length} tables`);
  const inBackup = new Set(BACKUP_TABLES.map((b) => b.table));
  const excluded = new Set(BACKUP_EXCLUDED_TABLES);
  assert.deepEqual(tables.filter((t) => !inBackup.has(t) && !excluded.has(t)), [],
    "new table(s) in supabase/migrations: add each to BACKUP_TABLES (src/modules/settings/backupData.js) or, if it holds secrets, to BACKUP_EXCLUDED_TABLES");
  assert.deepEqual([...inBackup].filter((t) => !tables.includes(t)), [], "backup lists a table no migration creates — the whole backup would fail on it");
  assert.deepEqual([...inBackup].filter((t) => excluded.has(t)), [], "a table is both backed up and excluded");
  assert.equal(new Set(BACKUP_TABLES.map((b) => b.key)).size, BACKUP_TABLES.length, "backup keys are unique");
  assert.equal(inBackup.size, BACKUP_TABLES.length, "backup tables are unique");
});

// ═══ 11. Every tests/*.test.mjs runs in `npm test` ════════════════════════
// 2026-12-06: several new test files (pendingFitRpc, mtHoldStageGuards, ...) were
// committed but not added to the package.json "test" script, so they never ran
// in CI. Since PR #465 `npm test` is scripts/run-tests.mjs, which finds the files
// by glob; this check runs its `--list` and proves every tests/*.test.mjs is in
// exactly one group, nothing else is listed, and every file that uses mock.module
// is in the mocks (--experimental-test-module-mocks) group or it fails / is skipped.
test("chaukidar 11: every tests/*.test.mjs is listed once by the npm test runner", () => {
  assert.equal(JSON.parse(readSrc("package.json")).scripts.test, "node scripts/run-tests.mjs",
    "package.json scripts.test must be `node scripts/run-tests.mjs` (the runner that finds tests/*.test.mjs by glob)");
  const runner = readSrc("scripts/run-tests.mjs");
  assert.match(runner, /"--experimental-test-module-mocks"/, "runner must pass --experimental-test-module-mocks to the mocks group");
  const out = execFileSync(process.execPath, [path.join(ROOT, "scripts/run-tests.mjs"), "--list"], { cwd: ROOT, encoding: "utf8" });
  const groups = {};
  let cur = null;
  for (const line of out.split("\n").map((l) => l.trim()).filter(Boolean)) {
    const h = line.match(/^# (\w+) \((\d+)\)$/);
    if (h) { cur = h[1]; groups[cur] = []; continue; }
    assert.ok(cur, `--list printed a file before any group header: ${line}`);
    groups[cur].push(line);
  }
  assert.deepEqual(Object.keys(groups).sort(), ["mocks", "plain"], "runner --list must print a plain group and a mocks group");
  const listed = [...groups.plain, ...groups.mocks];
  const onDisk = fs.readdirSync(path.join(ROOT, "tests")).filter((n) => n.endsWith(".test.mjs")).map((n) => `tests/${n}`).sort();
  assert.deepEqual(onDisk.filter((f) => !listed.includes(f)), [], "test file(s) the npm test runner does not run — they never run in CI");
  assert.deepEqual(listed.filter((f) => !onDisk.includes(f)), [], "runner lists a test file that does not exist");
  assert.deepEqual(listed.filter((f, i) => listed.indexOf(f) !== i), [], "test file listed twice (in both groups or twice in one)");
  for (const f of onDisk) {
    if (/\bmock\.module\s*\(/.test(readSrc(f))) assert.ok(groups.mocks.includes(f), `${f} uses mock.module: it must run in the mocks (--experimental-test-module-mocks) group`);
  }
});

// ═══ 12. Every browser suite is reachable from the CI suite picker ═════════
// scripts/e2e-pick.py runs ALL tests/e2e/*.mjs on full runs (main, batch/**) but
// only the MAPPED suites on a feature-branch push. A suite in no map only runs
// once the change is already in a batch PR. New suites go into a map in
// e2e-pick.py, or into FULL_ONLY below with the reason a feature push may skip it.
const E2E_FULL_ONLY = {
  "arrival-alert": "machine arrival alert; MT is frozen and covered by the MT list on full runs (written before this guard)",
  "assembly-head-assemble": "assembly head flow; full runs only (written before this guard)",
  "bell-machine-waiting": "bell count for a waiting machine; full runs only (written before this guard)",
  "bom-checklists": "BOM checklist editor; full runs only (written before this guard)",
  "dashboard-3d-phone-dark": "3D dashboard on a phone, dark theme; full runs only (written before this guard)",
  "dashboard-3d-phone": "3D dashboard on a phone; full runs only (written before this guard)",
  "delete-machine": "admin delete-machine flow; full runs only (written before this guard)",
  "dept-heads": "Settings department heads; full runs only (written before this guard)",
  "harden-stress": "long stress walk; full runs only by design (too slow for every push)",
  "motion3-moments": "motion moments; full runs only (written before this guard)",
  "mt-search": "Machine Tracker search; full runs only (written before this guard)",
  "offline-draft": "offline draft kept in popups; full runs only (written before this guard)",
  "po-receive-local": "PO receive in local mode; full runs only (written before this guard)",
  "report-master": "Report Master settings; full runs only (written before this guard)",
  "reset-roles-confirm": "reset roles confirm dialog; full runs only (written before this guard)",
  "signature-touch": "finger signature on touch; full runs only (written before this guard)",
  "take-from-rack": "take from rack flow; full runs only (written before this guard)",
  "transfer-pending-item": "transfer with a pending item; full runs only (written before this guard)",
  "ui-p0": "P0 UI checks; full runs only (written before this guard)",
};
function e2ePickNames() {
  const py = readSrc("scripts/e2e-pick.py");
  const names = new Set();
  // every "suite-name" string inside a [...] list (SMOKE, PERF, MT, COMPONENT_MAP, PATH_MAP)
  for (const m of py.matchAll(/\[([^[\]]*)\]/g)) for (const s of m[1].matchAll(/"([a-z0-9]+(?:-[a-z0-9]+)*)"/g)) names.add(s[1]);
  names.delete("git");
  return names;
}
test("chaukidar 12: every tests/e2e/*.mjs suite is in the CI affected-suite map or FULL_ONLY", (t) => {
  const suites = fs.readdirSync(path.join(ROOT, "tests/e2e")).filter((n) => n.endsWith(".mjs")).map((n) => n.slice(0, -4)).sort();
  const mapped = e2ePickNames();
  for (const [k, why] of Object.entries(E2E_FULL_ONLY)) assert.ok(why.trim().length > 5, `FULL_ONLY ${k} needs a reason`);
  assert.deepEqual(suites.filter((s) => !mapped.has(s) && !(s in E2E_FULL_ONLY)), [],
    "browser suite(s) in no scripts/e2e-pick.py map: add each to a COMPONENT_MAP / PATH_MAP entry, or to E2E_FULL_ONLY with a reason");
  // a map entry naming a missing suite is silently dropped by e2e-pick.py (os.path.exists filter)
  assert.deepEqual([...mapped].filter((s) => !suites.includes(s)), [], "scripts/e2e-pick.py names a suite that has no tests/e2e/<name>.mjs (renamed? deleted?)");
  const both = Object.keys(E2E_FULL_ONLY).filter((s) => mapped.has(s));
  if (both.length) t.diagnostic(`now mapped in e2e-pick.py — delete from E2E_FULL_ONLY: ${both.join(", ")}`);
  const gone = Object.keys(E2E_FULL_ONLY).filter((s) => !suites.includes(s));
  assert.deepEqual(gone, [], "E2E_FULL_ONLY names a suite that no longer exists");
});
test("chaukidar 12: the full run (FULL_SHARDS shards + perf job) covers every browser suite exactly once", (t) => {
  const run = (...a) => spawnSync("python3", ["scripts/e2e-pick.py", ...a], { cwd: ROOT, encoding: "utf8" });
  if (run("--perf").error) { t.skip("python3 not available"); return; }
  const suites = fs.readdirSync(path.join(ROOT, "tests/e2e")).filter((n) => n.endsWith(".mjs")).map((n) => n.slice(0, -4)).sort();
  const N = Number(readSrc("scripts/e2e-pick.py").match(/^FULL_SHARDS = (\d+)/m)[1]);
  const got = [];
  for (let k = 1; k <= N; k++) {
    const r = run("--shard", String(k), String(N));
    assert.equal(r.status, 0, r.stderr);
    const part = r.stdout.split("\n").filter(Boolean);
    assert.ok(part.length > 0, `shard ${k}/${N} is empty`);
    got.push(...part);
  }
  got.push(...run("--perf").stdout.split("\n").filter(Boolean));
  assert.deepEqual([...got].sort(), suites, "full run = every tests/e2e/*.mjs suite, once");
});

// ═══ 13. Visible timer text does not drift ════════════════════════════════
// Workers read these words on the Machine Tracker strip, the dashboard line, the
// time ring and printed reports. 2026-12-06 the owner set them: under a day
// "1h 40m", a day or more "2 days 5 h"; "Late by 20m". 2026-12-07 (owner, Rule 1):
// ONE format everywhere — the phone strip, ring, legend and printed reports now
// read exactly like formatDuration (no "2d 5h", "8 h" or "1 h 40 min" copies).
// A refactor that changes any output here changes what the floor sees — update
// this snapshot only with the owner's OK.
test("chaukidar 13: timer formatter outputs are snapshotted", () => {
  const IN = [0, 20, 45, 59, 60, 100, 1439, 1440, 1500, 2880, 3180, 4650];
  const map = (fn) => Object.fromEntries(IN.map((m) => [m, fn(m)]));
  assert.deepEqual(map(formatDuration), {
    0: "0m", 20: "20m", 45: "45m", 59: "59m", 60: "1h", 100: "1h 40m", 1439: "23h 59m",
    1440: "1 day", 1500: "1 day 1 h", 2880: "2 days", 3180: "2 days 5 h", 4650: "3 days 5 h",
  });
  assert.deepEqual(map((m) => shortLeft(m)), {
    0: "0m left", 20: "20m left", 45: "45m left", 59: "59m left", 60: "1h left", 100: "1h 40m left", 1439: "23h 59m left",
    1440: "1 day left", 1500: "1 day 1 h left", 2880: "2 days left", 3180: "2 days 5 h left", 4650: "3 days 5 h left",
  });
  assert.equal(shortLeft(20, true), "late by 20m");
  assert.equal(shortLeft(70, true), "late by 1h 10m");
  assert.deepEqual([60, 90, 480, 1440, 2880].map(humanTarget), ["1h", "1h 30m", "8h", "1 day", "2 days"]);
  assert.deepEqual([
    ringState({ usedMinutes: 380, target: 480, late: false, level: 80, held: false }).label,
    ringState({ usedMinutes: 500, target: 480, late: true, level: 100, held: false }).label,
    ringState({ usedMinutes: 100, target: 480, late: false, level: 0, held: true }).label,
  ], [
    "Time ring: 79% of the department target time used, 1h 40m left",
    "Time ring: late by 20m, target 8h",
    "Time ring: on hold, 21% of the department target time used",
  ]);
  // printed reports: the report-only rptDur ("1 h 40 min") is gone; they call formatDuration.
  const rf = readSrc("src/modules/reports/reportFormat.js");
  assert.doesNotMatch(rf, /export const rptDur\b/, "printed reports use the one formatDuration");
});
test("chaukidar 13: Machine Tracker strip words stay 'Late by <dur>' / '<dur> left'", () => {
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /`⏰ Late by \$\{formatDuration\(t\.overrunMinutes\)\}`/);
  assert.match(mp, /`⏳ \$\{formatDuration\(leftMinutes\)\} left`/);
  assert.match(mp, /\$\{formatDuration\(x\.leftMinutes\)\} left in \$\{x\.dept\}/);
  // so the card reads exactly as the owner approved:
  assert.equal(`⏳ ${formatDuration(100)} left`, "⏳ 1h 40m left");
  assert.equal(`⏰ Late by ${formatDuration(20)}`, "⏰ Late by 20m");
  assert.equal(`⏰ Late by ${formatDuration(3180)}`, "⏰ Late by 2 days 5 h");
});
// 2026-12-06 — the admin card timer uses the same formatter (was "· DELAYED 3h"): under a day "1h 40m",
// a day or more "2 days 5 h". 2026-12-17 11:15 (owner: "TO JITNI GALTI DIKH RAHI HE VO SAB THIK KAR DO ..."):
// the late chip says it in plain words — "Took <actual> · Target <target> · <over> late" (cardTimerText.js),
// the same formatDuration numbers; the staff strip above keeps "⏰ Late by <dur>".
test("chaukidar 13: admin card timer says 'Took · Target · <dur> late', never 'DELAYED'", async () => {
  const mp = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /cardTimerText\(\{ actual: formatDuration\(t\.actualMinutes\), target: formatDuration\(target\), over: formatDuration\(t\.overrunMinutes\), late: !!t\.isOverrun, paused: !!closedToday \}\)/);
  assert.doesNotMatch(mp, /DELAYED \$\{formatDuration/);
  const { cardTimerText } = await import("../src/modules/machine-tracker/cardTimerText.js");
  const card = (actual, target, over) => cardTimerText({ actual: formatDuration(actual), target: formatDuration(target), over: formatDuration(over), late: over > 0 });
  assert.equal(card(100, 480, 0), "1h 40m / 8h");
  assert.equal(card(3180, 3000, 180), "Took 2 days 5 h · Target 2 days 2 h · 3h late");
  assert.equal(card(4500, 2880, 1500), "Took 3 days 3 h · Target 2 days · 1 day 1 h late");
  assert.equal(`Late by ${formatDuration(2940)}`, "Late by 2 days 1 h");
});

// Chaukidar 14 (2026-12-07, owner): Fill Rack is never hidden because of stock.
test("chaukidar 14: Fill Rack is never hidden because of stock", async () => {
  const { bomFillCheck } = await import("../src/utils/rackSlots.js");
  const defs = { "M-10": { items: [{ code: "A", qty: 5 }, { code: "B", qty: 1 }] } };
  for (const stock of [{}, { A: { code: "A", stock: 0 } }, { A: { code: "A", stock: 2 }, B: { code: "B", stock: 1 } }])
    assert.equal(bomFillCheck("M-10", defs, (c) => stock[c]).fillable, true, `short stock ${JSON.stringify(stock)} must not hide Fill Rack`);
  const face = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  const handlers = readSrc("src/modules/machine-tracker/handlers.js");
  const drawer = readSrc("src/modules/bom/BOMDrawer.jsx");
  assert.doesNotMatch(face, /faceFillChk\.ok && canDo/, "the rack face gates Fill Rack on fillable, never on full stock");
  assert.doesNotMatch(face, /ownChk\.ok && perm/, "the rack panel gates Fill Rack on fillable, never on full stock");
  assert.doesNotMatch(handlers, /if \(!chk\.ok\) return \{ success: false, error: chk\.why \}/, "handleFillRack never refuses for short stock");
  assert.doesNotMatch(drawer, /i\.pendingQty > 0 \|\| i\.issueQty < i\.required\)\);/, "a short line never blocks a rack issue");
});

// ═══ 14 (second half). Fill Rack gates carry no stock condition ═══════════
// 2026-12-07 (owner) — Fill Rack vanished (disabled) when ONE BOM part was short,
// so the machine could not go on the rack. Rule: Fill Rack is ALWAYS offered on an
// empty rack whose BOM exists; what is in stock is issued and the short quantity
// becomes a "Part not issued at BOM Outward" pending job (Stores, owed). Only "no
// BOM / no components / no permission / slot taken" may turn it off — never stock.
// Browser proof: tests/e2e/fill-rack-shortage.mjs.
test("chaukidar 14: the Fill Rack gate expressions (rack face, rack panel, handler, BOM screen) name no stock check", () => {
  const mp = code("src/modules/machine-tracker/MachinePage.jsx");
  const STOCK = /\b(faceFillChk|ownChk|chk)\.ok\b|\.short\b|pendingQty|\.have\b|\.stock\b|available/;
  const face = mp.match(/const faceCanFill\s*=\s*([^;]+);/);
  assert.ok(face, "MachinePage.jsx: `const faceCanFill = …` (rack-face Fill Rack gate) not found — update chaukidar 14 if it was renamed");
  assert.doesNotMatch(face[1], STOCK, `rack-face Fill Rack is gated on stock: faceCanFill = ${face[1].trim()}`);
  assert.match(mp, /data-rack-fill=\{sl\.id\}[^>]*disabled=\{!faceCanFill\}/, "rack-face ＋ Fill Rack button must stay rendered for an empty slot, disabled only by faceCanFill");
  const panel = mp.match(/const canFill\s*=\s*([^;]+);/);
  assert.ok(panel, "MachinePage.jsx: `const canFill = …` (rack-panel Fill Rack gate) not found — update chaukidar 14 if it was renamed");
  assert.doesNotMatch(panel[1], STOCK, `rack-panel Fill Rack is gated on stock: canFill = ${panel[1].trim()}`);
  assert.match(mp, /\{\s*key:\s*"fill",[^\n]*?\bok:\s*canFill\b/, "rack-panel ＋ Fill Rack entry must use ok: canFill");
  // the handler both buttons call must not refuse a short BOM either
  const h = code("src/modules/machine-tracker/handlers.js");
  const fill = h.match(/const handleFillRack\s*=[\s\S]*?\n {2}\};/);
  assert.ok(fill, "handlers.js: handleFillRack not found");
  assert.doesNotMatch(fill[0], /!\s*chk\.ok\b/, "handleFillRack refuses a fill because stock is short (`!chk.ok`) — short parts go to pending, not a refusal");
  // and the BOM screen it opens must not block a rack set on a short line
  const drawer = code("src/modules/bom/BOMDrawer.jsx");
  const inc = drawer.match(/const rackIncomplete\s*=\s*([^;]+);/);
  assert.ok(inc, "BOMDrawer.jsx: rackIncomplete not found");
  assert.doesNotMatch(inc[1], /pendingQty|issueQty\s*<\s*i\.required/, `BOMDrawer rackIncomplete blocks a rack fill on a short line: ${inc[1].trim()}`);
});

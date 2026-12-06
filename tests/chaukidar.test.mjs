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
//
// Allowlist keys are "file::key" (the key is stable across line moves: a
// function name, a field, a storage key ...). Set CHAUKIDAR_PRINT=1 to print
// every hit with its key.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, readSrc, srcFiles } from "./helpers/source.mjs";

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

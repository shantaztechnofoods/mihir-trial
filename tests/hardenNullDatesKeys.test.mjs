// 2026-12-09 — hardening H2 (owner, 09:48 IST: make every weak spot strong,
// structured, no logic change). Findings 2, 3, 10 and 11 of the hardening audit:
//   2. null rows        — one bad row white-screened the app (App.jsx sidebar badge)
//   3. dates            — <input type="date"> "From" read as UTC midnight (05:30 IST)
//  10. list keys        — key={i} on lists whose rows can be removed
//  11. effects          — async effects that set state after unmount / a newer request
// The store side of #2 (every loader drops null rows) is tests/storeNullRows.test.mjs.
//
// This file runs in India time on purpose: the date bug only shows between 00:00 and 05:30 IST.
process.env.TZ = "Asia/Kolkata";
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

import { safeList, cleanRows, cleanGroupedRows, cleanRowMap, isRow } from "../src/utils/safeList.js";
import { parseLocalDay, parseLocalDayEnd } from "../src/stores/localDate.js";
import { inCustomDayRange } from "../src/modules/item-master/itemDates.js";
import { createRowKeys } from "../src/shared/rowKeys.js";

const ROOT = new URL("../", import.meta.url).pathname;
const read = (p) => readFileSync(join(ROOT, p), "utf8");
const walk = (d) => readdirSync(join(ROOT, d)).flatMap((n) => {
  const p = `${d}/${n}`;
  return statSync(join(ROOT, p)).isDirectory() ? walk(p) : /\.(jsx?|mjs)$/.test(n) ? [p] : [];
});
const SCREEN = ["src/app", "src/modules", "src/shared"].flatMap(walk);
// Comments out, string/template contents kept (they can hold JSX-like text, harmless here).
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " ")).replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");

// ── 2. null rows ─────────────────────────────────────────────────────────
test("cleanRows keeps object rows only, and hands back the SAME array when clean", () => {
  const clean = [{ id: 1 }, { id: 2 }];
  assert.equal(cleanRows(clean), clean);
  assert.deepEqual(cleanRows([null, 1, "x", [2], undefined, { id: 3 }]), [{ id: 3 }]);
  assert.deepEqual(cleanRows(null), []);
  assert.deepEqual(cleanRows({ a: 1 }), []);
  assert.equal(isRow({}), true);
  assert.equal(isRow([]), false);
});

test("safeList (moved to utils) behaves exactly as before and the Dashboard still exports it", () => {
  const clean = [{ id: 1 }];
  assert.equal(safeList(clean), clean);
  assert.deepEqual(safeList([null, { id: 1 }, undefined]), [{ id: 1 }]);
  assert.deepEqual(safeList(null), []);
  const dash = read("src/modules/dashboard/DashboardPage.jsx");
  assert.match(dash, /export \{ safeList \};/);
  assert.match(dash, /import \{ safeList \} from "\.\.\/\.\.\/utils\/safeList\.js";/);
  assert.doesNotMatch(dash, /function safeList\(/, "one copy only: utils/safeList.js");
});

test("grouped (items) and keyed (BOM) caches drop null rows; clean input is the same object", () => {
  const g = { A: [{ code: "1" }], B: [] };
  assert.equal(cleanGroupedRows(g), g);
  assert.deepEqual(cleanGroupedRows({ A: [null, { code: "1" }], B: "keep" }), { A: [{ code: "1" }], B: "keep" });
  const m = { X: { items: [] } };
  assert.equal(cleanRowMap(m), m);
  assert.deepEqual(cleanRowMap({ X: { items: [] }, N: null, S: "s" }), { X: { items: [] } });
});

test("bug: the sidebar machine badge no longer reads .status of a null row (App.jsx)", () => {
  const app = read("src/app/App.jsx");
  assert.match(app, /machines: machineLog\.filter\(\(m\) => m && m\.status !== "completed"/);
});

test("readLocalJson and fetchAllRows clean rows at the store boundary", () => {
  const src = read("src/utils/fetchAll.js");
  assert.match(src, /Array\.isArray\(v\) \? cleanRows\(v\) : fallback/);
  assert.match(src, /if \(!isRow\(r\)\) continue;/);
  assert.match(read("src/stores/outwardStore.js"), /rows\.push\(\.\.\.cleanRows\(page\)\)/);
});

test("guard: no bare bom.items.<x> in the Outward / Pending screens (null-safe lines)", () => {
  for (const f of ["src/modules/outward/OutwardPage.jsx", "src/modules/pending-stock/PendingPage.jsx"]) {
    const hits = stripComments(read(f)).split("\n").map((l, i) => [i + 1, l]).filter(([, l]) => /\bbom\.items\.(map|filter|length|slice|some|every|forEach|reduce|find)\b/.test(l));
    assert.deepEqual(hits.map(([n, l]) => `${f}:${n}: ${l.trim()}`), [], "use cleanRows(bom.items)");
  }
});

// ── 3. dates ─────────────────────────────────────────────────────────────
test("precondition: this file runs in IST (UTC+5:30)", () => {
  assert.equal(new Date(2026, 11, 9).getTimezoneOffset(), -330);
});

test("parseLocalDay reads a date-input value as LOCAL midnight; bad days → null", () => {
  const d = parseLocalDay("2026-12-09");
  assert.equal(d.getTime(), new Date(2026, 11, 9, 0, 0, 0, 0).getTime());
  assert.equal(d.toISOString(), "2026-12-08T18:30:00.000Z");
  assert.equal(parseLocalDayEnd("2026-12-09").getTime(), new Date(2026, 11, 9, 23, 59, 59, 0).getTime());
  for (const bad of ["", null, undefined, "2026-02-30", "2026-13-01", "09 Dec 2026", "2026-12-9"]) assert.equal(parseLocalDay(bad), null, String(bad));
  // The old way: UTC midnight = 05:30 IST.
  assert.equal(new Date("2026-12-09").getHours(), 5);
});

test("bug: movements between 00:00 and 05:30 IST on the From day are now inside the custom range", () => {
  const at = (h, m) => new Date(2026, 11, 9, h, m);
  for (const [h, m] of [[0, 0], [0, 1], [2, 30], [5, 29], [5, 30], [12, 0], [23, 59]]) {
    assert.equal(inCustomDayRange(at(h, m), "2026-12-09", "2026-12-09"), true, `${h}:${m} on the From day`);
    // what the old code did: new Date(from) was 05:30, so 00:00–05:29 fell out
    if (h < 5 || (h === 5 && m < 30)) assert.ok(at(h, m) < new Date("2026-12-09"), "old From bound excluded it");
  }
  assert.equal(inCustomDayRange(new Date(2026, 11, 8, 23, 59), "2026-12-09", ""), false, "the day before stays out");
  assert.equal(inCustomDayRange(new Date(2026, 11, 10, 0, 0), "", "2026-12-09"), false, "the day after To stays out");
  assert.equal(inCustomDayRange(new Date(2026, 11, 9, 23, 59, 59), "", "2026-12-09"), true, "To keeps its 23:59:59 end");
  assert.equal(inCustomDayRange(new Date(2020, 0, 1), "", ""), true, "no range = everything");
});

test("ItemDetailModal's movement filter uses the local-day range helper", () => {
  const src = read("src/modules/item-master/ItemDetailModal.jsx");
  assert.match(src, /mvFilter === "custom" && !inCustomDayRange\(d, mvDateFrom, mvDateTo\)/);
});

// A date input's value is "YYYY-MM-DD"; new Date(thatValue) / Date.parse(thatValue)
// is UTC midnight = 05:30 IST. Use parseLocalDay / parseLocalDayEnd (stores/localDate.js),
// or append "T00:00:00" / "T23:59:59". Allowlist: "file::expr": reason.
const DATE_INPUT_PARSE_ALLOW = {};
test("guard: no new Date(<date-input value>) / Date.parse(<date-input value>) in screen code", () => {
  const hits = [];
  for (const f of SCREEN) {
    const src = stripComments(read(f));
    const vals = new Set();
    for (const m of src.matchAll(/<input\b[^>]*?>/gs)) {
      if (!/type=["']date["']/.test(m[0])) continue;
      const v = /value=\{([\w.$?[\]"']+)\}/.exec(m[0]);
      if (v) vals.add(v[1]);
    }
    if (!vals.size) continue;
    const exprs = [...vals, "e.target.value", "ev.target.value"];
    src.split("\n").forEach((line, i) => {
      for (const v of exprs) {
        const esc = v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        if (new RegExp(`(new Date|Date\\.parse)\\(\\s*${esc}\\s*\\)`).test(line) && !(`${f}::${v}` in DATE_INPUT_PARSE_ALLOW)) {
          hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 120)}`);
        }
      }
    });
  }
  assert.deepEqual(hits, [], "date-input value parsed as UTC midnight — use parseLocalDay()/parseLocalDayEnd()");
});

// ── 10. list keys ────────────────────────────────────────────────────────
test("createRowKeys: keys follow the row, not the position", () => {
  const k = createRowKeys("t");
  const a = [k.keyAt(0), k.keyAt(1), k.keyAt(2)];
  assert.equal(new Set(a).size, 3);
  assert.equal(k.keyAt(1), a[1], "stable across renders");
  k.removeAt(1);
  assert.deepEqual([k.keyAt(0), k.keyAt(1)], [a[0], a[2]], "row 3 keeps its key after row 2 is removed");
  const fresh = k.keyAt(2);
  assert.ok(!a.includes(fresh), "an added row gets a new key, never a removed row's key");
  k.removeAt(99); k.removeAt(-1);   // out of range: no-op
  assert.deepEqual([k.keyAt(0), k.keyAt(1), k.keyAt(2)], [a[0], a[2], fresh]);
});

// A list whose rows can be removed by index must not use the index as key.
// Frozen modules are listed, not changed (owner freeze; fix them in their own unfrozen PR).
const INDEX_KEY_ALLOW = {
  "src/modules/bom/BomLineCheckPointsModal.jsx": "frozen (bom/): key fix waits for the owner",
  "src/modules/bom/BOMDrawer.jsx": "frozen (bom/), at its size cap",
  "src/modules/machine-tracker": "frozen (Machine Tracker lock)",
  "src/modules/pending-jobs": "frozen (Machine Tracker lock)",
  "src/modules/trial-certificate": "frozen (Machine Tracker lock)",
};
test("guard: no key={i} on a .map whose rows are removed by index", () => {
  const hits = [];
  for (const f of SCREEN) {
    if (Object.keys(INDEX_KEY_ALLOW).some((p) => f === p || f.startsWith(`${p}/`))) continue;
    const lines = stripComments(read(f)).split("\n");
    lines.forEach((line, i) => {
      const m = /\.map\(\(\s*[\w{}\s,:]+?,\s*(\w+)\s*\)\s*=>/.exec(line);
      if (!m) return;
      const idx = m[1];
      const win = lines.slice(i, i + 40).join("\n");
      const keyed = new RegExp(`key=\\{${idx}\\}`).test(win);
      const removes = new RegExp(`\\b\\w*[Rr]emove\\w*\\(\\s*${idx}\\s*\\)|filter\\(\\(_\\w*,\\s*\\w+\\)\\s*=>\\s*\\w+\\s*!==\\s*${idx}\\)`).test(win);
      if (keyed && removes) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
  assert.deepEqual(hits, [], "removable rows keyed by index — use the row id or useRowKeys() (shared/rowKeys.js)");
});

test("the fixed removable lists use stable keys", () => {
  assert.match(read("src/modules/item-master/AddItemModal.jsx"), /key=\{cpKeys\.keyAt\(i\)\}/);
  assert.match(read("src/modules/order-pipeline/POModal.jsx"), /key=\{lineKeys\.keyAt\(idx\)\}/);
  const wa = read("src/modules/whatsapp/WhatsAppPage.jsx");
  assert.match(wa, /key=\{ruleKeys\.keyAt\(i\)\}/);
  assert.match(wa, /key=\{dirKeys\.keyAt\(i\)\}/);
  assert.match(wa, /dirKeys\.removeAt\(i\); writeDirectory/);
  assert.match(wa, /ruleKeys\.removeAt\(i\); writeRules/);
  assert.match(read("src/modules/settings/ChecklistAdminPanel.jsx"), /editing\.items\.map\(\(it, i\) => \(\n\s*<div key=\{it\.id \|\| i\} className="rounded-md/);
});

// ── 11. effects ──────────────────────────────────────────────────────────
const FLAG = /\blet\s+(cancelled|canceled|alive|live|stop|stopped|active|mounted|ignore|aborted)\b|\balive\.current\b|AbortController/;
function effectBodies(src) {
  const out = [];
  for (const m of src.matchAll(/\buseEffect\(/g)) {
    let depth = 0, i = m.index + "useEffect".length, str = null;
    const start = i;
    for (; i < src.length; i++) {
      const c = src[i];
      if (str) { if (c === "\\") { i++; continue; } if (c === str) str = null; continue; }
      if (c === '"' || c === "'" || c === "`") { str = c; continue; }
      if (c === "(") depth++;
      else if (c === ")" && --depth === 0) break;
    }
    out.push({ line: src.slice(0, m.index).split("\n").length, body: src.slice(start, i + 1) });
  }
  return out;
}
test("guard: an effect that awaits / .then()s and then sets state has a cancel flag", () => {
  const hits = [];
  for (const f of SCREEN) {
    if (/src\/modules\/(machine-tracker|pending-jobs|trial-certificate|bom)\//.test(f)) continue;   // frozen
    for (const { line, body } of effectBodies(stripComments(read(f)))) {
      if (!/\bawait\b|\.then\(/.test(body) || !/\bset[A-Z]\w*\(/.test(body)) continue;
      if (!FLAG.test(body)) hits.push(`${f}:${line}`);
    }
  }
  assert.deepEqual(hits, [], "async effect without a cancelled/alive flag in its cleanup");
});

test("the four polling / loading effects fixed here carry their cancel flag", () => {
  const drive = read("src/modules/settings/DriveBackupPanel.jsx");
  assert.match(drive, /if \(!alive\.current\) return r;/, "status load drops a reply after unmount");
  assert.match(drive, /return \(\) => \{ cancelled = true; clearInterval\(t\); \};/, "backup poll stops on cleanup");
  const wa = read("src/modules/whatsapp/WhatsAppPage.jsx");
  assert.match(wa, /loadChats\(true, \(\) => live\)/);
  assert.match(wa, /openChat\(activeChat, true, \(\) => live\)/);
  assert.equal((wa.match(/return \(\) => \{ live = false; clearInterval\(t\); \};/g) || []).length, 2);
  assert.equal((wa.match(/if \(isLive && !isLive\(\)\) return;/g) || []).length, 2);
});

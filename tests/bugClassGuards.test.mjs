// Bug-class guards (2026-12-05 bug hunt).
//
// Each test scans src/ for a pattern that already caused a real bug and fails
// if it comes back. Every allowlist entry carries the reason it is safe.
// Do not grow an allowlist to make a red test green without a real reason.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT, readSrc } from "./helpers/source.mjs";

function files(dir = "src") {
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(path.join(ROOT, d), { withFileTypes: true })) {
      const rel = `${d}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (/\.(js|jsx|mjs)$/.test(e.name)) out.push(rel);
    }
  };
  walk(dir);
  return out.sort();
}

// Lines that are comments are ignored (they may quote the old pattern).
const isComment = (line) => /^\s*(\/\/|\*|\/\*)/.test(line);

function scan(re, filter = () => true) {
  const hits = [];
  for (const f of files()) {
    const lines = readSrc(f).split("\n");
    lines.forEach((line, i) => {
      if (isComment(line)) return;
      if (re.test(line) && filter(f, lines, i)) hits.push(`${f}:${i + 1}: ${line.trim().slice(0, 140)}`);
    });
  }
  return hits;
}

// ── 1. UTC calendar dates ─────────────────────────────────────────────────
// toISOString() is UTC. India is UTC+5:30, so between 00:00 and 05:30 IST the
// "today" built this way is yesterday (wrong DB dates, file names, report refs).
// Use localIsoDate() from src/stores/localDate.js.
const UTC_DATE_ALLOW = {
  // file: reason
};
test("guard: no calendar date built from toISOString() (use localIsoDate)", () => {
  const re = /toISOString\(\)\s*\.\s*(slice|substring|substr)\(\s*0\s*,\s*(7|10)\s*\)|toISOString\(\)\s*\.split\(\s*["'`]T["'`]\s*\)/;
  const hits = scan(re, (f) => !(f in UTC_DATE_ALLOW));
  assert.deepEqual(hits, [], `UTC date found — use localIsoDate() from stores/localDate.js:\n${hits.join("\n")}`);
});

// ── 2. JSON.parse of stored text outside try ──────────────────────────────
// A corrupted or hand-edited localStorage value throws in JSON.parse; outside
// try that white-screens the page on load. Every JSON.parse in src/ must sit
// inside a try (a `try` within the 8 lines above, or on the same line), or be
// allowlisted with the reason it cannot throw.
const JSON_PARSE_ALLOW = {
  "src/modules/users-roles/RoleManagementPage.jsx": "JSON.parse(JSON.stringify(role)) deep-copies an in-memory object; cannot throw",
  "src/modules/settings/ModulesPanel.jsx": "parses savedKey, which this component built itself with JSON.stringify",
};
test("guard: every JSON.parse in src/ is inside try (or allowlisted)", () => {
  const hits = scan(/JSON\.parse\(/, (f, lines, i) => {
    if (f in JSON_PARSE_ALLOW) return false;
    const window = lines.slice(Math.max(0, i - 8), i + 1).join("\n");
    return !/\btry\b/.test(window);
  });
  assert.deepEqual(hits, [], `JSON.parse outside try:\n${hits.join("\n")}`);
});

// ── 3. Fire-and-forget Supabase mirrors that drop rejections ─────────────
// `store(...).then((r) => { if (!r.success) notSaved(...) })` with no rejection
// handler: if the store call throws (network, bad payload, null client), the
// error becomes an unhandled rejection, the operator never sees "Not saved",
// and the screen silently disagrees with the DB. Pass a second handler to
// .then or chain .catch.
const MIRROR_ALLOW = {};
test("guard: every notSaved mirror .then has a rejection handler", () => {
  const re = /\.then\(\(r\) => \{ if \(!r\??\.success\) notSaved\([^;]*\); \}\)(?!\s*[,.]\s*(\(e\)|catch))/;
  const hits = scan(re, (f) => !(f in MIRROR_ALLOW));
  assert.deepEqual(hits, [], `mirror without rejection handler:\n${hits.join("\n")}`);
});

// ── 4. Stock engine coerces and validates qty ────────────────────────────
// handleUpdateStock is the single stock engine. A string delta made
// `stock + delta` a string concat ("10" + 5 → "105"); an empty input made NaN
// that reached the stock column and the RPC. It must coerce with Number() and
// refuse non-finite values before touching state.
test("guard: handleUpdateStock coerces delta and refuses non-finite qty", () => {
  const app = readSrc("src/app/App.jsx");
  const start = app.indexOf("const handleUpdateStock = async (");
  assert.ok(start > 0, "handleUpdateStock not found");
  const body = app.slice(start, start + 1500);
  const setItemsAt = body.indexOf("setItems(");
  const checkAt = body.indexOf("Number.isFinite(delta)");
  assert.match(body, /const delta = Number\(rawDelta\)/, "delta must be coerced with Number()");
  assert.ok(checkAt > 0 && (setItemsAt < 0 || checkAt < setItemsAt), "Number.isFinite(delta) check must come before any state update");
  assert.doesNotMatch(body, /before\.stock \+ delta/, "use the coerced beforeStock, not raw before.stock");
});

// ── 5. Stored audit log must be an array ─────────────────────────────────
test("guard: getAuditLog only returns an array", () => {
  const src = readSrc("src/auth/auditStore.js");
  const fn = src.slice(src.indexOf("export function getAuditLog"), src.indexOf("export function getAuditLog") + 400);
  assert.match(fn, /Array\.isArray\(/, "getAuditLog must reject non-array stored values");
});

// 2026-12-06: public.audit_log has no created_at (its timestamp is ts) — the undo-marker
// reload asked for created_at and failed on both Trial and Live.
test("audit store never queries audit_log.created_at (column is ts)", async () => {
  const { readFileSync } = await import("node:fs");
  const src = readFileSync(new URL("../src/auth/auditStore.js", import.meta.url), "utf8");
  assert.doesNotMatch(src, /from\("audit_log"\)[\s\S]{0,200}created_at/);
});

// Security hardening, afternoon wave 2026-12-11 (16-owasp #6, #7, #8, #9, #10).
// Each test fails on the code before this fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { csvCell, csvSafeText } from "../src/utils/csvSafe.js";
import { hrCsvText, CSV_BOM } from "../src/modules/reports/historyExport.js";
import { mayBeServiceKey, jwtRole, escapeHtml } from "../supabase/functions/drive-backup/serviceKey.js";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const b64url = (o) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fakeJwt = (payload) => `${b64url({ alg: "HS256", typ: "JWT" })}.${b64url(payload)}.sig`;

// ── #9 CSV formula injection ────────────────────────────────────────────────
test("#9 csvSafeText puts ' before text that would start a spreadsheet formula", () => {
  assert.equal(csvSafeText('=HYPERLINK("http://x","Click")'), `'=HYPERLINK("http://x","Click")`);
  assert.equal(csvSafeText("@SUM(A1:A9)"), "'@SUM(A1:A9)");
  assert.equal(csvSafeText("+cmd|' /C calc'!A0"), "'+cmd|' /C calc'!A0");
  assert.equal(csvSafeText("-2+3"), "'-2+3");
  assert.equal(csvSafeText("\t=1+1"), "'\t=1+1");
  assert.equal(csvSafeText("\r=1+1"), "'\r=1+1");
});

test("#9 csvSafeText leaves plain numbers and normal text exactly as before", () => {
  for (const v of ["-5", "+3", "-12.50", "1e3", "0", "Bolt M8", "A & B", "", "₹ 1,200", "PO-0012"]) {
    assert.equal(csvSafeText(v), v, v);
  }
  assert.equal(csvSafeText(-5), "-5");
  assert.equal(csvSafeText(12.5), "12.5");
  assert.equal(csvSafeText(null), "");
  assert.equal(csvSafeText(undefined), "");
});

test("#9 csvCell quotes and doubles inner quotes, like every ERP export did", () => {
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=A1&"x"'), `"'=A1&""x"""`);
  assert.equal(csvCell(-7), '"-7"');
});

test("#9 History & Reports CSV neutralises a formula cell and keeps negative numbers", () => {
  const cols = [{ key: "name", label: "Item" }, { key: "qty", label: "Qty" }];
  const csv = hrCsvText([{ name: '=HYPERLINK("http://evil","x")', qty: -4 }, { name: "Valve", qty: "-2" }], cols);
  assert.equal(csv, CSV_BOM + '"Item","Qty"\n' + `"'=HYPERLINK(""http://evil"",""x"")","-4"\n"Valve","-2"`);
});

test("#9 Audit Trail and Settings inventory CSV exports go through csvCell", () => {
  const audit = read("src/modules/audit-trail/AuditHistoryPage.jsx");
  assert.match(audit, /import \{ csvCell \} from "\.\.\/\.\.\/utils\/csvSafe\.js"/);
  assert.match(audit, /\]\.map\(csvCell\)\.join\(","\)/);
  const settings = read("src/modules/settings/SettingsPage.jsx");
  assert.match(settings, /import \{ csvCell \} from "\.\.\/\.\.\/utils\/csvSafe\.js"/);
  assert.match(settings, /r\.map\(csvCell\)\.join\(","\)/);
  assert.doesNotMatch(read("src/modules/reports/historyExport.js"), /const csvCell = /);
});

// ── #6 drive-backup token: a user JWT can never get a Drive token ───────────
test("#6 mayBeServiceKey refuses user, anon, publishable, empty and unreadable keys", () => {
  assert.equal(mayBeServiceKey(fakeJwt({ role: "authenticated", sub: "u1" })), false);
  assert.equal(mayBeServiceKey(fakeJwt({ role: "anon" })), false);
  assert.equal(mayBeServiceKey(fakeJwt({ sub: "no-role" })), false);
  assert.equal(mayBeServiceKey("aaa.!!notjson!!.ccc"), false);
  assert.equal(mayBeServiceKey("sb_publishable_abc"), false);
  assert.equal(mayBeServiceKey(""), false);
  assert.equal(mayBeServiceKey(null), false);
});

test("#6 mayBeServiceKey lets a service-role JWT or a new sb_secret_ key go on to the DB probe", () => {
  assert.equal(mayBeServiceKey(fakeJwt({ role: "service_role" })), true);
  assert.equal(mayBeServiceKey("sb_secret_0123456789abcdef"), true);
  assert.equal(jwtRole(fakeJwt({ role: "service_role" })), "service_role");
  assert.equal(jwtRole("sb_secret_x"), "");
});

test("#6 drive-backup checks mayBeServiceKey BEFORE the backup_secrets probe", () => {
  const fn = read("supabase/functions/drive-backup/index.ts");
  assert.match(fn, /import \{ mayBeServiceKey, escapeHtml \} from "\.\/serviceKey\.js"/);
  const guard = fn.indexOf("if (!mayBeServiceKey(key)) return json(403");
  const probe = fn.indexOf('.from("backup_secrets").select("key")');
  assert.ok(guard > 0 && probe > 0 && guard < probe, "guard must run before the probe");
});

// ── #10 drive-backup OAuth page escapes its text ────────────────────────────
test("#10 drive-backup page() HTML-escapes title, text and the back link", () => {
  assert.equal(escapeHtml(`<img src=x onerror="a">'`), "&lt;img src=x onerror=&quot;a&quot;&gt;&#39;");
  const fn = read("supabase/functions/drive-backup/index.ts");
  assert.match(fn, /<title>\$\{escapeHtml\(title\)\}<\/title>/);
  assert.match(fn, /\$\{escapeHtml\(text\)\}<\/p>/);
  assert.match(fn, /<a href="\$\{escapeHtml\(APP_URL\)\}"/);
  assert.doesNotMatch(fn, /<p [^>]*>\$\{text\}<\/p>/);
});

// ── #7 ai-assistant input size limits ───────────────────────────────────────
test("#7 ai-assistant refuses an oversized question and trims long history turns", () => {
  const fn = read("supabase/functions/ai-assistant/index.ts");
  assert.match(fn, /const MAX_QUESTION_CHARS = 4000;/);
  assert.match(fn, /if \(question\.length > MAX_QUESTION_CHARS\) \{\s*return json\(413,/);
  assert.match(fn, /h\.text\.length > MAX_HISTORY_CHARS\) h\.text = h\.text\.slice\(0, MAX_HISTORY_CHARS\)/);
  // the caps run before any Gemini call
  assert.ok(fn.indexOf("MAX_QUESTION_CHARS) {") < fn.indexOf("await geminiFetch(geminiReq"));
});

// ── #8 Edge Function supply chain: no floating supabase-js major ────────────
test("#8 every Edge Function pins an exact @supabase/supabase-js version", () => {
  const dir = new URL("../supabase/functions/", import.meta.url);
  let checked = 0;
  for (const name of fs.readdirSync(dir)) {
    const p = new URL(`${name}/index.ts`, dir);
    if (!fs.existsSync(p)) continue;
    const src = fs.readFileSync(p, "utf8");
    for (const m of src.matchAll(/esm\.sh\/@supabase\/supabase-js@([^"'\/]+)/g)) {
      assert.match(m[1], /^\d+\.\d+\.\d+$/, `${name}: supabase-js@${m[1]} is not an exact version`);
      checked++;
    }
  }
  assert.ok(checked >= 9, `expected at least 9 pinned imports, saw ${checked}`);
});

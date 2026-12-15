// 2026-12-15 (owner): public Privacy Policy / Terms Edge Function `privacy` (already deployed by hand on
// ERP LIVE; this pins the recorded code). Static checks only — the function is Deno, not run here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const fn = readFileSync(new URL("../supabase/functions/privacy/index.ts", import.meta.url), "utf8");
const cfg = readFileSync(new URL("../supabase/config.toml", import.meta.url), "utf8");

test("privacy: public (verify_jwt = false), plain text, Privacy at /privacy and Terms at /privacy/terms", () => {
  assert.match(cfg, /\[functions\.privacy\]\s*\nverify_jwt = false/);
  assert.match(fn, /"Content-Type": "text\/plain; charset=utf-8"/);
  assert.match(fn, /\/\\\/terms\$\/\.test\(path\) \? TERMS : PRIVACY/);
});

test("privacy: the owner's facts are stated", () => {
  for (const s of ["SHANTAZ ERP", "SHANTA G TECHNOFOODS LLP", "drive.file", "backup", "trial video", "Supabase", "Google Drive",
    "Google Account > Security > Third-party access", "mihir.shantaz@gmail.com", "15 December 2026", "do not sell", "email address"]) {
    assert.ok(fn.toLowerCase().includes(s.toLowerCase()), `missing: ${s}`);
  }
  assert.doesNotMatch(fn, /Deno\.env\.get|createClient|SERVICE_ROLE/, "static text only: no secrets, no database");
  assert.doesNotMatch(fn, /[ऀ-ॿ]/, "English only");
});

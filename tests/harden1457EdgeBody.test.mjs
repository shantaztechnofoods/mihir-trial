// Hardening 2026-12-14 (owner 14:57 "make the code strong where it is weak") — Edge Functions.
// ai-assistant and drive-backup parse the request with `await req.json()` and then read
// `body.question` / `body.action` OUTSIDE any try. A valid-JSON but non-object body (`null`,
// `[]`, `5`) or a question that is not text (`{ "question": 5 }`) threw a TypeError → 500.
// Both now answer 400 "Invalid JSON body" / "question is required" before touching body.
// The Edge Functions are Deno files, so this test reads the source (as securityHardeningPm does)
// and runs the guard expression itself against bad and good bodies. Fails on main (no guard).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const GUARD = 'if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "Invalid JSON body" });';
const PARSE = 'try { body = await req.json(); } catch { return json(400, { error: "Invalid JSON body" }); }';

// The guard, run as written in the function: returns the 400 reply or undefined (go on).
const runGuard = (body) => new Function("body", "json", GUARD)(body, (status, b) => ({ status, ...b }));

for (const [name, firstUse] of [["ai-assistant", "body.question"], ["drive-backup", "body.action"]]) {
  test(`${name}: a non-object JSON body is a 400 before body is read`, () => {
    const fn = read(`supabase/functions/${name}/index.ts`);
    const parse = fn.indexOf(PARSE);
    const guard = fn.indexOf(GUARD);
    assert.ok(parse > 0, "parse line found");
    assert.ok(guard > parse, "guard comes right after the parse");
    assert.ok(guard < fn.indexOf(firstUse, parse), `guard runs before the first ${firstUse}`);
    for (const bad of [null, [], 5, "text", true]) assert.deepEqual(runGuard(bad), { status: 400, error: "Invalid JSON body" }, JSON.stringify(bad));
    for (const ok of [{}, { question: "stock of A1?" }, { action: "token" }]) assert.equal(runGuard(ok), undefined);
  });
}

test("ai-assistant: a question that is not text is 'question is required', not a crash", () => {
  const fn = read("supabase/functions/ai-assistant/index.ts");
  const m = fn.match(/const question = (.+);\n/);
  assert.ok(m, "question line found");
  const q = (body) => new Function("body", `return ${m[1]};`)(body);
  assert.equal(q({ question: 5 }), "");
  assert.equal(q({ question: { a: 1 } }), "");
  assert.equal(q({}), "");
  assert.equal(q({ question: "  stock of A1?  " }), "stock of A1?", "valid text unchanged (trimmed as before)");
});

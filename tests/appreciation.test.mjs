// Appreciation moment (2026-12-06): fires ONLY after a successful save.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { register } from "node:module";

// appreciation.js imports a .css file (Vite handles it); stub it for node.
register("data:text/javascript," + encodeURIComponent(
  'export async function load(u, c, n) { if (u.endsWith(".css")) return { format: "module", source: "", shortCircuit: true }; return n(u, c); }'));
const { appreciate, appreciationCopy, firstNameOf, isSavedResult, APPRECIATION_MS } = await import("../src/shared/motion/appreciation.js");

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.className = ""; this.textContent = ""; this.style = { setProperty() {} }; this.removed = false; }
  setAttribute(k, v) { this.attrs[k] = v; }
  appendChild(c) { this.children.push(c); return c; }
  append(...c) { this.children.push(...c); }
  remove() { this.removed = true; }
}
function fakeDoc() {
  const body = new El("body");
  return { body, createElement: (t) => new El(t), createElementNS: (_ns, t) => new El(t) };
}
const all = (el) => [el, ...el.children.flatMap(all)];
const text = (el) => all(el).map((e) => e.textContent).join(" ");

test("failed or missing save result never shows the moment", () => {
  for (const res of [null, undefined, false, { success: false }, { success: false, error: "RLS" }]) {
    const doc = fakeDoc();
    assert.equal(appreciate(res, { doc, kind: "transfer", toDepartment: "Electrical" }), false);
    assert.equal(doc.body.children.length, 0, `shown for ${JSON.stringify(res)}`);
  }
});

test("a successful save shows one non-modal, aria-hidden card that removes itself", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const doc = fakeDoc();
  assert.equal(appreciate({ success: true }, { doc, kind: "transfer", user: { fullName: "ravi kumar" }, toDepartment: "Electrical", onTime: true, reduced: false }), true);
  assert.equal(doc.body.children.length, 1);
  const root = doc.body.children[0];
  assert.match(root.className, /wu-appreciate/);
  assert.equal(root.attrs["aria-hidden"], "true");
  assert.match(text(root), /Great work, Ravi!/);
  assert.match(text(root), /Sent to Electrical ✓/);
  assert.match(text(root), /On time/);
  assert.ok(all(root).some((e) => e.className === "wu-confetti"), "light confetti burst");
  assert.ok(APPRECIATION_MS <= 1200);
  t.mock.timers.tick(APPRECIATION_MS);
  assert.equal(root.removed, true);
});

test("reduced motion: static badge, no confetti", () => {
  const doc = fakeDoc();
  appreciate({}, { doc, kind: "ready", user: { username: "sita" }, reduced: true });
  const root = doc.body.children[0];
  assert.match(root.className, /is-still/);
  assert.match(root.className, /is-medal/);
  assert.equal(all(root).some((e) => e.className === "wu-confetti"), false);
  assert.match(text(root), /Great work, Sita!/);
  assert.match(text(root), /Machine is Ready ✓/);
});

test("copy: accept / rack / no name / late shows no On time chip", () => {
  assert.equal(appreciationCopy({ kind: "accept", toDepartment: "Trial" }).sub, "Accepted into Trial ✓");
  assert.equal(appreciationCopy({ kind: "rack" }).sub, "Assembled · back on the rack ✓");
  assert.equal(appreciationCopy({}).title, "Great work!");
  assert.equal(appreciationCopy({ onTime: false }).onTime, false);
  assert.equal(firstNameOf({ username: "amit.shah" }), "Amit");
  assert.equal(isSavedResult({ success: true }), true);
  assert.equal(isSavedResult({ success: false }), false);
});

test("Machine Tracker calls it only after the failure return, inside afterPaint", () => {
  const src = readFileSync(new URL("../src/modules/machine-tracker/MachinePage.jsx", import.meta.url), "utf8");
  const calls = [...src.matchAll(/appreciate\(res, \{ kind:/g)];
  assert.equal(calls.length, 3, "Finish & Transfer, Trial → Ready, Accept");
  for (const c of calls) {
    const before = src.slice(Math.max(0, c.index - 1600), c.index);
    const failAt = before.lastIndexOf("success === false");
    assert.ok(failAt > -1, "a failure check precedes the call");
    assert.match(before.slice(failAt), /return;/, "the failure branch returns before the moment");
    assert.match(before.slice(before.lastIndexOf("afterPaint(")), /^afterPaint\(\(\) => \{/, "runs after the sheet-close frame");
  }
  assert.doesNotMatch(src, /\bcelebrate\(/, "no second success seal on the same tap");
});

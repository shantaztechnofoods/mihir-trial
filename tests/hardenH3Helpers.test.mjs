// Hardening H3 (2026-12-09, owner 09:48 IST: make every weak place much stronger, no logic change).
// Unit tests for the three small shared helpers, plus the "one settle()" guard.
//   safeQty  — src/shared/num.js   (typed quantities)
//   settle   — src/utils/settle.js (a thrown store call becomes a failed save)
//   sameId   — src/utils/sameId.js (record ids compared as text)
import test from "node:test";
import assert from "node:assert/strict";
import { safeQty } from "../src/shared/num.js";
import { settle } from "../src/utils/settle.js";
import { sameId } from "../src/utils/sameId.js";
import { srcFiles, readSrc } from "./helpers/source.mjs";

test("safeQty: blank stays blank, never 0 or NaN", () => {
  assert.equal(safeQty(""), "");
  assert.equal(safeQty("   "), "");
  assert.equal(safeQty(null), "");
  assert.equal(safeQty(undefined), "");
  assert.equal(safeQty("abc"), "");
  assert.equal(safeQty("Infinity"), "");
});

test("safeQty: no negatives (clamped to 0, never -0)", () => {
  assert.equal(safeQty("-5"), 0);
  assert.equal(safeQty(-0.00001), 0);
  assert.ok(Object.is(safeQty("-0"), 0));
  assert.equal(safeQty("-5", { min: 1 }), 1);
});

test("safeQty: at most 4 decimals, normal numbers unchanged", () => {
  assert.equal(safeQty("2"), 2);
  assert.equal(safeQty("0.5"), 0.5);
  assert.equal(safeQty("1.23456"), 1.2346);
  assert.equal(safeQty(0.1 + 0.2), 0.3);
  assert.equal(safeQty("2.5", { dp: 0 }), 3);
  assert.equal(safeQty(0), 0);
});

test("settle: a result object passes through; a throw or empty result becomes a failed save", async () => {
  const ok = { success: true, row: 1 };
  assert.equal(await settle(Promise.resolve(ok)), ok);
  assert.equal(await settle(ok), ok);
  assert.deepEqual(await settle(Promise.reject(new Error("network down"))), { success: false, error: "network down" });
  assert.deepEqual(await settle(Promise.reject("boom")), { success: false, error: "boom" });
  assert.deepEqual(await settle(Promise.resolve(undefined)), { success: false, error: "no result" });
  assert.deepEqual(await settle(Promise.resolve({ success: false, error: "denied" })), { success: false, error: "denied" });
});

test("sameId: number and string ids of the same record match; missing ids never match", () => {
  assert.equal(sameId(12, "12"), true);
  assert.equal(sameId("12", 12), true);
  assert.equal(sameId("abc", "abc"), true);
  assert.equal(sameId(12, 13), false);
  assert.equal(sameId(null, null), false);
  assert.equal(sameId(undefined, undefined), false);
  assert.equal(sameId(0, "0"), true);
  assert.equal(sameId(12, ""), false);
});

// One settle(): the copies that lived in order-pipeline and pending-stock handlers
// now import src/utils/settle.js. A new local copy of the store-result settle (a settle
// that turns a throw into { success: false }) fails here. Unrelated functions that are
// also called settle (bom/OutwardSaveGuard.jsx, the logo scene animation) are not copies.
test("guard: settle() is defined once, in src/utils/settle.js", () => {
  const defs = [];
  for (const f of srcFiles("src")) {
    readSrc(f).split("\n").forEach((line, i) => {
      if (/^\s*(\/\/|\*)/.test(line)) return;
      if (/\b(const|let|var|function)\s+settle\b/.test(line) && /success:\s*false/.test(line)) defs.push(`${f}:${i + 1}`);
    });
  }
  assert.deepEqual(defs.map((d) => d.split(":")[0]), ["src/utils/settle.js"],
    `settle() defined outside src/utils/settle.js — import it instead:\n${defs.join("\n")}`);
  for (const f of ["src/modules/order-pipeline/handlers.js", "src/modules/pending-stock/handlers.js"]) {
    assert.match(readSrc(f), /import \{ settle \} from "\.\.\/\.\.\/utils\/settle\.js";/, `${f} must import the shared settle()`);
  }
});

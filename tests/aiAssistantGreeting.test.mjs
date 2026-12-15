// 2026-12-15 — fix/ai-assistant-greeting-guards (bug hunt: reports / analytics / audit / AI).
//
//  1. The AI Assistant greeting is written with **bold** markers ("🔴 **3 critical items** need
//     immediate reorder"), but the chat bubble printed the text as-is, so workers saw the
//     asterisks. AI replies are shown with the marked part in bold and without the markers.
//     The user's own messages are shown exactly as typed.
//  2. The page threw (blank screen) on a null items / pos prop or a null row, which the
//     Analytics page beside it already survives. Valid data gives the same counts.
//
// Each "bug:" test fails on the code before this fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import { aiBoldParts } from "../src/modules/ai-assistant/aiText.js";
import { loadJsx } from "./helpers/renderJsx.mjs";

const jsx = loadJsx({ AI: "src/modules/ai-assistant/AIPage.jsx" });
const items = { Mechanical: [{ code: "A", name: "Bolt", status: "critical" }, { code: "B", name: "Nut", status: "warning" }, { code: "C", name: "Gear", status: "safe" }] };
const pos = [{ id: "PO-1", status: "pending" }, { id: "PO-2", status: "received" }];

test("bug: the greeting shows no ** markers and the marked text is bold", async () => {
  const { render, AI } = await jsx;
  const html = render(AI.AIPage, { items, pos });
  assert.doesNotMatch(html, /\*\*/);
  assert.match(html, /<strong[^>]*>1 critical item<\/strong>/);
  assert.match(html, /<strong[^>]*>1 warning item<\/strong>/);
  assert.match(html, /<strong[^>]*>1 PO<\/strong>/);
});

test("bug: null items / pos props and null rows do not crash the page", async () => {
  const { render, AI } = await jsx;
  for (const [name, props] of Object.entries({
    nullProps: { items: null, pos: null },
    nullCategory: { items: { Mechanical: null }, pos: [] },
    nullRows: { items: { Mechanical: [null, ...items.Mechanical] }, pos: [null, ...pos] },
  })) {
    let html = "";
    assert.doesNotThrow(() => { html = render(AI.AIPage, props); }, name);
    assert.match(html, /Live Inventory Stats/, name);
  }
});

test("guard: valid data gives the same counts", async () => {
  const { render, AI } = await jsx;
  const html = render(AI.AIPage, { items, pos });
  assert.match(html, /Analyzing <!-- -->3<!-- --> SKUs in real-time/);
});

test("aiBoldParts splits **bold** runs and leaves other text unchanged", () => {
  assert.deepEqual(aiBoldParts("a **b** c"), [{ text: "a ", bold: false }, { text: "b", bold: true }, { text: " c", bold: false }]);
  assert.deepEqual(aiBoldParts("no markers"), [{ text: "no markers", bold: false }]);
  assert.deepEqual(aiBoldParts("2 ** 3"), [{ text: "2 ** 3", bold: false }]);   // an unpaired marker stays as typed
  assert.deepEqual(aiBoldParts(""), []);
  assert.deepEqual(aiBoldParts(null), []);
});

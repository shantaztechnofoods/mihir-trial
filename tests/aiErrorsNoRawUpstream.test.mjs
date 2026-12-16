// SEC-008: the AI Assistant screen never shows raw upstream (Gemini) error text or an
// internal exception message; it shows a plain English message and logs the detail
// with console.warn. The function's own plain reasons are still shown unchanged.
import { test, mock } from "node:test";
import assert from "node:assert/strict";
import * as aiErrors from "../src/modules/ai-assistant/aiErrors.js";

const { aiErrorMessage, AI_SERVICE_PROBLEM, AI_NOT_SET_UP, AI_NETWORK_PROBLEM } = aiErrors;

// The exact shapes supabase/functions/ai-assistant/index.ts returns with raw detail inside.
const RAW = [
  'AI service error (429): {"error":{"code":429,"message":"Resource has been exhausted (e.g. check quota).","status":"RESOURCE_EXHAUSTED"}}',
  'AI service error (500): {"error":{"code":500,"message":"Internal error encountered.","status":"INTERNAL"}}',
  "AI service call failed: TypeError: error sending request for url (https://generativelanguage.googleapis.com/v1beta/models/x:generateContent?key=...)",
  "AI Assistant internal error: Cannot read properties of undefined (reading 'parts')",
  "Could not load user profile: connection terminated unexpectedly",
];

test("raw upstream / internal error text is replaced by a plain message (SEC-008)", () => {
  const warn = mock.method(console, "warn", () => {});
  try {
    for (const raw of RAW) {
      const shown = aiErrorMessage(new Error(raw), 502);
      assert.ok(!shown.includes("{") && !/googleapis|TypeError|RESOURCE_EXHAUSTED|properties of|connection terminated/i.test(shown),
        `raw upstream text reached the screen: ${shown}`);
      assert.equal(shown, AI_SERVICE_PROBLEM);
    }
    assert.equal(warn.mock.callCount(), RAW.length, "every hidden detail is logged with console.warn");
    assert.ok(String(warn.mock.calls[0].arguments.join(" ")).includes("RESOURCE_EXHAUSTED"), "the warn carries the real detail");
  } finally {
    warn.mock.restore();
  }
});

test("the function's own plain reasons are still shown unchanged (SEC-008)", () => {
  for (const reason of ["Invalid session", "Account disabled", "Profile not found", "question is required",
    "The question is too long (5000 characters). Please keep it under 4000 characters."]) {
    assert.equal(aiErrorMessage(new Error(reason), 400), `AI Assistant error: ${reason}`);
  }
  assert.equal(aiErrorMessage({ name: "FunctionsHttpError", message: "x" }, 404), AI_NOT_SET_UP);
  assert.equal(aiErrorMessage(new TypeError("Failed to fetch")), AI_NETWORK_PROBLEM);
});

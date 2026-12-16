// src/modules/ai-assistant/aiErrors.js — plain messages for a failed AI Assistant call.
// Pure (no React) so tests/aiAnalyticsAudit.test.mjs can run it in node.

export const AI_NOT_SET_UP = "AI Assistant is not set up on this site yet.";
export const AI_NETWORK_PROBLEM = "Network problem — try again.";
export const AI_SERVICE_PROBLEM = "The AI service had a problem. Please try again in a minute.";

// SEC-008 (2026-12-16): the ai-assistant Edge Function puts raw upstream text into
// some of its { error } replies (the Gemini error body, or an internal exception
// message). Those replies always start with one of these prefixes. Never show that
// raw text on screen: show AI_SERVICE_PROBLEM and keep the detail in console.warn.
// Every other reason the function gives (session, role, question too long ...) is
// already plain English and is still shown as before.
const RAW_UPSTREAM_ERROR = /^(AI service error \(\d+\)|AI service call failed:|AI Assistant internal error:|Could not load user profile:)/i;

// Turns a failed Edge Function call into a calm, plain message.
//  * function not deployed (404 / "not found") → AI_NOT_SET_UP
//  * fetch failed / offline / relay error       → AI_NETWORK_PROBLEM
//  * raw upstream / internal error text         → AI_SERVICE_PROBLEM (detail in console.warn)
//  * anything else                              → the function's own reason
export function aiErrorMessage(err, status) {
  const name = String(err?.name || "");
  const msg = String(err?.message || err || "");
  const code = Number(status ?? err?.context?.status ?? err?.status);
  if (code === 404 || /requested function was not found|function not found|not_found/i.test(msg)) return AI_NOT_SET_UP;
  if (name === "FunctionsFetchError" || name === "FunctionsRelayError"
      || /failed to fetch|fetch failed|networkerror|network request failed|load failed|failed to send a request/i.test(msg)) {
    return AI_NETWORK_PROBLEM;
  }
  if (RAW_UPSTREAM_ERROR.test(msg.trim())) {
    console.warn("[AI Assistant] service error (detail kept off the screen):", msg);
    return AI_SERVICE_PROBLEM;
  }
  return msg ? `AI Assistant error: ${msg}` : AI_NETWORK_PROBLEM;
}

// src/modules/ai-assistant/aiErrors.js — plain messages for a failed AI Assistant call.
// Pure (no React) so tests/aiAnalyticsAudit.test.mjs can run it in node.

export const AI_NOT_SET_UP = "AI Assistant is not set up on this site yet.";
export const AI_NETWORK_PROBLEM = "Network problem — try again.";

// Turns a failed Edge Function call into a calm, plain message.
//  * function not deployed (404 / "not found") → AI_NOT_SET_UP
//  * fetch failed / offline / relay error       → AI_NETWORK_PROBLEM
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
  return msg ? `AI Assistant error: ${msg}` : AI_NETWORK_PROBLEM;
}

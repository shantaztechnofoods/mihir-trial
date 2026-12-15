// Plain-English body text for a Machine Tracker failure toast (2026-12-16,
// copy polish #671). Pure: picks the words only, never changes what happened.
//   - permission / sign-in refusals from the server (RLS, Postgres 42501,
//     "permission denied") → NOT_AVAILABLE_TEXT, never "check your internet"
//   - a real message from the handler → that message, unchanged
//   - nothing at all → NO_NET_TEXT
import { isPermissionDenied } from "../../utils/failMessage.js";

export const NO_NET_TEXT = "Check your internet and try again.";
export const NOT_AVAILABLE_TEXT = "This action is not available. Tell your admin.";

// `fail` is a handler result ({ success:false, error, code }), an Error, or the
// error itself (string / { message, code }).
export function failText(fail) {
  if (fail == null) return NO_NET_TEXT;
  const err = typeof fail === "object" && "success" in fail ? fail.error : fail;
  const code = String((fail && fail.code) || (err && err.code) || "");
  if (code === "42501" || isPermissionDenied(err)) return NOT_AVAILABLE_TEXT;
  const text = err == null ? "" : String(typeof err === "object" ? (err.message ?? "") : err).trim();
  return text || NO_NET_TEXT;
}

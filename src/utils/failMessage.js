// Plain-English failure text for alerts and toasts.
// Replaces the old "Failed: unknown error" style: it says what did not happen,
// keeps the real reason when the store gave one, and always says what to do next.

const NO_REASON = new Set(["", "unknown", "unknown error", "no client", "undefined", "null"]);

export function failReason(error) {
  const raw = error == null ? "" : String(error?.message ?? error).trim().replace(/[.\s]+$/, "");
  if (NO_REASON.has(raw.toLowerCase())) return "Please check the internet and try again.";
  return `Reason: ${raw}. Please try again.`;
}

export function failMessage(action, error) {
  return `Could not ${action}. ${failReason(error)}`;
}

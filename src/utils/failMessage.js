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

// fix/deactivated-session — the server refused a write because of Row Level
// Security / a missing permission (Postgres 42501). The usual reason is that the
// account was deactivated while this tab stayed open. Never call that "check
// the network": say plainly that it was NOT saved and why.
export const PERMISSION_DENIED_SAVE_MSG =
  "Not saved — the server refused this change. Your account may have been deactivated, or it does not have permission for this. Ask your administrator.";

export function isPermissionDenied(error) {
  if (error == null) return false;
  if (String(error?.code || "") === "42501") return true;
  const raw = String(error?.message ?? error);
  return /row-level security|permission denied|insufficient[_ ]privilege|42501/i.test(raw);
}

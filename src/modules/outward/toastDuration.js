// SHANTAZ ERP — how long an Outward toast stays (PR #547 watcher finding).
//
// showToast(text, sub, ms) takes an optional 3rd argument. Only a finite number
// above 0 is a duration; anything else (missing, "error", NaN, 0, negative) keeps
// the usual 3.5 s, so a call like showToast("...", reason, "error") never makes
// its toast vanish at once.
export const OUTWARD_TOAST_MS = 3500;
export const toastDurationMs = (ms) => (Number.isFinite(ms) && ms > 0 ? ms : OUTWARD_TOAST_MS);

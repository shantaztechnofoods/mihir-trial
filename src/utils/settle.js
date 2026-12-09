// SHANTAZ ERP — one shared settle() (hardening H3, 2026-12-09).
// Before this file the same one-liner was copied in order-pipeline/handlers.js
// and pending-stock/handlers.js.
//
// A store call that throws (network, null client, a bug in toRow) counts as a
// failed save — { success:false, error } — never an unhandled rejection, so the
// caller's existing `if (!res.success)` path shows its "Not saved" toast / inline
// error. A store result that is already an object comes back unchanged.
export const settle = (p) => Promise.resolve(p).then((r) => r || { success: false, error: "no result" }, (e) => ({ success: false, error: e?.message || String(e) }));

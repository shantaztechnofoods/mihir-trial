// SHANTAZ ERP — compare two record ids (hardening H3, 2026-12-09).
// machine_log ids are bigint (numbers), but a <select> value is always a
// string and rows saved in local mode can carry string ids, so `a === b`
// misses a match that is really the same record. sameId() compares as text.
// A missing id (null / undefined) never matches anything.
export const sameId = (a, b) => a != null && b != null && String(a) === String(b);

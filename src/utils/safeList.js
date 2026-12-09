// SHANTAZ ERP — row-list guards (pure, no React, no Supabase; unit-tested).
//
// 2026-12-09 (hardening H2) — one null row in a cached or fetched list used to
// white-screen the whole app: `erp_machines = [null]` crashed the sidebar badge
// in App.jsx (`m.status` of null). These helpers drop bad rows ONCE, where the
// stores load (readLocalJson / fetchAllRows), so every screen gets clean rows.
// A list that is already clean comes back as the SAME array, so memoised
// children do not re-run and nothing changes for valid data.

const NO_ROWS = Object.freeze([]);

// A data row is a plain object (not null, not a string / number, not a nested array).
export const isRow = (x) => !!x && typeof x === "object" && !Array.isArray(x);

// Moved here from modules/dashboard/DashboardPage.jsx (2026-12-07 hardening);
// the Dashboard re-exports it, so `Dash.safeList` keeps working.
// A list prop as an array without empty (falsy) entries.
export function safeList(v) {
  if (!Array.isArray(v)) return NO_ROWS;
  return v.some((x) => !x) ? v.filter(Boolean) : v;
}

// A list of data rows: anything that is not an array → []; null, undefined,
// strings, numbers and nested arrays are dropped. Clean input → same array.
export function cleanRows(v) {
  if (!Array.isArray(v)) return [];
  return v.every(isRow) ? v : v.filter(isRow);
}

// A grouped map { key: [row, …] } (the items cache): each list cleaned with
// cleanRows. A value that is not an array is kept as it was (callers already
// guard that shape). Clean input → same object.
export function cleanGroupedRows(o) {
  if (!isRow(o)) return {};
  let out = null;
  for (const [k, list] of Object.entries(o)) {
    if (!Array.isArray(list)) continue;
    const c = cleanRows(list);
    if (c !== list) { out = out || { ...o }; out[k] = c; }
  }
  return out || o;
}

// A keyed map { key: row } (the BOM definitions cache): entries whose value is
// not a row are dropped. Clean input → same object.
export function cleanRowMap(o) {
  if (!isRow(o)) return {};
  const bad = Object.keys(o).filter((k) => !isRow(o[k]));
  if (!bad.length) return o;
  const out = { ...o };
  for (const k of bad) delete out[k];
  return out;
}

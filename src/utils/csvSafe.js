// CSV cells that cannot become spreadsheet formulas (security hardening 2026-12-11,
// OWASP A05 / CWE-1236, 16-owasp #9).
//
// A CSV file is opened in Excel / Google Sheets. A cell whose text starts with
// = + - @ (or a tab / carriage return before one) is read as a FORMULA there, so an
// item, vendor or remark named `=HYPERLINK("http://evil","Click")` became a live
// formula in the exported file. csvCell() puts a single quote in front of such
// text so the spreadsheet shows it as plain text.
//
// Plain numbers are NOT changed: "-5", "+3", "-12.50" and number values stay exactly
// as before, so quantities and amounts still add up in the sheet.
//
//   csvSafeText(v) -> the text, with a leading ' when it would start a formula.
//   csvCell(v)     -> csvSafeText(v) wrapped in double quotes, inner quotes doubled
//                     (the same quoting every ERP CSV export already used).

const FORMULA_START = /^[=+\-@\t\r]/;
const PLAIN_NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;

export function csvSafeText(v) {
  if (v == null) return "";
  if (typeof v === "number" || typeof v === "bigint") return String(v);
  const s = String(v);
  if (!FORMULA_START.test(s)) return s;
  if (PLAIN_NUMBER.test(s.trim()) && !/^[\t\r]/.test(s)) return s;
  return "'" + s;
}

export function csvCell(v) {
  return `"${csvSafeText(v).replace(/"/g, '""')}"`;
}

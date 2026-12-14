// src/modules/reports/historyExport.js — the text of the History & Reports CSV / Excel files.
// Pure (no React, no DOM) so tests can import it; HistoryPage.jsx downloads the result.
//
// 2026-12-07 (hunt: reports/settings) —
//   * Excel: the file is an HTML table that Excel opens. Cell text was written raw,
//     so a value with "<" or "&" (a part named "Bolt <M8>", a remark "A & B", a
//     pasted "</td></tr>") lost its text or split / dropped rows. Every header and
//     cell is now HTML-escaped; text without those characters is written exactly as before.
//   * CSV: starts with a UTF-8 byte-order mark, like the Settings export, so Excel
//     reads ₹, — and other non-ASCII text instead of showing "â‚¹". The rows are unchanged.

export const CSV_BOM = "﻿";

const escHtml = (v) => String(v == null ? "" : v).replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[ch]);
// 2026-12-11 (security, 16-owasp #9): csvCell lives in utils/csvSafe.js; a cell that would
// start a spreadsheet formula (= + - @) gets a leading ' — plain numbers are unchanged.
import { csvCell } from "../../utils/csvSafe.js";

/** CSV text: one header row of labels, then one row per record, in the given order. */
export function hrCsvText(rows = [], cols = []) {
  const hdr  = cols.map((c) => `"${c.label}"`).join(",");
  const body = (rows || []).map((r) => cols.map((c) => csvCell(r[c.key])).join(",")).join("\n");
  return CSV_BOM + hdr + "\n" + body;
}

/** The HTML-table document the Excel button saves as .xls. */
export function hrExcelHtml(rows = [], cols = []) {
  const thStyle = `style="background:#0f172a;color:#fff;padding:8px 12px;border:1px solid #1e293b;font-size:12px;text-align:left"`;
  const tdStyle = `style="padding:7px 12px;border:1px solid #e2e8f0;font-size:12px"`;
  const hdr  = `<tr>${cols.map((c) => `<th ${thStyle}>${escHtml(c.label)}</th>`).join("")}</tr>`;
  const body = (rows || []).map((r) => `<tr>${cols.map((c) => `<td ${tdStyle}>${escHtml(r[c.key] ?? "")}</td>`).join("")}</tr>`).join("");
  return `<html><head><meta charset="utf-8"/></head><body><table border="1">${hdr}${body}</table></body></html>`;
}

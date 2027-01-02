// SHANTAZ ERP — Item Master import preview helpers (owner 2027-01-02 16:27 / 16:36 / 16:46). Pure; used only by the
// import screen (ItemSheetIO.jsx), kept out of itemSheetIO.js so the shared apply chunk stays inside its size budget.
import { FIELD_BY_KEY, IMPORTABLE_FIELDS, headerScore } from "./itemSheetIO.js";
import { NO_CODE_LABEL, UNCATEGORISED } from "../../utils/itemCode.js";

// Audit 2027-01-02: two file columns that both look like the same ERP field (e.g. "Opening Stock" and "Closing Stock"
// → Stock): only one is used, so the compact check names the other one instead of silently ignoring it.
export function mappingConflicts(headers, mapping, fields = IMPORTABLE_FIELDS) {
  const out = [];
  for (const [col, key] of Object.entries(mapping || {})) {
    const f = FIELD_BY_KEY[key]; if (!f || f.exportOnly) continue;
    (headers || []).forEach((h, i) => {
      if (String(i) === String(col) || mapping[i] != null) return;
      if (headerScore(h, f) >= 0.75) out.push({ field: f.label, used: String(headers[col] || ""), ignored: String(h || "") });
    });
  }
  return out;
}

// Audit 2027-01-02: how to read the file. A CSV is read as plain text so "007" / "0123" keep their leading zeros
// (a code or nickname must never lose characters); numbers are parsed later by parseFieldValue either way.
export function sheetReadOptions(fileName = "") {
  return /\.csv$/i.test(String(fileName)) ? { type: "array", raw: true } : { type: "array" };
}

// What new items get when the file has no Code / Category / Item Name (owner 2027-01-02 16:27 / 16:36), in plain
// words for the preview, e.g. '335 new items — no Code in file: they will show "No code yet"; no Category: "Uncategorised"'.
export function newItemDefaultsLine(counts = {}) {
  const n = counts.new || 0;
  if (!n || !(counts.noCode || counts.noCategory || counts.noName)) return "";
  const some = (k) => (counts[k] === n ? "" : `${counts[k]} `);
  const parts = [];
  if (counts.noCode) parts.push(`${some("noCode")}no Code in file: they will show "${NO_CODE_LABEL}"`);
  if (counts.noCategory) parts.push(`${some("noCategory")}no Category: "${UNCATEGORISED}"`);
  if (counts.noName) parts.push(`${some("noName")}no Item Name: the nickname is used as the name`);
  return `${n} new item${n === 1 ? "" : "s"} — ${parts.join("; ")}`;
}


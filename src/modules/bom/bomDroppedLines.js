// SHANTAZ ERP — BOM lines that a save will not keep (owner 2026-12-09 12:09 IST,
// hardening finding 4: "5 नंबर वाला भी करो").
//
// handleCreateBOM (bom/handlers.js) keeps only lines with an item code and a
// quantity above 0; every other line is dropped. This file does NOT change that:
// it uses the very same rule to NAME the dropped lines, so the person saving the
// BOM is told which lines were not saved instead of losing them silently.
// The BOM edit drawer needs no message: validateBomLines (utils/bomCost.js)
// already stops that save and names every line without a valid quantity.

// The keep-rule of handleCreateBOM, word for word: `i.code && Number(i.qty) > 0`.
export const bomLineKept = (i) => !!(i && i.code && Number(i.qty) > 0);

// The lines a BOM create will drop, in their original order.
export const bomDroppedLines = (items) => (Array.isArray(items) ? items : []).filter((i) => !bomLineKept(i));

// "" when nothing is dropped; otherwise one English sentence that names every
// dropped line (item name when known, else its code) and says how to recover.
export function bomDroppedMessage(items, nameOf = () => "") {
  const dropped = bomDroppedLines(items);
  if (!dropped.length) return "";
  const names = dropped.map((i) => {
    const code = String((i && i.code) || "").trim();
    if (!code) return "(line with no item)";
    return String(nameOf(code) || "").trim() || code;
  });
  const n = dropped.length;
  const head = n === 1 ? "1 line has no valid quantity and was not saved" : `${n} lines have no valid quantity and were not saved`;
  return `${head}: ${names.join(", ")}. Open the BOM to add ${n === 1 ? "it" : "them"} with a quantity.`;
}

// How long the "BOM Created" toast stays (coordinator, PR #547): 8 s when it lists
// dropped lines, so the names can be read; the usual 3.5 s otherwise. The toast's
// ✕ ("Close message") closes it at any time.
export const BOM_TOAST_MS = 3500;
export const BOM_DROPPED_TOAST_MS = 8000;
export const bomDroppedToastMs = (msg) => (msg ? BOM_DROPPED_TOAST_MS : BOM_TOAST_MS);

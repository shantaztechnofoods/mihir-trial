// SHANTAZ ERP — rack BOM issue: lines set to 0 (2026-12-11, owner 11:47, item 8 of the 11:45 list).
// A rack issue where the operator typed 0 for a line went straight through: the part was not issued
// and became a "Part not issued at BOM Outward" Stores job (owner rule 7) with no warning — even when
// the part sat on the shelf. The drawer now lists those parts and asks before confirming. After
// "Issue anyway" the old behaviour runs unchanged (same pending job, same stock moves).

/**
 * Ticked lines that need stock, HAVE stock on the shelf, and are being issued as 0 (the operator typed
 * 0). `skippedCodes` = critical lines not issued by design (they have their own reason popup). A line
 * with no stock at all is the ordinary short line (red in the table, owner rule 5) and is not listed.
 */
export function rackZeroLines(checkedLines, skippedCodes) {
  const skip = skippedCodes instanceof Set ? skippedCodes : new Set(skippedCodes || []);
  return (Array.isArray(checkedLines) ? checkedLines : []).filter((l) =>
    l && !skip.has(l.code) && (Number(l.required) || 0) > 0 && (Number(l.available) || 0) > 0 && !((Number(l.issueQty) || 0) > 0));
}

/** "Bolt set — need 2, 20 in stock" for the warning list. */
export function rackZeroLineText(l) {
  const avail = Number(l?.available) || 0;
  return `${l?.name || l?.code} — need ${l?.required}${l?.unit && l.unit !== "—" ? ` ${l.unit}` : ""}, ${avail > 0 ? `${avail} in stock` : "none in stock"}`;
}

/**
 * The gate doIssue runs right before any stock moves. Returns true when it opened the warning (doIssue
 * must stop); false when the issue may go on (not a rack, already confirmed, or no line at 0). After
 * "Issue anyway" doIssue re-enters with zeroConfirmed and the flow is unchanged (owner rule 7: the
 * 0 lines still become the Stores pending job).
 */
export function rackZeroGate({ zeroConfirmed, finalDest, serialNo, rackSet, checkedE, skippedCodes, chosenDest, slot, setZeroWarn, closeOthers }) {
  if (!zeroConfirmed && finalDest === "rack" && (serialNo || rackSet)) {
    const lines = rackZeroLines(checkedE, skippedCodes);
    if (lines.length > 0) {
      if (closeOthers) closeOthers();
      setZeroWarn({ lines, dest: chosenDest || finalDest, slot });
      return true;
    }
  }
  setZeroWarn(null);
  return false;
}

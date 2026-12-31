// SHANTAZ ERP — BOM Outward: a real reason for every part that is NOT issued (owner 2026-12-31 17:04:
// "बीओएम आउट ... अगर आइटम नहीं है ... रीजन मांग सकता है"). Until now a short line got the automatic text
// "Short in store at BOM Outward (issued x of y)" and an unticked line "Not selected at BOM Outward" — the
// department receiving the machine could not tell WHY. Now, when a machine is created (serial number), each
// short or unticked line needs one of the reasons below before the issue goes on; the reason is added after the
// old text (the old text stays first, so every existing report and search still finds it). Pure — no React.
// It lives in the on-demand BomWhyAsk chunk (BOM chunk size budget); BOMDrawer keeps only the short check and the
// finished text per line.
export const BOM_WHY = ["Not in stock", "Ordered", "Wrong part", "Other"];

const t = (w) => String((w && w.text) || "").trim();

/** A reason is complete when one is picked; "Other" also needs a few typed words. */
export const bomWhyDone = (w) => !!w && BOM_WHY.includes(w.reason) && (w.reason !== "Other" || t(w).length > 2);

/** " — Ordered: PO 12 due Monday" (added after the old automatic text); "" when no reason. */
export const bomWhyText = (w) => (bomWhyDone(w) ? ` — ${w.reason}${t(w) ? `: ${t(w)}` : ""}` : "");

/**
 * The lines that need a reason and do not have one yet (`have` = code → finished text): short ticked lines (they become a Stores
 * pending job) and unticked lines with a BOM quantity ("Not selected" jobs). Critical lines not issued by design
 * (`skip`) carry their own typed reason. Only when a machine is created (`serialNo`).
 */
export function bomWhyMissing({ serialNo, checkedE = [], enriched = [], isChecked, skip, have = {} }) {
  const out = new Map();
  if (serialNo) {
    for (const i of checkedE) if (+i.pendingQty > 0 && !skip.has(i.code)) out.set(i.code, { code: i.code, name: i.name || i.code, qty: +i.pendingQty, kind: "short" });
    for (const i of enriched) if (!isChecked(i.code) && !skip.has(i.code) && +i.required > 0 && !out.has(i.code)) out.set(i.code, { code: i.code, name: i.name || i.code, qty: +i.required, kind: "unticked" });
  }
  return [...out.values()].filter((l) => !have[l.code]);
}

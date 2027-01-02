// SHANTAZ ERP — "No code yet" placeholder item codes (owner 2027-01-02 16:27 / 16:36: "अरे कोड अभी कंपलसरी नहीं है …").
// items.code stays NOT NULL UNIQUE (stock movements, BOM, PO lines key on it), so an item imported without a code gets
// an internal placeholder 'NC-' + 10 characters (0-9 A-Z). The screens show it as "No code yet" and exports write an
// empty Code cell. Editing the item's Code (Item Master) or a later import WITH a Code column (matched by nickname,
// migration 126) replaces it with the real code. Same pattern as the database check: ^NC-[0-9A-Z]{10}$.
export const PLACEHOLDER_CODE_RE = /^NC-[0-9A-Z]{10}$/;
export const NO_CODE_LABEL = "No code yet";
export const UNCATEGORISED = "Uncategorised";

export function isPlaceholderCode(code) {
  return PLACEHOLDER_CODE_RE.test(String(code ?? ""));
}
// The code as a person should see it: "" for a placeholder (callers show NO_CODE_LABEL or an empty cell).
export function displayItemCode(code) {
  return isPlaceholderCode(code) ? "" : String(code ?? "");
}
// A new unique placeholder; `taken` (Set of UPPER-CASE codes) is avoided and the new code is added to it.
export function newPlaceholderCode(taken = null, rand = Math.random) {
  const abc = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (;;) {
    let s = "NC-";
    for (let i = 0; i < 10; i++) s += abc[Math.floor(rand() * abc.length) % abc.length];
    if (!taken || !taken.has(s)) { if (taken) taken.add(s); return s; }
  }
}

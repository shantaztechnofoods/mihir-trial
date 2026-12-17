// src/shared/ui/partPhoto.js — the Item Master photo of a part, by item code (premium item 2,
// owner 2026-12-17 16:26). The same source the BOM pick list uses (modules/bom/pickList.js:
// inv.photo of the Item Master item with that code), made safe with safeImageSrc. Pure, display only.
import { safeImageSrc } from "../../utils/safeUrl.js";

const key = (code) => String(code == null ? "" : code).trim().toLowerCase();

const AMBIGUOUS = Symbol("ambiguous name");

// items: the Item Master as the app keeps it ({ category: [item] }) or a flat array.
export function buildPartPhotoIndex(items) {
  const idx = new Map();
  const names = new Map();
  const add = (it) => {
    if (!it || it.code == null || it.code === "") return;
    const k = key(it.code);
    if (!k || idx.has(k)) return;
    const src = safeImageSrc(it.photo) || "";
    idx.set(k, src);
    // A part typed by name only (Add Pending Item has no code): exact item name — but only when ONE item has
    // that name. Two or more items with the same name (e.g. "Motor 1HP" M-1 and S-9) → "" so the placeholder
    // shows, never the wrong item's photo (watcher #703).
    const n = key(it.name);
    if (n) names.set(n, names.has(n) ? AMBIGUOUS : src);
  };
  if (Array.isArray(items)) items.forEach(add);
  else if (items && typeof items === "object") Object.values(items).forEach((list) => { if (Array.isArray(list)) list.forEach(add); });
  for (const [n, src] of names) idx.set(`n:${n}`, src === AMBIGUOUS ? "" : src);
  return idx;
}

// "" when the part is unknown or the item has no (safe) photo → the caller shows the placeholder.
// The code wins; the exact item name is used only when the job has no code.
export function partPhotoSrc(index, code, name = "") {
  if (!index || typeof index.get !== "function") return "";
  const c = key(code);
  if (c) return index.get(c) || "";
  const n = key(name);
  return n ? (index.get(`n:${n}`) || "") : "";
}

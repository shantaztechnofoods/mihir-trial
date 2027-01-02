// SHANTAZ ERP — Item Master sheet import / export (owner 2027-01-01 15:16–15:37).
// Pure functions only (no React, no Supabase, no DOM) so every rule is unit-tested from Node:
// field catalog, nickname normalisation, header auto-mapping, export sheet, import plan (new / update /
// error / warning + old → new diff), the empty-cell rule, duplicate / near-duplicate detection, the
// stale-file guard, the RPC payload, and the local (no-Supabase) apply + undo with previous values.
//
// Rules (owner): Nickname is the identity key (first column, unique, case / space-insensitive).
// A new nickname creates a new item (empty stock → 0, empty unit stays blank). Since owner 2027-01-02 16:36
// ("कोड अभी कंपलसरी नहीं है") NOTHING is guessed: no Code → an internal "No code yet" placeholder (never the
// nickname; utils/itemCode.js), no Category → "Uncategorised" (never "Mechanical"), no Item Name → the nickname is
// stored as the name (items.name is NOT NULL); a later import with those columns fills them by nickname — a
// placeholder code is the one code an import may replace. On an existing item an EMPTY
// cell never changes anything; only mapped, non-empty cells that differ change. Nothing else changes.

import { isAdminUser } from "../../utils/stockEntryUndo.js";
import { wholeQtyProblem } from "../../shared/qtyRules.js";
import { sameId } from "../../utils/sameId.js";
import { isPlaceholderCode, displayItemCode, newPlaceholderCode, NO_CODE_LABEL, UNCATEGORISED } from "../../utils/itemCode.js";

export const ITEM_SHEET_FIELDS = Object.freeze([
  { key: "nickname", label: "Nickname", db: "nickname", type: "text", aliases: ["nickname", "nick name", "nick", "short name", "alias", "company name", "our name"] },
  { key: "name", label: "Item Name", db: "name", type: "text", aliases: ["item name", "name", "main name", "product name", "material name", "item", "description", "product"] },
  { key: "code", label: "Code", db: "code", type: "text", createOnly: true, aliases: ["code", "item code", "sku", "part no", "part number"], never: /hsn|\bsac\b/i },   // audit 2027-01-02: "hsn" removed (a tax code, not the item code)
  { key: "stock", label: "Stock", db: "stock", type: "qty", aliases: ["stock", "current stock", "qty", "quantity", "closing stock", "opening stock", "balance", "stock qty", "on hand"] },
  { key: "unit", label: "Unit", db: "unit", type: "text", aliases: ["unit", "uom", "units", "unit of measure"] },
  { key: "category", label: "Category", db: "category", type: "text", aliases: ["category", "group", "item group"] },   // audit 2027-01-02: "type" removed (too vague)
  { key: "min", label: "Minimum Stock", db: "min_stock", type: "num", aliases: ["minimum stock", "min stock", "min", "minimum", "min qty", "minimum qty", "safety stock"] },
  { key: "reorderLevel", label: "Reorder Level", db: "reorder_level", type: "num", aliases: ["reorder level", "reorder", "re order level", "rol"], never: /qty|quantity/i },   // audit 2027-01-02: "reorder qty" removed (a quantity to order, not a level)
  { key: "max", label: "Maximum Stock", db: "max_stock", type: "num", aliases: ["maximum stock", "max stock", "max", "maximum"] },
  { key: "location", label: "Location", db: "location", type: "text", aliases: ["location", "rack", "bin", "place", "store location"] },
  { key: "isCritical", label: "Critical", db: "is_critical", type: "bool", aliases: ["critical", "is critical", "critical item"] },
  { key: "lastPurchaseRate", label: "Last Purchase Rate", db: "last_purchase_rate", type: "num", aliases: ["last purchase rate", "rate", "last rate", "purchase rate", "price", "rate rs"] },
  { key: "defaultPurchaseRate", label: "Default Purchase Rate", db: "default_purchase_rate", type: "num", aliases: ["default purchase rate", "default rate"] },
  { key: "gstRate", label: "GST %", db: "gst_rate", type: "gst", aliases: ["gst", "gst rate", "gst %", "tax", "tax rate"] },
  { key: "vendor", label: "Vendor", type: "text", exportOnly: true, aliases: ["vendor", "preferred vendor", "supplier"] },
  { key: "vendorLinks", label: "Vendor Links", type: "text", exportOnly: true, aliases: ["vendor links", "vendors"] },
  { key: "status", label: "Status", type: "text", exportOnly: true, aliases: ["status"] },
]);
export const FIELD_BY_KEY = Object.freeze(Object.fromEntries(ITEM_SHEET_FIELDS.map((f) => [f.key, f])));
export const IMPORTABLE_FIELDS = ITEM_SHEET_FIELDS.filter((f) => !f.exportOnly);
export const MATCH_KEYS = Object.freeze([
  { key: "nickname", label: "Nickname", enabled: true },
  { key: "name", label: "Item Name (coming later)", enabled: false },
  { key: "code", label: "Code (coming later)", enabled: false },
]);
export const GST_RATES = [0, 5, 12, 18, 28];
export const EXPORT_META_SHEET = "_erp_export";
export const UNDO_WINDOW_MS = 24 * 60 * 60 * 1000;
export const STAGE_CHUNK = 2000;

// ── normalisation ───────────────────────────────────────────────────────────
// Strict (the uniqueness rule, same as the database's item_nickname_norm): trimmed, lowercased,
// runs of spaces collapsed. "  SS   Bolt 10 " = "ss bolt 10".
export function normNickname(v) {
  return String(v ?? "").trim().replace(/\s+/g, " ").toLowerCase();
}
// Loose (near-duplicate warning only): punctuation counts as a space. "SS Bolt 10" ~ "ss bolt-10" ~ "ss_bolt 10",
// but "Wire 2.5" and "Wire 25" stay different (a dot between digits is not removed, it separates them).
export function looseKey(v) {
  return String(v ?? "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}
const canon = (s) => String(s ?? "").toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z0-9%]+/g, "");
const cellText = (v) => (v == null ? "" : String(v).trim());

export function flattenItems(grouped) {
  if (Array.isArray(grouped)) return grouped.filter(Boolean);
  const out = [];
  for (const [cat, list] of Object.entries(grouped || {})) {
    for (const it of Array.isArray(list) ? list : []) if (it) out.push({ ...it, category: it.category || cat });
  }
  return out;
}

// ── header auto-mapping ─────────────────────────────────────────────────────
function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n; if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
export function headerScore(header, field) {
  const h = canon(header);
  if (!h) return 0;
  if (field.never && field.never.test(String(header))) return 0;   // audit 2027-01-02: e.g. "HSN Code" is never the item Code
  let best = 0;
  for (const a of [field.label, ...(field.aliases || [])]) {
    const c = canon(a);
    if (!c) continue;
    if (c === h) return 1;
    if (h.length >= 3 && c.length >= 3 && (h.includes(c) || c.includes(h))) best = Math.max(best, 0.8 * Math.min(h.length, c.length) / Math.max(h.length, c.length) + 0.15);
    const sim = 1 - lev(h, c) / Math.max(h.length, c.length);
    if (sim >= 0.75) best = Math.max(best, sim * 0.9);
  }
  return best;
}
// { [columnIndex]: fieldKey } — each field used once, best match first; score < 0.6 stays unmapped.
export function suggestMapping(headers, fields = IMPORTABLE_FIELDS) {
  const cand = [];
  (headers || []).forEach((h, i) => {
    for (const f of fields) { const s = headerScore(h, f); if (s >= 0.6) cand.push({ i, key: f.key, s }); }
  });
  cand.sort((a, b) => b.s - a.s || a.i - b.i);
  const map = {}; const used = new Set();
  for (const c of cand) {
    if (map[c.i] != null || used.has(c.key)) continue;
    map[c.i] = c.key; used.add(c.key);
  }
  return map;
}
// The header row: the first of the top 10 rows with the most field matches (at least one).
export function detectHeaderRowIndex(aoa, limit = 10) {
  let best = -1, bestN = 0;
  for (let i = 0; i < Math.min(limit, (aoa || []).length); i++) {
    const row = Array.isArray(aoa[i]) ? aoa[i] : [];
    const n = Object.keys(suggestMapping(row.map(cellText))).length;
    if (n > bestN) { best = i; bestN = n; }
  }
  return best;
}
export function sheetFromAoa(aoa, headerIndex) {
  const rows = Array.isArray(aoa) ? aoa : [];
  const hi = Math.max(0, Math.min(headerIndex ?? 0, Math.max(0, rows.length - 1)));
  const headers = (rows[hi] || []).map(cellText);
  const data = [];
  for (let r = hi + 1; r < rows.length; r++) {
    const row = Array.isArray(rows[r]) ? rows[r] : [];
    if (!row.some((c) => cellText(c) !== "")) continue;
    data.push({ rowNo: r + 1, cells: row });
  }
  return { headerIndex: hi, headers, rows: data };
}

// ── value parsing ───────────────────────────────────────────────────────────
export function parseFieldValue(field, raw) {
  const t = cellText(raw);
  if (t === "") return { empty: true };
  switch (field.type) {
    case "qty":
    case "num": {
      const n = typeof raw === "number" ? raw : Number(t.replace(/,/g, "").replace(/^₹\s*/, ""));
      if (!Number.isFinite(n)) return { error: `${field.label} must be a number ("${t}")` };
      if (n < 0) return { error: `${field.label} cannot be negative (${t})` };
      if (n > 100000000) return { error: `${field.label} is too large (${t})` };
      return { value: Math.round(n * 1000) / 1000 };
    }
    case "bool": {
      const l = t.toLowerCase();
      if (["yes", "y", "true", "1", "critical"].includes(l)) return { value: true };
      if (["no", "n", "false", "0", "-"].includes(l)) return { value: false };
      return { error: `${field.label} must be Yes or No ("${t}")` };
    }
    case "gst": {
      const n = Number(t.replace(/%/g, "").trim());
      if (!GST_RATES.includes(n)) return { error: `GST % must be one of ${GST_RATES.join(", ")} ("${t}")` };
      return { value: n };
    }
    default:
      if (t.length > 300) return { error: `${field.label} is longer than 300 characters` };
      return { value: t.replace(/\s+/g, " ") };
  }
}
// Compared the way the file is read (audit 2027-01-02): text with runs of spaces collapsed and numbers rounded to 3
// decimals, so re-importing an exported file never "changes" a name with a double space or a stock of 1.23456.
const round3 = (n) => Math.round(n * 1000) / 1000;
const sameValue = (field, a, b) => {
  if (field.type === "text") return cellText(a).replace(/\s+/g, " ") === cellText(b).replace(/\s+/g, " ");
  if (field.type === "bool") return !!a === !!b;
  const na = a == null || a === "" ? null : round3(Number(a)); const nb = b == null || b === "" ? null : round3(Number(b));
  return na === nb;
};
export function itemFieldValue(item, key) {
  if (!item) return "";
  switch (key) {
    case "vendorLinks": return (Array.isArray(item.vendorLinks) ? item.vendorLinks : []).map((l) => l?.vendorName || l?.name || "").filter(Boolean).join(", ");
    case "isCritical": return !!item.isCritical;
    case "code": return displayItemCode(item.code);   // "No code yet" placeholder → empty Code cell
    default: return item[key] ?? "";
  }
}

// ── export ──────────────────────────────────────────────────────────────────
// Nickname is always the first column. withData=false → headers only (blank template).
export function exportColumns(keys) {
  const ks = ["nickname", ...(keys || []).filter((k) => k !== "nickname" && FIELD_BY_KEY[k])];
  return [...new Set(ks)];
}
export function buildExportAoa(items, keys, { withData = true } = {}) {
  const cols = exportColumns(keys);
  const aoa = [cols.map((k) => FIELD_BY_KEY[k].label)];
  if (!withData) return aoa;
  const list = flattenItems(items).slice().sort((a, b) => String(a.nickname || a.name || "").localeCompare(String(b.nickname || b.name || "")));
  for (const it of list) {
    aoa.push(cols.map((k) => {
      const v = itemFieldValue(it, k);
      if (k === "isCritical") return v ? "Yes" : "No";
      return v;
    }));
  }
  return aoa;
}
// Hidden second sheet: when the file was exported and each item's stock then (stale-file guard).
export function buildExportMetaAoa(items, exportedAt = new Date().toISOString()) {
  const aoa = [["exportedAt", exportedAt], ["id", "code", "nickname", "stock"]];
  for (const it of flattenItems(items)) aoa.push([it.id || "", it.code || "", it.nickname || "", Number(it.stock) || 0]);
  return aoa;
}
export function readExportMeta(aoa) {
  if (!Array.isArray(aoa) || !aoa.length || cellText(aoa[0]?.[0]) !== "exportedAt") return null;
  const byId = new Map(), byCode = new Map();
  for (let i = 2; i < aoa.length; i++) {
    const [id, code, , stock] = aoa[i] || [];
    const s = Number(stock);
    if (!Number.isFinite(s)) continue;
    if (cellText(id)) byId.set(cellText(id), s);
    if (cellText(code)) byCode.set(cellText(code), s);
  }
  return { exportedAt: cellText(aoa[0][1]), byId, byCode };
}

// ── import plan ─────────────────────────────────────────────────────────────
// opts: { headers, rows:[{rowNo,cells}], mapping:{col:fieldKey}, items, archived, matchKey,
//         edits:{[rowNo]:{[fieldKey]:text}}, skips:Set(rowNo), sameAs:{[rowNo]:itemKey}, meta,
//         nearChoice:{[rowNo]:"add"|"new"} }
// itemKey = item.id || item.code. Returns { rows, counts, canApply }.
//
// Near-duplicate choice (owner 2027-01-02 11:46, "ha aapki vaja sahi he is se duplicate item nai banegi"):
// a row whose nickname is not in the ERP but looks like an existing item — its nickname matches loosely (same
// letters ignoring case, spaces, punctuation), or the item has no nickname yet and its name matches — gets
// row.near = { item, choice, createBlocked } and a yellow "Looks like existing item … — add to it?" mark.
// "add" (the DEFAULT) updates that item with the normal update rules (only mapped non-empty cells that differ;
// the ERP's nickname spelling is kept when it already has one). "new" creates a new item with the typed nickname;
// refused (createBlocked) when that exact normalised nickname is already taken, e.g. by an archived item.
export const NEAR_ADD = "add";
export const NEAR_NEW = "new";
export function nearDuplicateLabel(it) {
  if (!it) return "";
  const nm = cellText(it.nickname) || cellText(it.name);
  const code = cellText(it.code);
  return code && code !== nm ? `${nm} (${code})` : nm;
}
export function itemKeyOf(it) { return String(it?.id || it?.code || ""); }

export function buildImportPlan(opts) {
  const { rows = [], mapping = {}, items = {}, archived = [], matchKey = "nickname", edits = {}, skips = new Set(), sameAs = {}, meta = null, nearChoice = {} } = opts || {};
  const flat = flattenItems(items);
  const byNick = new Map(), byName = new Map(), byLoose = new Map(), byKey = new Map(), codes = new Set();
  const byLooseNick = new Map(), byLooseNameNoNick = new Map();   // near-duplicate choice (owner 2027-01-02 11:46)
  for (const it of flat) {
    byKey.set(itemKeyOf(it), it);
    const ln = looseKey(it.nickname); if (ln && !byLooseNick.has(ln)) byLooseNick.set(ln, it);
    if (!normNickname(it.nickname)) { const lm = looseKey(it.name); if (lm && !byLooseNameNoNick.has(lm)) byLooseNameNoNick.set(lm, it); }
    const n = normNickname(it.nickname); if (n) byNick.set(n, it);
    const nm = normNickname(it.name); if (nm && !byName.has(nm)) byName.set(nm, it);
    for (const k of [looseKey(it.nickname), looseKey(it.name)]) if (k && !byLoose.has(k)) byLoose.set(k, it);
    if (it.code) codes.add(String(it.code).trim().toUpperCase());
  }
  // archived items: their codes AND nicknames stay taken (the database's unique indexes cover archived rows too)
  const archivedNick = new Map();
  for (const a of archived || []) {
    const it = a?.item || a; const c = it?.code; if (c) codes.add(String(c).trim().toUpperCase());
    const n = normNickname(it?.nickname); if (n && !byNick.has(n)) archivedNick.set(n, it);
  }
  // codes the NEW rows would get (file Code, else the nickname): a code used by two new rows is an error on both
  const newCodeRows = new Map();

  const colsByField = {};
  for (const [col, key] of Object.entries(mapping)) if (key && FIELD_BY_KEY[key] && !FIELD_BY_KEY[key].exportOnly) colsByField[key] = Number(col);
  const keyField = FIELD_BY_KEY[matchKey] ? matchKey : "nickname";

  // first pass: values + the key of each row
  const pre = rows.map((r) => {
    const ed = edits[r.rowNo] || {};
    const vals = {}; const errors = []; const warnings = [];
    for (const [key, col] of Object.entries(colsByField)) {
      const raw = Object.prototype.hasOwnProperty.call(ed, key) ? ed[key] : r.cells?.[col];
      const p = parseFieldValue(FIELD_BY_KEY[key], raw);
      if (p.error) errors.push({ field: key, message: p.error });
      else if (!p.empty) vals[key] = p.value;
    }
    const keyVal = vals[keyField];
    // audit 2027-01-02: 2.5 as the stock of a "Nos" item was saved silently (the unit is the file's, else the item's)
    if ("stock" in vals) {
      const unit = vals.unit || (byNick.get(normNickname(keyVal)) || {}).unit;
      const wp = wholeQtyProblem(vals.stock, unit);
      if (wp) errors.push({ field: "stock", message: `Stock ${vals.stock}: ${wp}` });
    }
    return { rowNo: r.rowNo, cells: r.cells, vals, errors, warnings, key: normNickname(keyVal), keyRaw: keyVal ?? "" };
  });
  // duplicates inside the file (strict key): EVERY occurrence is an error (the ERP never guesses which row is
  // right — skip or edit the wrong one). Near-duplicates inside the file (loose key): warning only.
  const rowsByKey = new Map(), rowsByLoose = new Map();
  for (const p of pre) {
    if (skips.has(p.rowNo) || !p.key) continue;
    (rowsByKey.get(p.key) || rowsByKey.set(p.key, []).get(p.key)).push(p.rowNo);
    const lk = looseKey(p.keyRaw);
    if (lk) (rowsByLoose.get(lk) || rowsByLoose.set(lk, []).get(lk)).push(p);
  }
  for (const p of pre) {
    if (skips.has(p.rowNo) || !p.key) continue;
    const same = rowsByKey.get(p.key);
    if (same.length > 1) p.errors.push({ field: keyField, message: `Duplicate ${FIELD_BY_KEY[keyField].label} in this file (rows ${same.join(", ")})`, dupRows: same });
    const near = (rowsByLoose.get(looseKey(p.keyRaw)) || []).filter((o) => o.key !== p.key);
    if (near.length) p.warnings.push({ field: keyField, message: `Looks like ${near.slice(0, 3).map((o) => `row ${o.rowNo} ("${o.keyRaw}")`).join(", ")} — check it is a different item` });
  }

  // near-duplicate choice: which ERP item the row looks like, and whether it is added to it (default) or created new
  const nickTaken = (k) => byNick.get(k) || archivedNick.get(k) || null;
  for (const p of pre) {
    if (skips.has(p.rowNo) || !p.key || keyField !== "nickname" || byNick.has(p.key) || sameAs[p.rowNo]) continue;
    const lk = looseKey(p.keyRaw);
    const it = (lk && byLooseNick.get(lk)) || (lk && byLooseNameNoNick.get(lk)) || (p.vals.name ? byLooseNameNoNick.get(looseKey(p.vals.name)) : null);
    if (!it) continue;
    const taken = nickTaken(p.key);
    const createBlocked = taken ? `Create new is not possible: nickname "${p.keyRaw}" already belongs to ${byNick.get(p.key) ? "" : "an archived item "}${taken.name || taken.code} — nicknames must be unique` : "";
    const choice = nearChoice[p.rowNo] === NEAR_NEW && !createBlocked ? NEAR_NEW : NEAR_ADD;
    p.near = { item: it, choice, createBlocked };
  }

  // (codes the new rows / placeholder fills get are checked for clashes after the main pass, below)

  const out = []; const claimed = new Map();
  for (const p of pre) {
    const row = { rowNo: p.rowNo, cells: p.cells, key: p.keyRaw, status: "new", item: null, changes: {}, diffs: [], errors: p.errors, warnings: p.warnings, candidate: null, expectedStock: null };
    if (skips.has(p.rowNo)) { row.status = "skipped"; out.push(row); continue; }
    if (!p.key) row.errors.push({ field: keyField, message: `${FIELD_BY_KEY[keyField].label} is empty` });

    let item = null;
    const nearAdd = !sameAs[p.rowNo] && p.near?.choice === NEAR_ADD;
    if (p.near) {
      row.near = { item: p.near.item, choice: p.near.choice, createBlocked: p.near.createBlocked };
      row.warnings.push({ field: "nickname", near: true, message: `Looks like existing item ${nearDuplicateLabel(p.near.item)} — add to it?` });
    }
    const forced = sameAs[p.rowNo] ? byKey.get(String(sameAs[p.rowNo])) : nearAdd ? p.near.item : null;
    if (forced) item = forced;
    else if (p.key && keyField === "nickname") item = byNick.get(p.key) || null;
    if (item) {
      const ik = itemKeyOf(item);
      if (claimed.has(ik)) row.errors.push({ field: keyField, message: `Row ${claimed.get(ik)} already updates this item` });
      else claimed.set(ik, p.rowNo);
    }

    if (item) {
      row.status = "update"; row.item = item;
      // nickname given to an item that had none / marked as same → the nickname is written too
      // near-duplicate "add" onto an item that already has a nickname: keep the ERP spelling (no nickname change)
      const keepNick = nearAdd && !!normNickname(item.nickname);
      if (forced && !keepNick && p.key && normNickname(item.nickname) !== p.key) {
        const clash = byNick.get(p.key);
        if (clash && !sameId(itemKeyOf(clash), itemKeyOf(item))) row.errors.push({ field: "nickname", message: `Nickname "${p.keyRaw}" already belongs to ${clash.name}` });
        else if (!clash && archivedNick.has(p.key)) row.errors.push({ field: "nickname", message: `Nickname "${p.keyRaw}" belongs to an archived item (${archivedNick.get(p.key).name || archivedNick.get(p.key).code}) — restore it from Archived or use another nickname` });
      }
      for (const [key, v] of Object.entries(p.vals)) {
        const f = FIELD_BY_KEY[key];
        if (f.createOnly) {
          // owner 2027-01-02 16:36: an item that still has the "No code yet" placeholder gets the file's real code
          if (isPlaceholderCode(item.code) && cellText(v)) {
            row.changes.code = cellText(v); row.codeFill = true;
            row.diffs.push({ field: "code", label: f.label, old: NO_CODE_LABEL, new: cellText(v) });
            if (codes.has(cellText(v).toUpperCase())) row.errors.push({ field: "code", message: `Code ${cellText(v)} is already used by another item` });
            (newCodeRows.get(cellText(v).toUpperCase()) || newCodeRows.set(cellText(v).toUpperCase(), []).get(cellText(v).toUpperCase())).push(row);
          } else if (!sameValue(f, itemFieldValue(item, key), v)) row.warnings.push({ field: key, message: `Code differs (${item.code} in ERP) — codes are not changed by import` });
          continue;
        }
        if (key === "nickname" && !forced && normNickname(item.nickname) === normNickname(v) && cellText(item.nickname) !== v) {
          // same nickname, different spacing / case: keep the ERP spelling, no change
          continue;
        }
        if (key === "nickname" && keepNick) continue;
        const old = itemFieldValue(item, key);
        if (key === "name" || key === "category") { if (!v) continue; }
        if (!sameValue(f, old, v)) { row.changes[key] = v; row.diffs.push({ field: key, label: f.label, old, new: v }); }
      }
      if ("stock" in row.changes) {
        row.expectedStock = Number(item.stock) || 0;
        const then = meta ? (item.id && meta.byId.has(String(item.id)) ? meta.byId.get(String(item.id)) : meta.byCode.get(String(item.code))) : undefined;
        if (then != null && Number(then) !== Number(item.stock)) {
          row.stale = true;
          row.warnings.push({ field: "stock", message: `Stock changed in the ERP after this file was exported (was ${then}, now ${item.stock}). Importing sets it to ${row.changes.stock}.` });
        }
      }
      if (!row.diffs.length && !row.errors.length) row.status = "nochange";
    } else if (p.key) {
      row.status = "new";
      for (const [key, v] of Object.entries(p.vals)) row.changes[key] = v;
      row.changes.nickname = p.keyRaw;
      if (!("stock" in row.changes)) row.changes.stock = 0;
      // nothing is guessed (owner 2027-01-02 16:36): no Code → "No code yet" placeholder, no Category →
      // "Uncategorised", no Item Name → the nickname is stored as the name (toRpcRows / applyPlanLocal fill them)
      const code = cellText(row.changes.code);
      if (!code) row.noCode = true;
      if (!cellText(row.changes.category)) row.noCategory = true;
      if (!cellText(row.changes.name)) row.noName = true;
      const arch = archivedNick.get(p.key);
      if (arch) row.errors.push({ field: "nickname", message: `Nickname "${p.keyRaw}" belongs to an archived item (${arch.name || arch.code}) — restore it from Archived or use another nickname` });
      if (code) {
        (newCodeRows.get(code.toUpperCase()) || newCodeRows.set(code.toUpperCase(), []).get(code.toUpperCase())).push(row);
        if (codes.has(code.toUpperCase())) row.errors.push({ field: "code", message: `Code ${code} is already used by another item` });
      }
      // near-duplicates against the ERP: same item name without nickname, or loosely equal nickname / name
      const byNm = byName.get(normNickname(p.vals.name || p.keyRaw));
      const loose = byLoose.get(looseKey(p.keyRaw)) || (p.vals.name ? byLoose.get(looseKey(p.vals.name)) : null);
      const cand = p.near?.item || byNm || loose;
      if (cand && p.near) row.candidate = cand;   // the yellow near-duplicate mark above already explains it
      else if (cand) {
        row.candidate = cand;
        row.warnings.push({ field: "nickname", message: `Looks like existing item "${cand.nickname || cand.name}"${cand.nickname ? "" : " (no nickname yet)"} — mark as same to update it instead of creating a new item` });
      }
    }
    if (row.errors.length) row.status = "error";
    out.push(row);
  }
  // a code given to two rows (new items and / or placeholder fills): an error on each of them
  for (const [c, list] of newCodeRows) {
    if (list.length < 2) continue;
    for (const r of list) { r.errors.push({ field: "code", message: `Code "${c}" would be given to rows ${list.map((x) => x.rowNo).join(", ")} — codes must be unique` }); r.status = "error"; }
  }
  const counts = { new: 0, update: 0, error: 0, nochange: 0, skipped: 0, warning: 0, stale: 0, near: 0, nearAdd: 0, nearNew: 0, noCode: 0, noCategory: 0, noName: 0, codeFill: 0, total: out.length };
  for (const r of out) {
    if (r.status === "new") { if (r.noCode) counts.noCode++; if (r.noCategory) counts.noCategory++; if (r.noName) counts.noName++; }
    if (r.status === "update" && r.codeFill) counts.codeFill++;
    counts[r.status]++; if (r.warnings.length && r.status !== "skipped") counts.warning++; if (r.stale) counts.stale++;
    if (r.near && r.status !== "skipped") { counts.near++; if (r.near.choice === NEAR_NEW) counts.nearNew++; else counts.nearAdd++; }
  }
  return { rows: out, counts, canApply: counts.error === 0 && counts.new + counts.update > 0, takenCodes: codes };
}

// ── payload for item_import_stage (database column names) ──────────────────
export function toRpcRows(plan) {
  const out = [];
  const taken = new Set(plan?.takenCodes || []);
  for (const r of plan?.rows || []) {
    if (r.status !== "new" && r.status !== "update") continue;
    const changes = {};
    for (const [k, v] of Object.entries(r.changes)) { const f = FIELD_BY_KEY[k]; if (f?.db && !(r.status === "update" && f.createOnly && !r.codeFill)) changes[f.db] = v; }
    if (r.status === "new") {   // nothing guessed: placeholder code, Uncategorised, nickname as the (NOT NULL) name
      if (!cellText(changes.code)) changes.code = newPlaceholderCode(taken);
      if (!cellText(changes.category)) changes.category = UNCATEGORISED;
      if (!cellText(changes.name)) changes.name = cellText(r.changes.nickname);
    }
    out.push({ row_no: r.rowNo, action: r.status === "new" ? "create" : "update", item_id: r.item?.id || null, item_code: r.item?.code || null, changes, expected_stock: r.status === "update" && "stock" in r.changes ? r.expectedStock : null });
  }
  return out;
}
export function chunk(list, size = STAGE_CHUNK) {
  const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out;
}

// ── local (no Supabase) apply + undo ────────────────────────────────────────
export function statusFor(stock, min) {
  const s = Number(stock) || 0, m = Number(min) || 0;
  if (s <= 0) return "critical";
  if (s <= m && s / Math.max(1, m) < 0.15) return "critical";
  if (s <= m) return "warning";
  return "safe";
}
const pick = (it, keys) => Object.fromEntries(keys.map((k) => [k, it[k] === undefined ? null : it[k]]));

// Returns { grouped, batch, stockEvents } — grouped is the new item state; batch holds previous values.
export function applyPlanLocal(grouped, plan, { batchId, fileName = "", now = new Date(), user = "" } = {}) {
  const next = {};
  for (const [c, l] of Object.entries(grouped || {})) next[c] = (l || []).slice();
  const batch = { id: batchId, fileName, appliedAt: now.toISOString(), user, status: "applied", rows: [] };
  // one lookup map (no per-row scan of 5000 items); moved / replaced rows are fixed up once at the end
  const pos = new Map();
  for (const [c, l] of Object.entries(next)) l.forEach((x, i) => { if (x) pos.set(itemKeyOf(x), { c, i }); });
  const taken = new Set();   // codes in use, so a new "No code yet" placeholder never repeats one
  for (const l of Object.values(next)) for (const x of l || []) if (x?.code) taken.add(String(x.code).trim().toUpperCase());
  for (const x of plan?.takenCodes || []) taken.add(x);
  const moved = [];
  const stockEvents = [];
  const dateStr = now.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  for (const r of plan?.rows || []) {
    if (r.status === "update") {
      const keys = Object.keys(r.changes).filter((k) => !FIELD_BY_KEY[k]?.createOnly || (k === "code" && r.codeFill));
      const at = pos.get(itemKeyOf(r.item));
      const cat = at ? at.c : null, idx = at ? at.i : -1;
      if (idx < 0 || !next[cat][idx]) throw new Error(`Item ${r.item?.name || r.key} is no longer in the list — nothing was applied`);
      const before = next[cat][idx];
      if ("stock" in r.changes && r.expectedStock != null && Number(before.stock) !== Number(r.expectedStock)) throw new Error(`STALE: stock of ${before.nickname || before.name} changed after the preview — nothing was applied`);
      const previous = pick(before, keys);
      const after = { ...before };
      for (const k of keys) after[k] = r.changes[k];
      const newCat = keys.includes("category") && after.category ? after.category : cat;
      if ("stock" in r.changes || "min" in r.changes) after.status = statusFor(after.stock, after.min);
      if ("stock" in r.changes && Number(after.stock) !== Number(before.stock)) {
        const label = (before.history || []).some((h) => Number(h?.change)) ? "Stock correction (import)" : "Opening stock";
        const change = Math.round((Number(after.stock) - Number(before.stock)) * 1000) / 1000;
        after.history = [{ date: dateStr, event: label, change, qty: Number(after.stock) }, ...(before.history || [])];
        after.trend = [...(before.trend || []).slice(-4), Number(after.stock)];
        stockEvents.push({ code: before.code, name: before.name, nickname: after.nickname || before.nickname || "", label, before: Number(before.stock) || 0, after: Number(after.stock), change });
      }
      if (newCat === cat) next[cat][idx] = after;
      else { next[cat][idx] = null; moved.push([newCat, after]); }
      batch.rows.push({ action: "update", code: after.code, category: cat, newCategory: newCat, previous, applied: pick(after, keys) });
    } else if (r.status === "new") {
      const c = r.changes;
      const cat = cellText(c.category) || UNCATEGORISED;
      const stock = Number(c.stock) || 0, min = Number(c.min) || 0;
      const item = {
        id: undefined, code: cellText(c.code) || newPlaceholderCode(taken), nickname: cellText(c.nickname), name: cellText(c.name) || cellText(c.nickname),
        category: cat, unit: cellText(c.unit), stock, min, max: Number(c.max) || 0, reorderLevel: Number(c.reorderLevel) || 0,
        location: cellText(c.location), isCritical: !!c.isCritical, lastPurchaseRate: Number(c.lastPurchaseRate) || 0,
        defaultPurchaseRate: c.defaultPurchaseRate ?? null, gstRate: c.gstRate ?? null, vendorLinks: [], vendor: "",
        status: statusFor(stock, min), trend: [stock, stock, stock, stock, stock],
        history: stock ? [{ date: dateStr, event: "Opening stock", change: stock, qty: stock }] : [], createdAt: now.toISOString(),
      };
      (next[cat] || (next[cat] = [])).push(item);
      if (stock) stockEvents.push({ code: item.code, name: item.name, nickname: item.nickname, label: "Opening stock", before: 0, after: stock, change: stock });
      batch.rows.push({ action: "create", code: item.code, category: cat, previous: { _created: true }, applied: { stock, nickname: item.nickname } });
    }
  }
  for (const [c, it] of moved) (next[c] || (next[c] = [])).push(it);
  if (moved.length) for (const c of Object.keys(next)) next[c] = next[c].filter(Boolean);
  batch.counts = { created: batch.rows.filter((x) => x.action === "create").length, updated: batch.rows.filter((x) => x.action === "update").length, stock: stockEvents.length };
  return { grouped: next, batch, stockEvents };
}

// Undo: refuses (changes nothing) when a touched field changed after the import or the window passed.
// Returns { ok, grouped, archivedRows:[{category,item}], conflicts:[...], error }.
export function undoBatchLocal(grouped, batch, { now = new Date() } = {}) {
  if (!batch || batch.status !== "applied") return { ok: false, error: "Only an applied import can be undone" };
  if (now - new Date(batch.appliedAt) > UNDO_WINDOW_MS) return { ok: false, error: "Undo is possible only within 24 hours of the import" };
  const next = {};
  for (const [c, l] of Object.entries(grouped || {})) next[c] = (l || []).slice();
  // one lookup map by code (no per-row scan of 5000 items)
  const pos = new Map();
  for (const [c, l] of Object.entries(next)) l.forEach((x, i) => { if (x && x.code != null && !pos.has(x.code)) pos.set(x.code, { c, i }); });
  const conflicts = [];
  for (const row of batch.rows) {
    const at = pos.get(row.code);
    if (!at) { conflicts.push(`${row.code} [missing]`); continue; }
    const cur = next[at.c][at.i];
    for (const [k, v] of Object.entries(row.applied || {})) {
      const f = FIELD_BY_KEY[k] || { type: "text" };
      if (!sameValue(f, cur[k], v)) conflicts.push(`${cur.nickname || cur.name} [${k}]`);
    }
  }
  if (conflicts.length) return { ok: false, conflicts, error: `These items changed after the import, so nothing was undone: ${conflicts.slice(0, 8).join(", ")}` };
  const archivedRows = [];
  const moved = [];
  const dateStr = now.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
  for (const row of batch.rows.slice().reverse()) {
    const at = pos.get(row.code);
    const cur = next[at.c][at.i];
    next[at.c][at.i] = null;
    if (row.action === "create") {
      // archived, never deleted; its stock goes back to 0 with a history row, as the database does
      const stock = Number(cur.stock) || 0;
      const history = stock ? [{ date: dateStr, event: "Import undone (item archived)", change: -stock, qty: 0 }, ...(cur.history || [])] : (cur.history || []);
      archivedRows.push({ category: at.c, item: { ...cur, stock: 0, status: statusFor(0, cur.min), history, nickname: "", archived: true, archivedAt: now.toISOString() } });
      continue;
    }
    const back = { ...cur, ...row.previous };
    if ("stock" in row.previous && Number(cur.stock) !== Number(row.previous.stock)) {
      const change = Math.round((Number(row.previous.stock) - Number(cur.stock)) * 1000) / 1000;
      back.history = [{ date: dateStr, event: "Import undone", change, qty: Number(row.previous.stock) }, ...(cur.history || [])];
      back.trend = [...(cur.trend || []).slice(-4), Number(row.previous.stock)];
    }
    if ("stock" in row.previous || "min" in row.previous) back.status = statusFor(back.stock, back.min);
    const cat = row.category || at.c;
    if (cat === at.c) next[at.c][at.i] = back; else moved.push([cat, back]);
  }
  for (const c of Object.keys(next)) next[c] = next[c].filter(Boolean);
  for (const [c, it] of moved) (next[c] || (next[c] = [])).push(it);
  return { ok: true, grouped: next, archivedRows };
}

// Error rows as a sheet: the file's headers + "Row" + "Problem".
export function errorRowsAoa(headers, plan) {
  const aoa = [["Row", ...headers, "Problem"]];
  for (const r of plan?.rows || []) {
    if (r.status !== "error" && !r.warnings.length) continue;
    const msg = [...r.errors.map((e) => `Error: ${e.message}`), ...r.warnings.map((w) => `Warning: ${w.message}`)].join(" | ");
    aoa.push([r.rowNo, ...headers.map((_, i) => r.cells?.[i] ?? ""), msg]);
  }
  return aoa;
}

// Admin only (owner H): Super Admin or Admin role, and never a store login (itemMasterTransferAllowed).
export function isItemSheetAdmin(user) {
  return isAdminUser(user);
}

// ─── ONE Export / ONE Import (owner 2027-01-01 18:08–18:11: "ek import or ek export") ─────────────────────────
// Compact mapping check: [{ file: "Nick Name", field: "Nickname" }, …] plus how many columns are ignored.
export function mappingSummary(headers, mapping) {
  const pairs = [];
  let ignored = 0;
  (headers || []).forEach((h, i) => {
    const key = mapping?.[i];
    if (key && FIELD_BY_KEY[key]) pairs.push({ col: i, file: String(h || `Column ${i + 1}`), field: FIELD_BY_KEY[key].label });
    else ignored++;
  });
  return { pairs, ignored };
}

// Plain summary line for the preview: "150 new · 20 will change · 3 need fixing" (+ skipped / no change when any).
export function importSummaryLine(counts = {}) {
  const parts = [`${counts.new || 0} new`, `${counts.update || 0} will change`, `${counts.error || 0} need fixing`];
  if (counts.warning) parts.push(`${counts.warning} to check`);
  if (counts.nochange) parts.push(`${counts.nochange} no change`);
  if (counts.skipped) parts.push(`${counts.skipped} skipped`);
  return parts.join(" · ");
}

// Problem rows first: errors, then rows with a warning, then the rest; skipped rows last. Stable inside each group.
export function pinProblemRows(rows) {
  const rank = (r) => (r.status === "skipped" ? 3 : r.status === "error" ? 0 : r.warnings?.length ? 1 : 2);
  return (rows || []).map((r, i) => [rank(r), i, r]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]);
}

// Bulk control for the near-duplicate choice (owner 2027-01-02 11:46): "Add all to existing" clears every choice
// (add is the default); "Create all new" picks new for every near-duplicate row where creating is allowed.
export function bulkNearChoice(plan, choice) {
  if (choice !== NEAR_NEW) return {};
  const out = {};
  for (const r of plan?.rows || []) if (r.near && !r.near.createBlocked && r.status !== "skipped") out[r.rowNo] = NEAR_NEW;
  return out;
}

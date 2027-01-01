// Items + Item History store
// Source of truth: public.items + public.item_history
// Falls back to localStorage when Supabase is disabled.

import { isSupabaseEnabled, IS_PROD } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { fetchAllRows, readLocalJson, markStaleMap } from "../utils/fetchAll.js";
import { cleanGroupedRows } from "../utils/safeList.js";
import { recordMovement, inferMovementType } from "./stockMovementsStore.js";
import { localIsoDate } from "./localDate.js";
import { archivedItemsFromGrouped, withoutArchivedItems, archiveItemRow, restoreItemRow, isItemArchived } from "../utils/archive.js";
import { scheduleCacheWrite, dropCacheWrite, flushCacheWrite } from "../utils/idleCache.js";

const LOCAL_KEY = "erp_items";

// ─── helpers shared by both paths ──────────────────────────────────────────
function recomputeStatus(stock, min) {
  if (stock <= 0) return "critical";
  if (stock <= min && stock / Math.max(1, min) < 0.15) return "critical";
  if (stock <= min) return "warning";
  return "safe";
}

function fmtDate(d) {
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

function isoDate(d) {
  return localIsoDate(d);
}

// ─── snake_case ↔ camelCase mappers ────────────────────────────────────────
function toRow(item, category) {
  return {
    code:               item.code,
    name:               item.name,
    category:           category || item.category,
    unit:               item.unit       || null,
    stock:              Number(item.stock) || 0,
    min_stock:          Number(item.min)   || 0,
    max_stock:          item.max != null   ? Number(item.max) : null,
    status:             item.status        || recomputeStatus(item.stock, item.min),
    location:           item.location           || null,
    last_purchase_rate: item.lastPurchaseRate   || null,
    vendor_links:       item.vendorLinks   || [],
    trend:              item.trend         || [0, 0, 0, 0, item.stock || 0],
    // Migration 020 — operator-set fallback rate. Sent on every write; the
    // schema-tolerant retry in updateItem strips it if the migration hasn't
    // been applied yet.
    default_purchase_rate: item.defaultPurchaseRate != null ? Number(item.defaultPurchaseRate) : null,
  };
}

// Preferred vendor link, else the first one (null when none).
function primaryVendorLink(links) {
  if (!Array.isArray(links) || !links.length) return null;
  return links.find((l) => l && l.role === "Preferred") || links[0] || null;
}
export function vendorFromLinks(links) {
  const l = primaryVendorLink(links);
  return String(l?.vendorName || l?.name || "").trim();
}

function fromRow(r) {
  const stock    = Number(r.stock) || 0;
  const reserved = Number(r.reserved_stock) || 0;
  return {
    id:               r.id,
    code:             r.code,
    nickname:         r.nickname || "",        // 2027-01-01 (owner 15:16, migration 122): the name the company uses; "" on old rows
    name:             r.name,
    category:         r.category,
    unit:             r.unit || "",
    stock,                                          // current_stock (physical on-hand)
    reservedStock:    reserved,
    availableStock:   r.available_stock != null ? Number(r.available_stock) : (stock - reserved),
    reorderLevel:     Number(r.reorder_level) || 0,
    min:              Number(r.min_stock) || 0,
    max:              r.max_stock != null ? Number(r.max_stock) : 0,
    // Always derived from stock vs min — a stored status goes stale when
    // min_stock is edited (updateItem never rewrites status), e.g. stock 0 /
    // min 10 stored as 'safe'.
    status:           recomputeStatus(stock, Number(r.min_stock) || 0),
    location:         r.location || "",
    lastPurchaseRate: r.last_purchase_rate || 0,
    // Vendor column / sort / search / export read item.vendor — derive it from
    // the Preferred link (else the first), same rule as AddItemModal's save.
    vendor:           vendorFromLinks(r.vendor_links),
    vendorLinks:      r.vendor_links || [],
    trend:            Array.isArray(r.trend) ? r.trend : [0, 0, 0, 0, stock],
    history:          [],                          // hydrated on demand from item_history
    // Optional media (migration 016). NULL when the migration hasn't been run.
    photo:            r.photo || "",
    designFile:       r.design_file || "",
    designName:       r.design_name || "",
    // Optional GST rate per item (migration 018). NULL when missing — auto GST
    // calculator falls back to 0 for items that haven't been set up yet.
    gstRate:          r.gst_rate != null ? Number(r.gst_rate) : null,
    // Operator-set fallback rate (migration 020). PO line rate prefers
    // last_purchase_rate, then this, then 0.
    defaultPurchaseRate: r.default_purchase_rate != null ? Number(r.default_purchase_rate) : null,
    // Critical-item flag (migration 026). Default false so legacy rows don't
    // change behaviour. outwardInputType is only meaningful when isCritical.
    isCritical:         !!r.is_critical,
    outwardInputType:   r.outward_input_type || null,
    // Per-item check points (migration 037). The store-floor instructions an
    // operator must verify for this item ("Handle with care", "Check shaft
    // diameter"). BOM lines inherit a copy of these at selection time and may
    // override them per-BOM, so this array is the TEMPLATE, not the live list.
    // Empty array for legacy rows / pre-037 schemas.
    checkPoints:        Array.isArray(r.check_points) ? r.check_points : [],
    // Row creation time — Item Master's idle-stock check counts an item that
    // has never moved from this date (utils/idleStock.js). Already in select("*").
    createdAt:          r.created_at || null,
  };
}

// Detect "column does not exist" / "schema cache miss" errors so we can retry without
// the new media columns when migration 016 hasn't been run yet (same pattern as posStore).
function isMissingColumnError(err) {
  if (!err) return false;
  if (err.code === "42703" || err.code === "PGRST204") return true;
  return /column .* does not exist|schema cache|could not find the .* column/i.test(err.message || err.details || err.hint || "");
}

function historyFromRow(r) {
  // Read new (008/RPC) schema first, fall back to legacy (002) column names so the
  // history drawer renders rows written by either path.
  const rawDate = r.created_at || r.event_date;
  return {
    id:    r.id ?? null,                    // DB id — lets the item popup de-duplicate
    ts:    rawDate || null,                 // raw timestamp (date-only fallback key)
    date:  rawDate ? new Date(rawDate).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }) : "",
    event: r.event_type ?? r.event ?? "",
    change: Number(r.quantity_change ?? r.change) || 0,
    qty:   Number(r.stock_after ?? r.qty_after) || 0,
  };
}

// ─── localStorage helpers (fallback path) ──────────────────────────────────
function getLocal() {
  flushCacheWrite(LOCAL_KEY);   // 2026-12-17 (scale): a pending idle cache write lands first
  try { const s = localStorage.getItem(LOCAL_KEY); if (s) {
    const parsed = JSON.parse(s);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return cleanGroupedRows(parsed);   // 2026-12-09 (H2): drop null rows
  } } catch {}
  return {};
}
// Local mode: archived items live under their own key → [{ category, item }].
const LOCAL_ARCHIVED_KEY = "erp_items_archived";
function getLocalArchived() { const v = readLocalJson(LOCAL_ARCHIVED_KEY, []); return Array.isArray(v) ? v : []; }
function setLocalArchived(list) { try { localStorage.setItem(LOCAL_ARCHIVED_KEY, JSON.stringify(list)); } catch {} }
function setLocal(grouped) {
  dropCacheWrite(LOCAL_KEY);
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(grouped)); } catch {}
}
// Local mode: is `code` held by any stored row (active, flagged archived, or
// under the archived key)? Exact match, like the database's unique index.
function localCodeTaken(grouped, code, { exceptCategory = null, exceptCode = null } = {}) {
  if (code == null || code === "") return false;
  for (const [cat, list] of Object.entries(grouped || {})) {
    for (const i of Array.isArray(list) ? list : []) {
      if (!i || i.code !== code) continue;
      if (exceptCode != null && cat === exceptCategory && i.code === exceptCode) continue;
      return true;
    }
  }
  return getLocalArchived().some((x) => x?.item?.code === code);
}

// ─── PUBLIC API ────────────────────────────────────────────────────────────

// Fetch all items grouped by category — returns same shape as today's `items` state.
export async function fetchItems() {
  const mode = isSupabaseEnabled() ? "SUPABASE" : "LOCAL";
  console.info("[items:load] start", { mode });
  if (!isSupabaseEnabled()) {
    const g = withoutArchivedItems(getLocal());   // archived rows stay stored, hidden here
    const total = Object.values(g).reduce((s, l) => s + (l?.length || 0), 0);
    console.info("[items:load] local ok", { categories: Object.keys(g).length, items: total });
    return g;
  }
  const c = getSupabase();
  if (!c) { console.warn("[items:load] client null, local fallback"); return getLocal(); }
  // Try filtered (is_active = true) first; on column-not-found, retry without filter
  let { data, error } = await fetchAllRows(() => c.from("items").select("*").eq("is_active", true).order("code", { ascending: true }).order("id", { ascending: true }), { tag: "items:load" });
  if (error && (error.code === "42703" || /column .*is_active.* does not exist/i.test(error.message || ""))) {
    console.warn("[items:load] is_active column missing (migration 008 not run) — falling back to unfiltered fetch");
    const retry = await fetchAllRows(() => c.from("items").select("*").order("code", { ascending: true }).order("id", { ascending: true }), { tag: "items:load" });
    data = retry.data; error = retry.error;
  }
  // 2026-12-07 (hunt) — the cache is the LAST successful load, older than any
  // stock movement made since. Flagged `stale` (non-enumerable) so a realtime
  // refetch that fails on weak Wi-Fi keeps the live stock instead of rolling
  // the screen back to it (same rule as machinesStore / handoverStore).
  if (error) { console.error("[items:load] supabase error", error); return markStaleMap(getLocal()); }
  const grouped = {};
  for (const row of (data || [])) {
    const item = fromRow(row);
    if (!grouped[item.category]) grouped[item.category] = [];
    grouped[item.category].push(item);
  }
  scheduleCacheWrite(LOCAL_KEY, grouped); // cache — 2026-12-17 (scale): written when idle
  const total = (data || []).length;
  console.info("[items:load] supabase ok", { categories: Object.keys(grouped).length, items: total });
  return grouped;
}

// Create a new item. Inserts initial "Opening" history row.
// Paranoid logging — every step logs unconditionally with markers so we can prove
// reachability when debugging a missing history write.
export async function createItem(category, item) {
  const traceId = Math.random().toString(36).slice(2, 8);
  console.log(`%c[items:create:${traceId}] ENTERED`, "color:#3b82f6;font-weight:bold");
  console.log(`[${traceId}] step 1 — payload received:`, { code: item.code, name: item.name, category, stock: item.stock });

  try {
    if (!isSupabaseEnabled()) {
      console.log(`[${traceId}] step 2 — Supabase OFF, local path`);
      const enriched = {
        ...item, category,
        history: [{ date: fmtDate(new Date()), event: "Opening", change: 0, qty: item.stock || 0 }],
      };
      const g = getLocal();
      // 2026-12-07 (hunt) — same rule as the database's items_code_key: one
      // row per code, archived rows included (an archived item still owns its
      // code, so Restore can never collide with a newer twin).
      if (localCodeTaken(g, item.code)) {
        console.warn(`[${traceId}] local create refused — code already used`, item.code);
        return { success: false, error: `Item code "${item.code}" is already used by another item.` };
      }
      if (!Array.isArray(g[category])) g[category] = [];
      g[category].push(enriched);
      setLocal(g);
      console.log(`[${traceId}] step 3 — local saved`);
      return { success: true, item: enriched };
    }

    console.log(`[${traceId}] step 2 — Supabase ON`);
    const c = getSupabase();
    if (!c) { console.error(`[${traceId}] step 2.5 — NO CLIENT, abort`); return { success: false, error: "Supabase not configured" }; }
    console.log(`[${traceId}] step 3 — client OK`);

    const baseRow = toRow(item, category);
    // Optional columns from later migrations (016 = media, 018 = gst_rate,
    // 020 = default_purchase_rate via toRow, 026 = critical-item). Sent on
    // the first attempt; stripped on retry when the columns don't exist yet
    // so item creation never breaks before migrations are applied.
    const fullRow = {
      ...baseRow,
      photo:       item.photo       || null,
      design_file: item.designFile  || null,
      design_name: item.designName  || null,
      gst_rate:    item.gstRate != null ? Number(item.gstRate) : null,
      is_critical:        !!item.isCritical,
      outward_input_type: item.isCritical && (item.outwardInputType === "checkbox" || item.outwardInputType === "serial")
        ? item.outwardInputType
        : null,
      // 037 — per-item check points. Stripped by the retry below on pre-037 schemas.
      check_points:       Array.isArray(item.checkPoints) ? item.checkPoints : [],
    };
    // Strip 020 from baseRow for the retry path; if 020 column is missing the
    // first insert will fail with isMissingColumnError and retry without media,
    // but baseRow itself still has default_purchase_rate. So we also strip it
    // off the fallback baseRow before retry.
    const baseRowWithoutOptional = { ...baseRow };
    delete baseRowWithoutOptional.default_purchase_rate;
    console.log(`[${traceId}] step 4 — items.insert payload:`, fullRow);

    // Track whether the schema-tolerant retry fired with user-supplied media so the
    // caller can surface a visible warning (silent drop caused the persistence bug).
    const userProvidedMedia = !!(item.photo || item.designFile);
    let mediaStripped = false;
    let insertData, insertError;
    try {
      let resp = await c.from("items").insert(fullRow).select().single();
      // Tier 1 — only check_points (037) is missing. Strip JUST that column and
      // keep media / gst_rate / is_critical. Collapsing straight to the bare row
      // here would silently drop the critical-item flag on every insert for any
      // database that has 016/018/026 but not yet 037.
      if (resp.error && isMissingColumnError(resp.error)) {
        console.warn(`[${traceId}] step 4.5a — check_points missing (run migration 037) — retrying without it`);
        const without037 = { ...fullRow };
        delete without037.check_points;
        resp = await c.from("items").insert(without037).select().single();
      }
      // Tier 2 — an older optional column is missing too; fall back to the bare row.
      if (resp.error && isMissingColumnError(resp.error)) {
        console.warn(`[${traceId}] step 4.5b — optional columns missing (run migrations 016 / 018 / 020 / 026) — retrying bare`);
        mediaStripped = userProvidedMedia;
        resp = await c.from("items").insert(baseRowWithoutOptional).select().single();
      }
      insertData = resp.data; insertError = resp.error;
      console.log(`[${traceId}] step 5 — items.insert response:`, { data: insertData, error: insertError, status: resp.status, statusText: resp.statusText });
    } catch (thrown) {
      console.error(`[${traceId}] step 5 — items.insert THREW:`, thrown);
      return { success: false, error: `items.insert threw: ${thrown?.message || thrown}` };
    }

    if (insertError) {
      console.error(`[${traceId}] step 6 — items.insert FAILED, aborting before addItemHistory:`, insertError);
      return { success: false, error: insertError.message };
    }
    if (!insertData) {
      console.error(`[${traceId}] step 6 — items.insert returned no data (data is null/undefined)`);
      return { success: false, error: "items.insert returned no row" };
    }
    if (!insertData.id) {
      console.error(`[${traceId}] step 6 — items.insert returned row WITHOUT id:`, insertData);
      // Continue anyway — addItemHistory accepts null item_id (in new schema; legacy will fail)
    }

    console.log(`%c[${traceId}] step 7 — items.insert OK, item.id =`, "color:#22c55e", insertData.id);
    const newItem = fromRow(insertData);
    console.log(`[${traceId}] step 8 — mapped newItem:`, newItem);

    const historyPayload = {
      item_code:       newItem.code,
      item_name:       newItem.name,
      category:        newItem.category,
      event_type:      "Opening",
      quantity_change: 0,
      stock_before:    0,
      stock_after:     newItem.stock,
      notes:           "Item created",
    };
    console.log(`%c[${traceId}] step 9 — ABOUT TO CALL addItemHistory(${newItem.id}, payload):`, "color:#f59e0b;font-weight:bold", historyPayload);

    let histRes;
    try {
      histRes = await addItemHistory(newItem.id, historyPayload);
      console.log(`%c[${traceId}] step 10 — addItemHistory RETURNED:`, "color:#22c55e;font-weight:bold", histRes);
    } catch (thrown) {
      console.error(`%c[${traceId}] step 10 — addItemHistory THREW:`, "color:#ef4444;font-weight:bold", thrown);
      histRes = { success: false, error: `addItemHistory threw: ${thrown?.message || thrown}`, threw: true };
    }

    newItem.history = [{ date: fmtDate(new Date()), event: "Opening", change: 0, qty: newItem.stock }];
    console.log(`%c[items:create:${traceId}] DONE`, "color:#3b82f6;font-weight:bold", { itemId: newItem.id, historyOk: histRes?.success, schema: histRes?.schema, mediaStripped });
    return { success: true, item: newItem, mediaStripped };
  } catch (outerErr) {
    console.error(`%c[items:create:${traceId}] OUTER EXCEPTION — function aborted before completion`, "color:#ef4444;font-weight:bold", outerErr);
    return { success: false, error: `createItem threw: ${outerErr?.message || outerErr}` };
  }
}

// Update an item by original code (handles code/category changes).
//
// Duplicate-key fix (Phase 3): the UPDATE is targeted by primary-key id whenever it's
// available, NOT by code, so PostgreSQL never has to re-evaluate the items_code_key
// uniqueness against the row we're updating. Additionally, `code` is omitted from the
// payload when unchanged — this is the minimum write that yields the same result and
// removes a whole class of "spurious duplicate" failures observed when production had
// a stale row with the same code (e.g. soft-deleted item that still occupies the
// unique slot). When code IS changing, we pre-check that no OTHER row owns that code
// and surface a clean error before the DB write.
export async function updateItem(originalCode, originalCategory, updatedItem, newCategory) {
  console.info("[items:update] start", { originalCode, newCode: updatedItem.code, newCategory, id: updatedItem.id });
  if (!isSupabaseEnabled()) {
    const g = getLocal();
    // 2026-12-07 (hunt) — read the stored row BEFORE removing it. It used to be
    // looked up after the filter, so it was always undefined and a local edit
    // without item.history wiped the item's history.
    const existing = (Array.isArray(g[originalCategory]) ? g[originalCategory] : []).find((i) => i && i.code === originalCode);
    // Same unique-code rule as the database (and the Supabase path below).
    if (updatedItem.code && updatedItem.code !== originalCode
        && localCodeTaken(g, updatedItem.code, { exceptCategory: originalCategory, exceptCode: originalCode })) {
      return { success: false, error: `Item code "${updatedItem.code}" is already used by another item.` };
    }
    // Remove from original category
    if (Array.isArray(g[originalCategory])) g[originalCategory] = g[originalCategory].filter((i) => i.code !== originalCode);
    // Insert into new category, preserving history
    const targetCat = newCategory || originalCategory;
    if (!Array.isArray(g[targetCat])) g[targetCat] = [];
    // Owner rule 39: editing never changes stock. Stock / status / trend are
    // engine-managed, exactly as the Supabase path's metadata-only UPDATE.
    const engine = {};
    for (const k of ["stock", "status", "trend"]) if (existing && existing[k] !== undefined) engine[k] = existing[k];
    const saved = { ...updatedItem, ...engine, history: updatedItem.history || existing?.history || [] };
    g[targetCat].push(saved);
    setLocal(g);
    console.info("[items:update] local ok");
    return { success: true, item: existing ? saved : updatedItem };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };

  const codeChanged = updatedItem.code && updatedItem.code !== originalCode;

  // Pre-check uniqueness ONLY when the code is actually changing — and ONLY against
  // OTHER rows (not self). Surfaces a clear message before the constraint fires.
  if (codeChanged) {
    const probe = await c.from("items").select("id, code").eq("code", updatedItem.code).maybeSingle();
    if (probe.data && probe.data.id !== updatedItem.id) {
      console.warn("[items:update] code conflict — another item already has this code", probe.data);
      return { success: false, error: `Item code "${updatedItem.code}" is already used by another item.` };
    }
  }

  // METADATA-ONLY update. stock / status / trend / reserved_stock / available_stock are
  // engine-managed — they may ONLY change via record_stock_movement. Editing an item never
  // mutates physical stock; a stock correction goes through handleInventoryCorrection → RPC.
  const baseRow = {
    name:               updatedItem.name,
    category:           (newCategory || originalCategory) || updatedItem.category,
    unit:               updatedItem.unit         || null,
    min_stock:          Number(updatedItem.min)  || 0,
    max_stock:          updatedItem.max != null  ? Number(updatedItem.max) : null,
    location:           updatedItem.location          || null,
    last_purchase_rate: updatedItem.lastPurchaseRate  || null,
    vendor_links:       updatedItem.vendorLinks  || [],
    // Migration 020 — operator-set fallback rate.
    default_purchase_rate: updatedItem.defaultPurchaseRate != null ? Number(updatedItem.defaultPurchaseRate) : null,
  };
  // Only include `code` in the write when it's actually changing. Updating a column to
  // its current value is a no-op that PostgreSQL still validates against the unique
  // index — omitting it removes one whole failure mode.
  if (codeChanged) baseRow.code = updatedItem.code;

  // Optional media + GST + critical columns (migrations 016 + 018 + 026). Retry
  // without them on schema miss. baseRow stays the pre-016/018/026 shape so a
  // single fallback works for any missing migration.
  const fullRow = {
    ...baseRow,
    photo:       updatedItem.photo       || null,
    design_file: updatedItem.designFile  || null,
    design_name: updatedItem.designName  || null,
    gst_rate:    updatedItem.gstRate != null ? Number(updatedItem.gstRate) : null,
    is_critical:        !!updatedItem.isCritical,
    outward_input_type: updatedItem.isCritical && (updatedItem.outwardInputType === "checkbox" || updatedItem.outwardInputType === "serial")
      ? updatedItem.outwardInputType
      : null,
    // 037 — per-item check points. Stripped by the retry below on pre-037 schemas.
    check_points:       Array.isArray(updatedItem.checkPoints) ? updatedItem.checkPoints : [],
  };
  // Track whether the schema-tolerant retry actually fired AND the user had supplied
  // media (so we can surface a visible warning — silent drop is what caused the
  // "uploads succeed then disappear" bug).
  const userProvidedMedia = !!(updatedItem.photo || updatedItem.designFile);
  let mediaStripped = false;

  // Prefer id-based WHERE when available (unambiguous row targeting). Fall back to
  // code-based for older code paths that don't carry id (e.g. localStorage-only state).
  const useId = !!updatedItem.id;
  const buildQuery = (payload) => {
    let q = c.from("items").update(payload);
    q = useId ? q.eq("id", updatedItem.id) : q.eq("code", originalCode);
    return q.select().single();
  };

  let resp = await buildQuery(fullRow);
  // Tier 1 — only check_points (037) is missing. Strip JUST that column so an
  // edit on a 016/018/026 database does not silently wipe is_critical, gst_rate
  // or the item's media by collapsing to baseRow.
  if (resp.error && isMissingColumnError(resp.error)) {
    console.warn("[items:update] check_points missing (run migration 037) — retrying without it");
    const without037 = { ...fullRow };
    delete without037.check_points;
    resp = await buildQuery(without037);
  }
  // Tier 2 — an older optional column is missing too; fall back to the bare row.
  if (resp.error && isMissingColumnError(resp.error)) {
    console.warn("[items:update] media/gst/critical columns missing (run migrations 016 / 018 / 026) — retrying bare");
    mediaStripped = userProvidedMedia;
    resp = await buildQuery(baseRow);
  }
  const { data, error } = resp;
  if (error) {
    // Friendlier message if the unique constraint did fire (race with another tab, etc.)
    if (error.code === "23505" || /duplicate key.*items_code_key/i.test(error.message || "")) {
      console.error("[items:update] code conflict at DB", error);
      return { success: false, error: `Item code "${updatedItem.code}" is already used by another item.` };
    }
    // 2026-12-07 (hunt) — .single() on an UPDATE that matched no row (gone, or
    // RLS items_update refused: no inventory.edit / inventory.adjust) answers
    // PGRST116 "Cannot coerce the result to a single JSON object". Still a
    // failure; now it says why, in the same words as the other stores.
    if (error.code === "PGRST116") {
      console.error("[items:update] matched no rows", { originalCode, id: updatedItem.id });
      return { success: false, error: `Item ${originalCode} was not updated — no such row, or it is not visible to this user`, noRows: true };
    }
    console.error("[items:update] supabase failed", error);
    return { success: false, error: error.message };
  }
  const updated = fromRow(data);
  console.info("[items:update] supabase ok", { id: updated.id, mediaStripped });
  return { success: true, item: updated, mediaStripped };
}

// Delete an item by code.
//
// Owner rule (2026-11-05): an item is never deleted. "Archive" is the soft
// delete of migration 008 (is_active=false, deactivated_at, deactivated_by):
// the row, its rates and its item_history stay; normal lists load only
// is_active=true; restoreItem brings it back. The old last-resort hard DELETE
// fallback is gone — the database refuses DELETE on items (migration 070).
// deleteItem is kept as a name (regression inventory) and archives.
export async function deleteItem(category, code) {
  console.info("[items:archive] start", { code, category });
  if (!isSupabaseEnabled()) {
    // Local mode: the App persists its visible `items` state over erp_items,
    // so the archived row is MOVED to its own key (never dropped).
    const g = getLocal();
    const row = (Array.isArray(g[category]) ? g[category] : []).find((i) => i && i.code === code);
    if (!row) return { success: false, error: `Item ${code} not found` };
    g[category] = g[category].filter((i) => i.code !== code);
    setLocal(g);
    setLocalArchived([...getLocalArchived().filter((x) => x.item?.code !== code), { category, item: archiveItemRow(row) }]);
    console.info("[items:archive] local ok");
    return { success: true, mode: "archived" };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };

  // Fetch item details for audit history BEFORE we touch the row.
  const { data: cur } = await c.from("items").select("id, code, name, category, stock").eq("code", code).maybeSingle();

  let resp = await c.from("items").update({
    is_active:      false,
    deactivated_at: new Date().toISOString(),
    deactivated_by: _currentUserCtx?.id || null,
  }).eq("code", code).select("id");
  let mode = "soft-full";
  if (resp.error && isMissingColumnError(resp.error)) {
    console.warn("[items:archive] deactivated_at/deactivated_by missing — retrying with is_active only");
    resp = await c.from("items").update({ is_active: false }).eq("code", code).select("id");
    mode = "soft-min";
  }
  if (resp.error) {
    console.error("[items:archive] supabase failed", { mode, error: resp.error });
    return { success: false, error: isMissingColumnError(resp.error) ? "Items cannot be archived on this database yet (run migration 008)." : resp.error.message };
  }
  if (!Array.isArray(resp.data) || resp.data.length === 0) {
    return { success: false, error: `Item ${code} was not archived — no such row, or it is not visible to this user`, noRows: true };
  }

  if (cur) {
    try {
      await addItemHistory(cur.id, {
        item_code: cur.code, item_name: cur.name, category: cur.category,
        event_type: "Deactivated", quantity_change: 0,
        stock_before: Number(cur.stock) || 0, stock_after: Number(cur.stock) || 0,
        notes: "Item archived",
      });
    } catch (e) {
      console.warn("[items:archive] history write failed (non-fatal)", e);
    }
  }

  console.info("[items:archive] supabase ok", { mode });
  return { success: true, mode };
}

// Archived items for the "Archived (N)" section → [{ category, item }].
export async function fetchArchivedItems() {
  if (!isSupabaseEnabled()) return [...getLocalArchived(), ...archivedItemsFromGrouped(getLocal())];
  const c = getSupabase();
  if (!c) return [];
  const { data, error } = await fetchAllRows(() => c.from("items").select("*").eq("is_active", false).order("code", { ascending: true }).order("id", { ascending: true }), { tag: "items:archived" });
  if (error) { console.warn("[items:archived] load failed", error); return []; }
  return (data || []).map((r) => { const item = fromRow(r); return { category: item.category, item }; });
}

// Restore an archived item (is_active=true). Returns { success, item }.
export async function restoreItem(category, code) {
  console.info("[items:restore] start", { code, category });
  if (!isSupabaseEnabled()) {
    const arch = getLocalArchived();
    const hit = arch.find((x) => x.item?.code === code);
    const g = getLocal();
    let restored = null;
    if (hit) {
      // 2026-12-07 (hunt) — an ACTIVE item that took this code while the old
      // one was archived used to be silently replaced (filtered out) here, so
      // Restore made a live item vanish. Refuse instead; nothing is moved.
      const twin = Object.values(g).some((list) => (Array.isArray(list) ? list : []).some((i) => i && i.code === code && !isItemArchived(i)));
      if (twin) return { success: false, error: `Item ${code} cannot be restored — another active item already uses this code` };
      restored = restoreItemRow(hit.item);
      const cat = hit.category || category;
      g[cat] = [...(Array.isArray(g[cat]) ? g[cat] : []).filter((i) => i.code !== code), restored];
      setLocalArchived(arch.filter((x) => x !== hit));
    } else if (Array.isArray(g[category])) {
      g[category] = g[category].map((i) => { if (i.code !== code) return i; restored = restoreItemRow(i); return restored; });
    }
    if (!restored) return { success: false, error: `Item ${code} not found` };
    setLocal(g);
    return { success: true, item: restored };
  }
  const c = getSupabase();
  if (!c) return { success: false, error: "Supabase not configured" };
  let resp = await c.from("items").update({ is_active: true, deactivated_at: null, deactivated_by: null }).eq("code", code).select("*");
  if (resp.error && isMissingColumnError(resp.error)) resp = await c.from("items").update({ is_active: true }).eq("code", code).select("*");
  if (resp.error) { console.error("[items:restore] failed", resp.error); return { success: false, error: resp.error.message }; }
  if (!Array.isArray(resp.data) || resp.data.length === 0) return { success: false, error: `Item ${code} was not restored — no such row, or it is not visible to this user`, noRows: true };
  const item = fromRow(resp.data[0]);
  try {
    await addItemHistory(resp.data[0].id, {
      item_code: item.code, item_name: item.name, category: item.category,
      event_type: "Reactivated", quantity_change: 0,
      stock_before: Number(item.stock) || 0, stock_after: Number(item.stock) || 0,
      notes: "Item restored from archive",
    });
  } catch (e) { console.warn("[items:restore] history write failed (non-fatal)", e); }
  console.info("[items:restore] ok");
  return { success: true, item };
}

// Capture current user context for history denormalization
let _currentUserCtx = null;
export function setItemHistoryUserCtx(userId, userName) {
  _currentUserCtx = userId ? { id: userId, name: userName || "Unknown" } : null;
}

// 2026-12-07 (data-safety C-2 / C-8) — the item's stock as the database holds it NOW
// (items.code is UNIQUE). Guards call it right before a stock decision, because the
// screen's stock can be behind another device. { ok: true, stock } or { ok: false, error }.
// Local mode: { ok: true, stock: null } — one device, the screen is the record.
export async function fetchItemStock(code) {
  if (!isSupabaseEnabled()) return { ok: true, stock: null };
  const c = getSupabase(); if (!c) return { ok: false, error: "no database connection" };
  try {
    const { data, error } = await c.from("items").select("stock").eq("code", code).maybeSingle();
    if (error) { console.warn("[items:stockNow] failed", error.message); return { ok: false, error: error.message }; }
    if (!data) return { ok: false, error: `item ${code} not found` };
    const stock = Number(data.stock);
    if (!Number.isFinite(stock)) return { ok: false, error: `item ${code} has no readable stock` };
    return { ok: true, stock };
  } catch (e) { console.warn("[items:stockNow] threw", e); return { ok: false, error: (e && e.message) || String(e) }; }
}

// Update stock atomically via the record_stock_movement RPC (the canonical engine).
// The RPC locks the row, blocks negative stock, updates items, and inserts BOTH
// stock_movements AND item_history in one transaction.
// `delta` is the SIGNED change. `eventType` is a legacy free-text label that we map
// to a canonical movement_type. Returns { success, newStock, newStatus, historyEntry }.
export async function updateStockAndHistory(category, code, delta, eventType, opts = {}) {
  console.info("[items:stock] start", { code, delta, eventType, ref: opts.referenceNumber });
  if (!isSupabaseEnabled()) {
    return { success: true, localOnly: true };
  }
  const movementType = opts.movementType || inferMovementType(eventType, delta);
  const res = await recordMovement(code, movementType, Number(delta), {
    referenceType: opts.referenceType || (eventType ? String(eventType).split(":")[0].trim() : null),
    referenceId:   opts.referenceNumber || opts.referenceId || null,
    notes:         opts.notes || eventType || null,
  });
  if (!res.success) {
    console.error("[items:stock] RPC failed", res.error);
    return { success: false, error: res.error };
  }
  return {
    success:   true,
    newStock:  res.after_stock,
    newStatus: res.status,
    available: res.available_stock,
    historyEntry: { date: fmtDate(new Date()), event: eventType || movementType, change: Number(delta), qty: res.after_stock },
  };
}

// Insert a single item_history row. Use for any stock-affecting action.
// Schema-tolerant: tries new 008-schema first, falls back to legacy 002-schema on ANY
// shape-related error. Fully verbose — every step is logged so you can copy-paste
// console output to debug write failures.
export async function addItemHistory(itemId, payload) {
  // Unconditional marker — proves entry regardless of console group expansion
  console.log("%c⚡ addItemHistory CALLED", "color:#a855f7;font-weight:bold", { itemId, eventType: payload?.event_type || payload?.event, callerStack: new Error().stack?.split("\n").slice(1, 4).join(" ← ") });
  console.group("[item_history:create] ENTERED");
  const eventType = payload.event_type || payload.event || "Event";
  const qtyChange = payload.quantity_change != null ? payload.quantity_change : (payload.change != null ? payload.change : 0);
  const stockAfter = payload.stock_after != null ? payload.stock_after : (payload.qty_after != null ? payload.qty_after : 0);
  console.info("payload received:", { itemId, eventType, qtyChange, stockAfter, full: payload });
  console.info("user ctx:", _currentUserCtx);
  if (!isSupabaseEnabled()) { console.info("Supabase mode OFF — no-op"); console.groupEnd(); return { success: true }; }
  const c = getSupabase();
  if (!c) { console.error("[item_history:error] no client"); console.groupEnd(); return { success: false, error: "Supabase not configured" }; }

  // ── Attempt 1: NEW schema (migration 008) ──────────────────────────────────
  const newRow = {
    item_id:          itemId || null,
    item_code:        payload.item_code || null,
    item_name:        payload.item_name || null,
    category:         payload.category || null,
    event_type:       eventType,
    quantity_change:  qtyChange,
    stock_before:     payload.stock_before != null ? payload.stock_before : null,
    stock_after:      stockAfter,
    reference_number: payload.reference_number || null,
    notes:            payload.notes || null,
    created_by:       _currentUserCtx?.id || null,
    created_by_name:  _currentUserCtx?.name || null,
  };
  console.info("ATTEMPT 1 — NEW schema insert payload:", newRow);
  const resp1 = await c.from("item_history").insert(newRow);
  console.info("ATTEMPT 1 — Supabase response:", { error: resp1.error, status: resp1.status, statusText: resp1.statusText, data: resp1.data });
  if (!resp1.error) {
    console.info("✅ item_history insert OK (new schema)");
    console.groupEnd();
    return { success: true, schema: "new" };
  }

  // ── Attempt 2: fall back to LEGACY schema (migration 002 only — 008 not run) ─
  // Trigger on ANY shape-related error: undefined-column, not-null-violation, OR
  // generic-error-message-mentioning-column. Also retry on PGRST204 (column not found in schema cache).
  const e = resp1.error;
  const looksLikeShapeError =
    e.code === "42703" ||
    e.code === "23502" ||
    e.code === "PGRST204" ||
    /column .* does not exist|could not find the .* column|null value in column .* violates not-null|schema cache/i.test(e.message || "") ||
    /column .* does not exist|null value in column/i.test(e.details || "") ||
    /column .* does not exist|null value in column/i.test(e.hint || "");
  console.warn("ATTEMPT 1 FAILED — error analysis:", {
    code: e.code, message: e.message, details: e.details, hint: e.hint,
    willRetryLegacy: looksLikeShapeError,
  });

  if (looksLikeShapeError) {
    console.warn("→ Retrying with LEGACY schema (run migration 008 to upgrade)");
    const legacyRow = {
      item_id:    itemId || null,
      item_code:  payload.item_code || null,
      event_date: payload.event_date || localIsoDate(),
      event:      eventType,
      change:     qtyChange,
      qty_after:  stockAfter,
    };
    console.info("ATTEMPT 2 — LEGACY schema insert payload:", legacyRow);
    const resp2 = await c.from("item_history").insert(legacyRow);
    console.info("ATTEMPT 2 — Supabase response:", { error: resp2.error, status: resp2.status, statusText: resp2.statusText, data: resp2.data });
    if (!resp2.error) {
      console.info("✅ item_history insert OK (legacy schema)");
      console.groupEnd();
      return { success: true, schema: "legacy" };
    }
    console.error("❌ BOTH ATTEMPTS FAILED — legacy retry error:", { code: resp2.error.code, message: resp2.error.message, details: resp2.error.details, hint: resp2.error.hint });
    console.groupEnd();
    return { success: false, error: resp2.error.message, attempt1Error: e, attempt2Error: resp2.error };
  }

  console.error("❌ Non-shape error — no retry. Error:", e);
  console.groupEnd();
  return { success: false, error: e.message, errorObject: e };
}

// ─── Console diagnostic probe ──────────────────────────────────────────────
// Run from browser console: await window.__debugItemHistory()
// Tests the full chain: env check, client init, items SELECT, item_history INSERT,
// item_history SELECT. Pinpoints exact failure step.
export async function debugItemHistory() {
  console.group("🔍 __debugItemHistory");
  console.info("1. Env check:", { isSupabaseEnabled: isSupabaseEnabled() });
  if (!isSupabaseEnabled()) { console.error("Supabase disabled — set VITE_USE_SUPABASE=true"); console.groupEnd(); return { ok: false, step: "env" }; }
  const c = getSupabase();
  console.info("2. Client:", c ? "OK" : "NULL");
  if (!c) { console.groupEnd(); return { ok: false, step: "client" }; }

  console.info("3. Auth check:");
  const { data: authUser } = await c.auth.getUser();
  console.info("   auth.uid():", authUser?.user?.id);

  console.info("4. is_active_user() check (via probe profile fetch):");
  const { data: prof, error: profErr } = await c.from("users").select("id, status, role_key, full_name").eq("id", authUser?.user?.id).maybeSingle();
  console.info("   profile:", { prof, profErr });
  if (!prof || prof.status !== "active") console.error("   ⚠️ No active profile row → RLS will reject writes");

  console.info("5. Sample item from items table:");
  const { data: oneItem, error: itemErr } = await c.from("items").select("id, code, name, category, stock").limit(1).maybeSingle();
  console.info("   sample:", { oneItem, itemErr });
  if (!oneItem) { console.error("   No items found — create one first"); console.groupEnd(); return { ok: false, step: "no-items" }; }

  console.info("6. Probe item_history INSERT:");
  const result = await addItemHistory(oneItem.id, {
    item_code: oneItem.code,
    item_name: oneItem.name,
    category:  oneItem.category,
    event_type: "DebugProbe",
    quantity_change: 0,
    stock_before: oneItem.stock,
    stock_after:  oneItem.stock,
    notes: `Probe at ${new Date().toISOString()}`,
  });
  console.info("   addItemHistory result:", result);

  console.info("7. SELECT item_history to verify visibility:");
  const { data: histRows, error: histErr } = await c.from("item_history").select("*").order("created_at", { ascending: false }).limit(5);
  console.info("   latest 5 rows:", { count: histRows?.length, rows: histRows, error: histErr });

  console.groupEnd();
  return { ok: result.success, result, sampleItem: oneItem, latestRows: histRows };
}

if (typeof window !== "undefined" && !IS_PROD) {  // debug probe — dev/staging only
  window.__debugItemHistory = debugItemHistory;
}

// Fetch history rows for an item (for the detail drawer / audit drill-down).
export async function fetchItemHistory(itemId, { limit = 200 } = {}) {
  console.info("[item_history:fetch] start", { itemId });
  if (!isSupabaseEnabled() || !itemId) return [];
  const c = getSupabase();
  if (!c) return [];
  const { data, error } = await c.from("item_history")
    .select("*")
    .eq("item_id", itemId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) { console.error("[item_history:error] fetch failed", error); return []; }
  console.info("[item_history:fetch] supabase ok", { count: (data || []).length });
  return (data || []).map(historyFromRow);
}

// ─── One-time migration utility ──────────────────────────────────────────────
// Reads all items from localStorage and inserts into Supabase. Idempotent on code
// (UNIQUE constraint will reject duplicates). Inserts an "Opening" history row
// for each successfully-inserted item.
//
// Call from browser console: window.__migrateLocalItemsToSupabase()
export async function migrateLocalItemsToSupabase() {
  console.info("[items:migrate] start");
  if (!isSupabaseEnabled()) { console.warn("[items:migrate] Supabase mode is off — nothing to do"); return; }
  const c = getSupabase();
  if (!c) { console.error("[items:migrate] no client"); return; }
  const grouped = getLocal();
  const results = { inserted: 0, skipped: 0, failed: 0, errors: [] };
  for (const [cat, list] of Object.entries(grouped)) {
    for (const item of (list || [])) {
      try {
        const row = toRow(item, cat);
        const { data, error } = await c.from("items").insert(row).select().single();
        if (error) {
          if (error.code === "23505") { results.skipped++; }   // unique violation (already exists)
          else { results.failed++; results.errors.push({ code: item.code, error: error.message }); }
        } else {
          results.inserted++;
          await addItemHistory(data.id, {
            item_code: data.code, item_name: data.name, category: data.category,
            event_type: "Opening", quantity_change: 0,
            stock_before: 0, stock_after: data.stock,
            notes: "Initial migration from localStorage",
          });
        }
      } catch (err) {
        results.failed++;
        results.errors.push({ code: item.code, error: err.message });
      }
    }
  }
  console.info("[items:migrate] done", results);
  return results;
}

if (typeof window !== "undefined" && !IS_PROD) {  // debug helpers — dev/staging only
  window.__migrateLocalItemsToSupabase = migrateLocalItemsToSupabase;
}

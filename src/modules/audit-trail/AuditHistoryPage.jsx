import React, { useMemo, useState } from "react";
import "./audit-trail.css";
import "./flow-audit.css";
import { LeadIcon } from "../../shared/components/LeadIcon.jsx";
import { PageHeader } from "../../shared/components/PageHeader.jsx";
import { useAuth } from "../../auth/AuthContext.jsx";
import { getAuditLog, subscribeAudit } from "../../auth/auditStore.js";
import { fetchAuditPageSafe, AUDIT_PAGE_SIZE } from "./auditFetch.js";
import { mergeAuditRows, combinePages, auditRowDate, escapeHtml, singleFlight } from "./auditMerge.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { localIsoDate } from "../../stores/localDate.js";
import { csvCell } from "../../utils/csvSafe.js"; // no spreadsheet formulas in CSV (16-owasp #9)

const MODULE_LABELS = {
  Auth: "🔐 Authentication",
  "User Mgmt": "👤 User Management",
  "Role Mgmt": "🛡️ Role Management",
  Purchase: "🛒 Purchase",
  Inventory: "📦 Inventory",
  Inward: "📥 Inward",
  Outward: "📤 Outward",
  Pending: "⏳ Pending",
  BOM: "⚙️ BOM",
  Machine: "🔧 Machine",
  Vendor: "🏭 Vendor",
  Settings: "⚙️ Settings",
};

const TYPE_META = {
  login:                 { label: "Login",                color: "#15803d" },
  login_failed:          { label: "Failed Login",         color: "#b91c1c" },
  logout:                { label: "Logout",               color: "#64748b" },
  password_change:       { label: "Password Changed",     color: "#2E50D6" },
  profile_update:        { label: "Profile Updated",      color: "#2E50D6" },
  user_create:           { label: "User Created",         color: "#15803d" },
  user_edit:             { label: "User Updated",         color: "#2E50D6" },
  user_delete:           { label: "User Deleted",         color: "#b91c1c" },
  user_disabled:         { label: "User Disabled",        color: "#b45309" },
  user_enabled:          { label: "User Enabled",         color: "#15803d" },
  user_password_reset:   { label: "Password Reset (admin)", color: "#6d28d9" },
  role_create:           { label: "Role Created",         color: "#15803d" },
  role_edit:             { label: "Role Updated",         color: "#2E50D6" },
  role_delete:           { label: "Role Deleted",         color: "#b91c1c" },
  role_reset:            { label: "Roles Reset",          color: "#64748b" },
  role_changed:          { label: "Role Changed",         color: "#6d28d9" },
  po_created:            { label: "PO Created",           color: "#2E50D6" },
  po_edited:             { label: "PO Edited",            color: "#2E50D6" },
  po_approved:           { label: "PO Approved",          color: "#15803d" },
  po_rejected:           { label: "PO Rejected",          color: "#b91c1c" },
  po_ordered:            { label: "Order Placed",         color: "#2640B0" },
  po_received:           { label: "PO Received",          color: "#047857" },
  po_short_received:     { label: "PO Short Received",    color: "#b45309" },
  po_submitted:          { label: "PO Sent for Approval", color: "#2563eb" },
  po_low_stock_drafts:   { label: "Low Stock Draft POs",  color: "#2563eb" },
  po_receive_reversed:   { label: "Receive Reversed",     color: "#b45309" },
  po_deleted:            { label: "PO Deleted",           color: "#64748b" },
  po_deleted_received:   { label: "PO Deleted (Received)",color: "#b91c1c" },
  followup_done:         { label: "Follow-Up Done",       color: "#b45309" },
  inventory_correction:  { label: "Inventory Correction", color: "#b45309" },
  inventory_add:         { label: "Item Added",           color: "#15803d" },
  inventory_edit:        { label: "Item Updated",         color: "#2E50D6" },
  inventory_delete:      { label: "Item Deleted",         color: "#b91c1c" },
  stock_adjust:          { label: "Stock Adjusted",       color: "#6d28d9" },
  inward_manual:         { label: "Manual Inward",        color: "#047857" },
  outward_bom:           { label: "BOM Issued",           color: "#b45309" },
  outward_manual:        { label: "Manual Outward",       color: "#b45309" },
  pending_fulfilled:     { label: "Pending Fulfilled",    color: "#15803d" },
  pending_cleared:       { label: "Pending Cleared",      color: "#64748b" },
  bom_updated:           { label: "BOM Updated",          color: "#b45309" },
  bom_created:           { label: "BOM Created",          color: "#15803d" },
  bom_renamed:           { label: "BOM Renamed",          color: "#6d28d9" },
  machine_created:       { label: "Machine Created",      color: "#2E50D6" },
  machine_stage:         { label: "Stage Updated",        color: "#2640B0" },
  machine_completed:     { label: "Machine Completed",    color: "#15803d" },
  production_started:    { label: "Production Started",   color: "#15803d" },
  vendor_add:            { label: "Vendor Added",         color: "#15803d" },
  vendor_edit:           { label: "Vendor Updated",       color: "#2E50D6" },
  vendor_delete:         { label: "Vendor Deleted",       color: "#b91c1c" },
  // 2026-11-05 — archive / restore (nothing is ever deleted).
  vendor_archived:       { label: "Vendor Archived",      color: "#b45309" },
  vendor_restored:       { label: "Vendor Restored",      color: "#15803d" },
  bom_archived:          { label: "BOM Archived",         color: "#b45309" },
  bom_restored:          { label: "BOM Restored",         color: "#15803d" },
  item_archived:         { label: "Item Archived",        color: "#b45309" },
  item_restored:         { label: "Item Restored",        color: "#15803d" },
  checklist_template_archived: { label: "Checklist Switched Off", color: "#b45309" },
  checklist_template_restored: { label: "Checklist Restored",     color: "#15803d" },
  data_backup_downloaded: { label: "Backup Downloaded",   color: "#2E50D6" },
  data_backup_failed:     { label: "Backup Failed",       color: "#b91c1c" },
  pending_item_fitted:    { label: "Pending Part Fitted", color: "#15803d" },
  pending_item_fit_failed: { label: "Pending Part Fit Failed", color: "#b91c1c" },
  work_day_override_set:  { label: "Work Day Changed",    color: "#6d28d9" },
};

function fmtTs(iso) {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  } catch { return iso; }
}

function shortVal(v) {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") return String(v);
  try { return JSON.stringify(v); } catch { return String(v); }
}

// The CSV file's text (pure; exported for tests/auditTrailCsvBom.test.mjs).
// 2026-12-15 (bug hunt) — starts with the UTF-8 byte-order mark, like the History & Reports and
// Settings exports, so Excel shows ₹, — and → instead of "â‚¹". Header and rows are unchanged.
export function auditCsvText(rows) {
  const cols = ["timestamp","date","user","role","module","action_type","action","reference","vendor","item_code","qty","amount","old_value","new_value"];
  const head = cols.map((c) => `"${c}"`).join(",");
  const body = rows.map((r) =>
    [
      r.ts, r.date, r.user, r.role,
      r.module, TYPE_META[r.type]?.label || r.type,
      r.action, r.ref, r.vendor, r.itemCode,
      r.qty || "", r.amount || "",
      shortVal(r.oldValue), shortVal(r.newValue),
    ].map(csvCell).join(",")
  ).join("\n");
  return "\ufeff" + head + "\n" + body;
}

function exportCSV(rows) {
  const blob = new Blob([auditCsvText(rows)], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url;
  a.download = `audit_trail_${localIsoDate()}.csv`; a.click();
  URL.revokeObjectURL(url);
}

// The .xls file's HTML (pure; exported for tests/dashAnalyticsAuditHarden.test.mjs).
// 2026-12-07 (hardening) — every cell is HTML-escaped (escapeHtml): a "<" in one row
// used to hide text, and "<!--" or "</table>" dropped all the rows after it.
export function auditExcelHtml(rows) {
  const cols = [
    { key: "ts", label: "Timestamp" }, { key: "user", label: "User" }, { key: "role", label: "Role" },
    { key: "module", label: "Module" }, { key: "typeLabel", label: "Action Type" },
    { key: "action", label: "Description" }, { key: "ref", label: "Reference" },
    { key: "vendor", label: "Vendor" }, { key: "itemCode", label: "Item Code" },
    { key: "qty", label: "Qty" }, { key: "amount", label: "Amount" },
    { key: "oldShort", label: "Old Value" }, { key: "newShort", label: "New Value" },
  ];
  const th = `style="background:#0f172a;color:#fff;padding:8px 12px;border:1px solid #1e293b;font-size:12px;text-align:left"`;
  const td = `style="padding:7px 12px;border:1px solid #e2e8f0;font-size:11px;vertical-align:top"`;
  const head = `<tr>${cols.map((c) => `<th ${th}>${escapeHtml(c.label)}</th>`).join("")}</tr>`;
  const body = rows.map((r) => {
    const enriched = { ...r, typeLabel: TYPE_META[r.type]?.label || r.type, oldShort: shortVal(r.oldValue), newShort: shortVal(r.newValue) };
    return `<tr>${cols.map((c) => `<td ${td}>${escapeHtml(enriched[c.key] ?? "")}</td>`).join("")}</tr>`;
  }).join("");
  return `<html><head><meta charset="utf-8"/></head><body><table border="1">${head}${body}</table></body></html>`;
}

function exportExcel(rows) {
  const html = auditExcelHtml(rows);
  const blob = new Blob([html], { type: "application/vnd.ms-excel;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a"); a.href = url;
  a.download = `audit_trail_${localIsoDate()}.xls`; a.click();
  URL.revokeObjectURL(url);
}

// fix/ui-a11y-hunt-17dec (owner 2026-12-17 16:40, hunt item 7): the sort headers were `<th onClick>`,
// so a keyboard or screen-reader user could not sort, and `Th` was a new component on every render
// (React remounted every header each time). Now: defined once, a real <button> inside the <th>
// (Tab + Enter / Space), and aria-sort on the <th> says which column sorts and which way.
// Same look: the button inherits the header's text style (font, case, spacing, colour) from the <th>. Guarded by tests/e2e/a11y-floor.mjs.
export function SortTh({ col, children, w, sortBy, sortDir, onSort }) {
  const on = sortBy === col;
  return (
    <th aria-sort={on ? (sortDir === "asc" ? "ascending" : "descending") : "none"} data-sort-th={col}
        className="px-0 py-0 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wide"
        style={{ width: w }}>
      <button type="button" onClick={() => onSort(col)}
        className="w-full px-3 py-2.5 flex items-center gap-1 text-left cursor-pointer hover:text-slate-900 transition-colors select-none"
        style={{ font: "inherit", color: "inherit", letterSpacing: "inherit", textTransform: "inherit" }}>
        {children}
        {on && <span className="text-slate-500" aria-hidden="true">{sortDir === "asc" ? "▲" : "▼"}</span>}
      </button>
    </th>
  );
}

// Flow redesign: one steady poster colour per person (identity only), from the name.
const posterIndex = (name) => { let h = 0; for (const ch of String(name || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0; return h % 8; };

export default function AuditHistoryPage() {
  const { users, roles } = useAuth();
  const [logs, setLogs]   = useState(() => getAuditLog());
  const live = isSupabaseEnabled();
  // Supabase mode: DB rows read so far (newest page + any "Load older" pages).
  const remoteRef = React.useRef(null);
  const [hasOlder, setHasOlder]       = useState(false);
  // Mirror of hasOlder for the merge inside async pulls (no stale closure).
  const hasOlderRef = React.useRef(false);
  const mergeLive = (remote, local) => mergeAuditRows(remote, local, { complete: !hasOlderRef.current });
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [olderError, setOlderError]   = useState("");
  // Local mode: the local log is the whole record; follow it live.
  React.useEffect(() => {
    if (live) return undefined;
    return subscribeAudit((next) => setLogs(next));
  }, [live]);
  // Supabase mode: pull the canonical multi-user log on mount + after each local write.
  // 2026-12-06 — merge = DB rows + only the local rows newer than the newest DB row
  // that are not in the DB yet (type + ref + action within ±2 min). The old key
  // (ts + type + ref + userId) never matched, so every action showed twice.
  React.useEffect(() => {
    if (!live) return undefined;
    let cancelled = false;
    // singleFlight: a burst of local writes → one read now + one after it (2026-12-07).
    const pull = singleFlight(async () => {
      const newest = await fetchAuditPageSafe({ limit: AUDIT_PAGE_SIZE, offset: 0 });
      if (cancelled || !newest) return;
      const prev = remoteRef.current;
      const remote = prev ? combinePages(newest, prev) : newest;
      if (!prev) { hasOlderRef.current = newest.length === AUDIT_PAGE_SIZE; setHasOlder(hasOlderRef.current); }
      remoteRef.current = remote;
      setLogs(mergeLive(remote, getAuditLog()));
    });
    pull();
    // 2026-12-07 — follow the local log at once (as before #406): your own new
    // action shows immediately, even when the DB read below fails.
    const unsub = subscribeAudit((next) => {
      if (cancelled) return;
      setLogs(mergeLive(remoteRef.current || [], next));
      pull();
    });
    return () => { cancelled = true; unsub(); };
  }, [live]);

  // "Load older" — next page from the server (.range), appended below.
  const loadOlder = async () => {
    if (loadingOlder) return;
    setLoadingOlder(true); setOlderError("");
    const have = remoteRef.current || [];
    const chunk = await fetchAuditPageSafe({ limit: AUDIT_PAGE_SIZE, offset: have.length });
    setLoadingOlder(false);
    if (!chunk) { setOlderError("Could not load older entries. Try again."); return; }
    // 2026-12-07 (hardening) — join with the rows read SO FAR, not the copy taken before
    // the await: a newest-page read that finished meanwhile is kept, not overwritten.
    const remote = combinePages(remoteRef.current || have, chunk);
    remoteRef.current = remote;
    hasOlderRef.current = chunk.length === AUDIT_PAGE_SIZE;
    setHasOlder(hasOlderRef.current);
    setLogs(mergeLive(remote, getAuditLog()));
  };
  const remoteCount = live ? (remoteRef.current || []).length : 0;

  const [search,        setSearch]        = useState("");
  const [dateFrom,      setDateFrom]      = useState("");
  const [dateTo,        setDateTo]        = useState("");
  const [userFilter,    setUserFilter]    = useState("");
  const [moduleFilter,  setModuleFilter]  = useState("");
  const [typeFilter,    setTypeFilter]    = useState("");
  const [poFilter,      setPoFilter]      = useState("");
  const [vendorFilter,  setVendorFilter]  = useState("");
  const [sortBy,        setSortBy]        = useState("ts");
  const [sortDir,       setSortDir]       = useState("desc");
  const [page,          setPage]          = useState(0);
  const [pageSize,      setPageSize]      = useState(25);
  const [expanded,      setExpanded]      = useState(null);

  const resetFilters = () => {
    setSearch(""); setDateFrom(""); setDateTo("");
    setUserFilter(""); setModuleFilter(""); setTypeFilter("");
    setPoFilter(""); setVendorFilter(""); setPage(0);
  };

  const allModules = useMemo(() => Array.from(new Set(logs.map((l) => l.module).filter(Boolean))).sort(), [logs]);
  const allTypes   = useMemo(() => Array.from(new Set(logs.map((l) => l.type).filter(Boolean))).sort(), [logs]);
  const allUsers   = useMemo(() => Array.from(new Set(logs.map((l) => l.user).filter(Boolean))).sort(), [logs]);
  const allVendors = useMemo(() => Array.from(new Set(logs.map((l) => l.vendor).filter(Boolean))).sort(), [logs]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (dateFrom || dateTo) {
        const iso = auditRowDate(l.ts);   // IST calendar date, not the UTC one
        if (dateFrom && iso < dateFrom) return false;
        if (dateTo   && iso > dateTo)   return false;
      }
      if (userFilter   && l.user   !== userFilter)   return false;
      if (moduleFilter && l.module !== moduleFilter) return false;
      if (typeFilter   && l.type   !== typeFilter)   return false;
      if (vendorFilter && l.vendor !== vendorFilter) return false;
      if (poFilter) {
        const ref = String(l.ref || "");
        if (!ref.toLowerCase().includes(poFilter.toLowerCase())) return false;
      }
      if (q) {
        const blob = [
          l.action, l.ref, l.vendor, l.itemCode, l.itemName,
          l.user, l.module, l.type,
          shortVal(l.oldValue), shortVal(l.newValue),
        ].join(" ").toLowerCase();
        if (!blob.includes(q)) return false;
      }
      return true;
    });
  }, [logs, search, dateFrom, dateTo, userFilter, moduleFilter, typeFilter, poFilter, vendorFilter]);

  const sorted = useMemo(() => {
    const arr = [...filtered];
    arr.sort((a, b) => {
      const va = a[sortBy], vb = b[sortBy];
      if (va === vb) return 0;
      if (va == null) return 1;
      if (vb == null) return -1;
      return (va < vb ? -1 : 1) * (sortDir === "asc" ? 1 : -1);
    });
    return arr;
  }, [filtered, sortBy, sortDir]);

  const totalPages = Math.max(1, Math.ceil(sorted.length / pageSize));
  const safePage   = Math.min(page, totalPages - 1);
  const pageRows   = sorted.slice(safePage * pageSize, safePage * pageSize + pageSize);

  const toggleSort = (col) => {
    if (sortBy === col) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else { setSortBy(col); setSortDir("desc"); }
  };

  // fix/ui-a11y-hunt-17dec: the sort header is the module-level SortTh (a real button, aria-sort).
  const thSort = { sortBy, sortDir, onSort: toggleSort };

  return (
    <div className="au-flow flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <PageHeader title="Audit Trail" subtitle={<>
        {sorted.length.toLocaleString("en-IN")} of {logs.length.toLocaleString("en-IN")} {logs.length === 1 ? "entry" : "entries"}
        {sorted.length !== logs.length && <span className="text-amber-700 ml-1">· filtered</span>}
      </>}>
          <button onClick={() => exportCSV(sorted)}
            className="au-export px-3 py-1.5 rounded-lg text-xs font-semibold text-slate-600 hover:text-slate-900 transition-all max-sm:!min-h-[44px]">
            <LeadIcon e="📥" />CSV
          </button>
          <button onClick={() => exportExcel(sorted)}
            className="au-export px-3 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 hover:text-emerald-900 transition-all max-sm:!min-h-[44px]">
            <LeadIcon e="📊" />Excel
          </button>
      </PageHeader>

      {/* 2026-12-06 — the DB list is read 1000 rows at a time; say so, so nobody
          thinks the oldest actions are missing. */}
      {live && (hasOlder || olderError) && (
        <div data-audit-older className="au-older px-6 py-2 flex flex-wrap items-center gap-2 text-xs text-slate-600">
          <span>Showing newest {remoteCount.toLocaleString("en-IN")}</span>
          {hasOlder && (
            <>
              <span aria-hidden="true">—</span>
              <button type="button" onClick={loadOlder} disabled={loadingOlder}
                className="font-semibold text-[#2640B0] hover:underline disabled:opacity-60 max-sm:!min-h-[44px]">
                {loadingOlder ? "Loading…" : "Load older"}
              </button>
            </>
          )}
          {olderError && <span role="status" className="text-slate-500">{olderError}</span>}
        </div>
      )}

      {/* Filters */}
      <div className="filter-bar au-filters px-6 py-3 flex flex-wrap items-center gap-2">
        <div className="relative">
          <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 text-xs">🔍</span>
          <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(0); }}
            aria-label="Search the audit trail" placeholder="Search action, ref, user, item…"
            className="bg-white border border-slate-200 rounded-lg pl-7 pr-3 py-1.5 text-xs placeholder-slate-400 outline-none focus:border-blue-500/40 w-56"
            style={{ color: "var(--text-strong)" }} />
        </div>

        <input type="date" value={dateFrom} onChange={(e) => { setDateFrom(e.target.value); setPage(0); }}
          className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-500/40" title="From date" />
        <span className="text-slate-600 text-xs">→</span>
        <input type="date" value={dateTo} onChange={(e) => { setDateTo(e.target.value); setPage(0); }}
          className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-500/40" title="To date" />

        <select aria-label="User" value={userFilter} onChange={(e) => { setUserFilter(e.target.value); setPage(0); }}
          className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-500/40">
          <option value="">All Users</option>
          {allUsers.map((u) => <option key={u} value={u}>{u}</option>)}
        </select>

        <select aria-label="Module" value={moduleFilter} onChange={(e) => { setModuleFilter(e.target.value); setPage(0); }}
          className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-500/40">
          <option value="">All Modules</option>
          {allModules.map((m) => <option key={m} value={m}>{MODULE_LABELS[m] || m}</option>)}
        </select>

        <select aria-label="Action type" value={typeFilter} onChange={(e) => { setTypeFilter(e.target.value); setPage(0); }}
          className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-500/40">
          <option value="">All Action Types</option>
          {allTypes.map((t) => <option key={t} value={t}>{TYPE_META[t]?.label || t}</option>)}
        </select>

        <input value={poFilter} onChange={(e) => { setPoFilter(e.target.value); setPage(0); }}
          aria-label="PO number or reference" placeholder="PO # / Ref"
          className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs placeholder-slate-400 outline-none focus:border-blue-500/40 w-28"
          style={{ color: "var(--text-strong)" }} />

        <select aria-label="Vendor" value={vendorFilter} onChange={(e) => { setVendorFilter(e.target.value); setPage(0); }}
          className="bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-xs text-slate-700 outline-none focus:border-blue-500/40">
          <option value="">All Vendors</option>
          {allVendors.map((v) => <option key={v} value={v}>{v}</option>)}
        </select>

        {(search || dateFrom || dateTo || userFilter || moduleFilter || typeFilter || poFilter || vendorFilter) && (
          <button onClick={resetFilters}
            className="text-[10px] font-bold text-slate-500 hover:text-slate-700 px-2 py-1.5 rounded-lg border border-slate-200 hover:border-slate-300 transition-all max-sm:!min-h-[44px]">
            ✕ Reset
          </button>
        )}
      </div>

      {/* Table */}
      <div className="au-scroll flex-1 overflow-y-auto">
        <table className="au-table w-full text-xs">
          <thead className="sticky top-0 z-10">
            <tr>
              <SortTh col="ts"     w={150} {...thSort}>Timestamp</SortTh>
              <SortTh col="user"   w={140} {...thSort}>User</SortTh>
              <SortTh col="module" w={120} {...thSort}>Module</SortTh>
              <SortTh col="type"   w={140} {...thSort}>Action Type</SortTh>
              <th className="px-3 py-2.5 text-left text-[10px] font-bold text-slate-500 uppercase tracking-wide">Description</th>
              <SortTh col="ref"    w={110} {...thSort}>Reference</SortTh>
              <th className="px-3 py-2.5 text-center text-[10px] font-bold text-slate-500 uppercase tracking-wide" style={{ width: 60 }}></th>
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 && (
              <tr className="au-empty"><td colSpan={7} className="text-center text-slate-600 text-xs py-10">
                <div className="au-empty-box">
                  <b>No audit entries match your filters</b>
                  <span>Try another word or a wider date range.</span>
                  {(search || dateFrom || dateTo || userFilter || moduleFilter || typeFilter || poFilter || vendorFilter) && (
                    <button type="button" className="au-empty-btn" onClick={resetFilters}>Show every entry</button>
                  )}
                </div>
              </td></tr>
            )}
            {pageRows.map((r, rowIndex) => {
              const meta = TYPE_META[r.type] || { label: r.type, color: "#64748b" };
              const isExpanded = expanded === r.id;
              return (
                <React.Fragment key={r.id}>
                  <tr className={`au-row${isExpanded ? " is-open" : ""}`} style={{ "--n": Math.min(rowIndex, 7) }}>
                    <td data-label="Timestamp" className="au-when px-3 py-2.5 text-slate-600 font-mono text-[10.5px]">{fmtTs(r.ts)}</td>
                    <td data-label="User" className="au-who px-3 py-2.5">
                      <div className="au-person">
                        <span className={`au-ava au-c${posterIndex(r.user || "System")}`} aria-hidden="true">{String(r.user || "System").trim().slice(0, 2).toUpperCase()}</span>
                        <div className="min-w-0">
                          <div className="font-semibold text-[11px]" style={{ color: "var(--text-strong)" }}>{r.user || "System"}</div>
                          {r.role && <div className="text-slate-600 text-[9px]">{r.role}</div>}
                        </div>
                      </div>
                    </td>
                    <td data-label="Module" className="au-module px-3 py-2.5 text-slate-600">{MODULE_LABELS[r.module] || r.module}</td>
                    <td data-label="Action Type" className="au-typecell px-3 py-2.5">
                      <span className="au-type px-2 py-0.5 rounded-full text-[10px] font-semibold"
                            style={{ "--tc": meta.color }}>
                        {meta.label}
                      </span>
                    </td>
                    <td data-label="Description" className="au-what px-3 py-2.5 text-slate-700 text-[11px]">{r.action}</td>
                    <td data-label="Reference" className="au-ref px-3 py-2.5 text-slate-500 font-mono text-[10px]">{r.ref || "—"}</td>
                    <td className="au-more px-3 py-2.5 text-center">
                      {(r.oldValue || r.newValue || r.details) && (
                        <button onClick={() => setExpanded(isExpanded ? null : r.id)} aria-expanded={isExpanded}
                          aria-label={isExpanded ? "Hide details" : "Show details"}
                          className="au-toggle text-slate-600 hover:text-slate-900 transition-colors text-[11px]">
                          {isExpanded ? "▲" : "▼"}
                        </button>
                      )}
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr className="au-detail">
                      <td colSpan={7} className="px-6 py-3">
                        <div className="au-detail-grid grid grid-cols-2 gap-4">
                          <div>
                            <div className="text-[9px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">Old Value</div>
                            <pre className="text-[10px] text-slate-700 p-2 rounded-lg overflow-x-auto whitespace-pre-wrap"
                                 data-au-pre="old">
                              {r.oldValue ? JSON.stringify(r.oldValue, null, 2) : "—"}
                            </pre>
                          </div>
                          <div>
                            <div className="text-[9px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">New Value</div>
                            <pre className="text-[10px] text-slate-700 p-2 rounded-lg overflow-x-auto whitespace-pre-wrap"
                                 data-au-pre="new">
                              {r.newValue ? JSON.stringify(r.newValue, null, 2) : "—"}
                            </pre>
                          </div>
                          {r.details && (
                            <div className="col-span-2">
                              <div className="text-[9px] font-bold text-slate-500 uppercase tracking-wide mb-1.5">Details</div>
                              <pre className="text-[10px] text-slate-600 p-2 rounded-lg overflow-x-auto whitespace-pre-wrap"
                                   data-au-pre="details">
                                {JSON.stringify(r.details, null, 2)}
                              </pre>
                            </div>
                          )}
                          {(r.itemCode || r.vendor || r.serialNo || r.qty || r.amount) && (
                            <div className="col-span-2 flex flex-wrap gap-3 text-[10px] text-slate-500 pt-1">
                              {r.itemCode && <span><span className="text-slate-500">Item:</span> <span className="text-slate-700 font-mono">{r.itemCode}</span> {r.itemName && <span className="text-slate-600">— {r.itemName}</span>}</span>}
                              {r.vendor   && <span><span className="text-slate-500">Vendor:</span> <span className="text-slate-700">{r.vendor}</span></span>}
                              {r.serialNo && <span><span className="text-slate-500">S/N:</span> <span className="text-slate-700 font-mono">{r.serialNo}</span></span>}
                              {r.qty      ? <span><span className="text-slate-500">Qty:</span> <span className="text-slate-700">{r.qty}</span></span> : null}
                              {r.amount   ? <span><span className="text-slate-600">Amount:</span> <span className="text-green-700 font-mono">₹{Number.isFinite(Number(r.amount)) ? Number(r.amount).toLocaleString("en-IN") : String(r.amount)}</span></span> : null}
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      <div className="au-pager px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2 flex-shrink-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
          <span>Rows per page:</span>
          <select aria-label="Rows per page" value={pageSize} onChange={(e) => { setPageSize(Number(e.target.value)); setPage(0); }}
            className="bg-white border border-slate-200 rounded-lg px-2 py-1 text-xs text-slate-700 outline-none">
            {[10, 25, 50, 100, 250].map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <span>·</span>
          <span>{sorted.length === 0 ? 0 : safePage * pageSize + 1}–{Math.min((safePage + 1) * pageSize, sorted.length)} of {sorted.length}</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setPage(0)} disabled={safePage === 0}
            className="pager-btn px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 disabled:opacity-30 disabled:cursor-not-allowed transition-all" aria-label="First page">⏮</button>
          <button onClick={() => setPage(Math.max(0, safePage - 1))} disabled={safePage === 0}
            className="pager-btn px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 disabled:opacity-30 disabled:cursor-not-allowed transition-all" aria-label="Previous page">◀</button>
          <span className="px-3 py-1 text-xs text-slate-600">Page {safePage + 1} / {totalPages}</span>
          <button onClick={() => setPage(Math.min(totalPages - 1, safePage + 1))} disabled={safePage >= totalPages - 1}
            className="pager-btn px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 disabled:opacity-30 disabled:cursor-not-allowed transition-all" aria-label="Next page">▶</button>
          <button onClick={() => setPage(totalPages - 1)} disabled={safePage >= totalPages - 1}
            className="pager-btn px-2.5 py-1 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 disabled:opacity-30 disabled:cursor-not-allowed transition-all" aria-label="Last page">⏭</button>
        </div>
      </div>
    </div>
  );
}

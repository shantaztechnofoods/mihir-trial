// src/auth/permissionCatalog.js — the organised, plain-English catalog behind
// Settings → Role Management (feat/roles-organize, owner 2026-12-15 16:03).
//
// DISPLAY ONLY. Nothing here decides who may do what: that stays
// resolveCanDo / resolveCanView (auth/authStore.js) on the screen and
// has_permission() / can_view_page() plus the role checks inside the database
// functions. This file only says, for every switch the editor shows:
//   * which section (department) it belongs to,
//   * a clear label and one line of help,
//   * which screens / buttons it unlocks (taken from the canDo / has_permission
//     calls in src/ and supabase/migrations — tests/permissionCatalog.test.mjs
//     proves every canDo key used in src/ is listed and shown),
// and lists the FIXED rules (owner rules / database role checks) that no switch
// changes, so the owner sees the whole picture in one place.
//
// Pure: no React, no DOM, no Supabase.

import { ROLE_PAGE_ROWS, ROLE_MODULE_ACTIONS, ACTION_LABELS, filterRows } from "../utils/roleEditor.js";

// ── Sections: pages grouped by department, in the order the editor shows them ──
export const PERMISSION_SECTIONS = [
  { id: "stores",     label: "Stores & Purchase",   pages: ["inventory", "inward", "outward", "pending", "pipeline", "vendors"] },
  { id: "production", label: "Production",          pages: ["machines", "reports"] },
  { id: "insights",   label: "Reports & Insights",  pages: ["dashboard", "analytics", "history", "audit", "ai", "whatsapp"] },
  { id: "admin",      label: "Administration",      pages: ["settings", "users", "roles"] },
];

// ── Every action switch: label, help, what it unlocks ─────────────────────────
// Key = "module.action". Order inside a module = the order the pills show.
export const ACTION_INFO = {
  // Item Master
  "inventory.add":    { label: "Add item",      help: "Create new items in Item Master." },
  "inventory.edit":   { label: "Edit item",     help: "Change an item's details. Editing never changes stock." },
  "inventory.delete": { label: "Archive item",  help: "Archive (delete with Restore) an item, and restore it. Nothing is hard-deleted." },
  "inventory.adjust": { label: "Adjust stock",  help: "Correct the stock count of an item (stock adjustment)." },
  // Inward
  "inward.submit":    { label: "Record inward", help: "Save goods received (Inward). Also lets this role receive a Stores part owed to a machine." },
  // Outward / BOM
  "outward.bom":      { label: "Issue BOM",     help: "Issue stock against a BOM, Fill Rack, and issue an owed part to a machine." },
  "outward.manual":   { label: "Manual issue",  help: "Issue stock by hand, without a BOM." },
  "outward.editBOM":  { label: "Edit BOM",      help: "Create, duplicate, rename and edit BOMs, including the BOM trial report template." },
  "outward.delete":   { label: "Remove from rack", help: "Remove a machine from the rack, and archive a BOM that still has rack machines." },
  // Pending Stock
  "pending.fulfill":  { label: "Fulfil pending", help: "Issue stock to a pending stock request when it arrives." },
  "pending.clear":    { label: "Clear pending",  help: "Close a pending stock request without issuing it." },
  // Order Pipeline
  "pipeline.create":  { label: "Create order",  help: "Create purchase requests and purchase orders." },
  "pipeline.approve": { label: "Approve",       help: "Approve a purchase request." },
  "pipeline.reject":  { label: "Reject",        help: "Reject a purchase request." },
  "pipeline.ordered": { label: "Mark ordered",  help: "Mark an order as placed with the vendor and add follow-ups." },
  "pipeline.receive": { label: "Receive goods", help: "Receive goods against a purchase order." },
  "pipeline.delete":  { label: "Delete order",  help: "Database permission to delete purchase orders and follow-ups. In the app, Delete PO and Reverse Receive stay Super Admin only." },
  // Machine Tracker
  "machines.accept":         { label: "Accept machine",   help: "Accept a machine into a department (with signature), Report Issue / Call department, and add a pending item." },
  "machines.finishTransfer": { label: "Finish & Transfer", help: "Send a finished machine to the next department. Also: Hold in own department, close own department's pending jobs, upload the trial video, join a trial group (Trial), start assembly (Assembly)." },
  "machines.release":        { label: "Send off rack",    help: "Send a machine from the Production Rack into production (production head)." },
  "machines.updateStage":    { label: "Change stage",     help: "Admin correction: change a machine's stage directly (the button shows on Admin logins). Can also hold any machine and start assembly." },
  "machines.dispatch":       { label: "Dispatch",         help: "Dispatch a Ready machine (vehicle, date, photo, signature) and print its gate pass. Undo dispatch stays Admin / Super Admin only." },
  "machines.configDept":     { label: "Department setup", help: "Settings → Department Workflow and checklists (time limits, checklist points), and delete files on a machine." },
  // Vendors
  "vendors.add":    { label: "Add vendor",    help: "Add a vendor." },
  "vendors.edit":   { label: "Edit vendor",   help: "Change a vendor's details." },
  "vendors.delete": { label: "Archive vendor", help: "Archive (delete with Restore) a vendor." },
  // User Management
  "users.view":   { label: "See all logins", help: "The database lets this role read every login's profile (name, role, status)." },
  "users.create": { label: "Add login",      help: "Add a login. With the live database only the Super Admin manages logins (owner rule 43)." },
  "users.edit":   { label: "Edit login",     help: "Edit, reset password, disable a login (Super Admin only with the live database). Also opens the WhatsApp settings." },
  "users.delete": { label: "Delete login",   help: "Delete a login with no history (Super Admin only with the live database)." },
  // Role Management
  "roles.view":   { label: "View roles",     help: "Not used yet: who opens Role Management is set by its Can open switch." },
  "roles.create": { label: "Create role",    help: "Create a role. With the live database only the Super Admin saves roles." },
  "roles.edit":   { label: "Edit role",      help: "Change a role's switches. With the live database only the Super Admin saves roles." },
  "roles.delete": { label: "Delete role",    help: "Delete a role. With the live database only the Super Admin saves roles." },
};

// Display order of the pills per module (keys not listed here — e.g. a key a
// later change adds — still show, after these, with their ACTION_LABELS name).
const ACTION_ORDER = {
  machines: ["accept", "finishTransfer", "release", "updateStage", "configDept", "dispatch"],
  outward:  ["bom", "manual", "editBOM", "delete"],
};

/** The action keys of a module in display order (every key of ROLE_MODULE_ACTIONS, none lost). */
export function orderedActions(module) {
  const all = ROLE_MODULE_ACTIONS[module] || [];
  const pref = (ACTION_ORDER[module] || []).filter((a) => all.includes(a));
  return [...pref, ...all.filter((a) => !pref.includes(a))];
}

export function actionLabel(module, action) {
  return ACTION_INFO[`${module}.${action}`]?.label || ACTION_LABELS[action] || action;
}

export function actionHelp(module, action) {
  return ACTION_INFO[`${module}.${action}`]?.help || "";
}

// ── Page help (the "Can open" switch) ────────────────────────────────────────
export const PAGE_HELP = {
  dashboard: "Home screen with today's numbers.",
  inventory: "Item list, stock and item details.",
  inward:    "Goods received and the inward log.",
  outward:   "Stock issue, BOMs and the outward log.",
  pending:   "Stock still owed to requests.",
  pipeline:  "Purchase requests and purchase orders.",
  machines:  "Machine Tracker, Production Rack and pending jobs. Department logins see only their own department.",
  vendors:   "Vendor list.",
  analytics: "Charts and trends.",
  ai:        "AI Assistant.",
  whatsapp:  "WhatsApp page (editing its settings needs Edit login).",
  history:   "History & Reports.",
  reports:   "Machine Reports (trial certificates, timelines).",
  audit:     "Audit Trail: who did what.",
  settings:  "Settings. Some parts are Super Admin / Admin only.",
  users:     "User Management.",
  roles:     "Role Management (this page).",
};

// ── Fixed rules: decided by the owner / checked by role in the database. ─────
// No switch in this editor changes them. Shown read-only under the page they
// belong to, so nobody hunts for a switch that does not exist.
export const FIXED_RULES = [
  { page: "machines", text: "Delete a machine", who: "Super Admin only", source: "owner rule 20" },
  { page: "machines", text: "Correct or add a machine serial number", who: "Admin and Super Admin", source: "database, migration 103" },
  { page: "machines", text: "Replace a saved trial video", who: "Admin and Super Admin", source: "trial video rules" },
  { page: "machines", text: "Pull back a hand-over", who: "The sender within 5 minutes, then Admin and Super Admin", source: "owner rule 21" },
  { page: "machines", text: "Assign an Acting Main Employee", who: "Admin and Super Admin", source: "Machine Tracker" },
  { page: "machines", text: "Release ON HOLD (with a written reason)", who: "Every logged-in user", source: "owner rule 49" },
  { page: "machines", text: "See calls to every department (Call department)", who: "Admin and Super Admin; others see calls to their own departments", source: "Call department" },
  { page: "machines", text: "Close a pending job", who: "The assigned department, the department holding the machine, or an admin", source: "owner rule 9" },
  { page: "machines", text: "Ready popup and Data health check", who: "Admin and Super Admin", source: "owner rule 45" },
  { page: "pipeline", text: "Reverse Receive or delete a PO record", who: "Super Admin only", source: "owner rule 42" },
  { page: "inward",   text: "Undo a wrong manual Inward / Outward entry (last 24 hours)", who: "Admin and Super Admin", source: "owner rule 37" },
  { page: "inventory", text: "Clear Demo Data (archives, never deletes)", who: "Admin and Super Admin", source: "owner rule 36" },
  { page: "settings", text: "Working calendar (off days and holidays)", who: "Admin and Super Admin", source: "owner rule 32" },
  { page: "users",    text: "Add, edit, reset password, disable or delete a login", who: "Super Admin only", source: "owner rule 43" },
  { page: "roles",    text: "Create, edit or delete a role (live database)", who: "Super Admin only", source: "database" },
];

export const fixedRulesFor = (page) => FIXED_RULES.filter((r) => r.page === page);

// ── Sections with their rows (every ROLE_PAGE_ROWS row exactly once) ─────────
export function sectionedRows(rows = ROLE_PAGE_ROWS) {
  const placed = new Set();
  const out = PERMISSION_SECTIONS.map((s) => {
    const list = s.pages.map((p) => rows.find((r) => r.page === p)).filter(Boolean);
    list.forEach((r) => placed.add(r.page));
    return { ...s, rows: list };
  });
  const rest = rows.filter((r) => !placed.has(r.page));
  if (rest.length) out.push({ id: "other", label: "Other", pages: rest.map((r) => r.page), rows: rest });
  return out.filter((s) => s.rows.length);
}

// ── Search: label / key / action labels (filterRows) PLUS the help and fixed-rule text ──
export function searchRows(query, rows = ROLE_PAGE_ROWS) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return rows;
  const base = new Set(filterRows(q, rows).map((r) => r.page));
  return rows.filter((r) => {
    if (base.has(r.page)) return true;
    const texts = [PAGE_HELP[r.page] || ""];
    for (const a of (r.module ? orderedActions(r.module) : [])) texts.push(actionLabel(r.module, a), actionHelp(r.module, a));
    for (const f of fixedRulesFor(r.page)) texts.push(f.text, f.who);
    return texts.some((t) => t.toLowerCase().includes(q));
  });
}

// ── Compare roles: one line per switch, one column per role ─────────────────
// Value per cell: true / false, read exactly the way resolveCanView / resolveCanDo
// read a role (missing = false). Super Admin is always true (it is unrestricted).
export function compareMatrix(roles) {
  const keys = Object.keys(roles || {}).filter((k) => k !== "super_admin");
  const sections = sectionedRows().map((s) => {
    const lines = [];
    for (const row of s.rows) {
      lines.push({ id: `page.${row.page}`, kind: "page", page: row.page, label: `${row.label}: can open`,
        cells: keys.map((k) => (roles[k]?.pages || []).includes(row.page)) });
      for (const a of (row.module ? orderedActions(row.module) : [])) {
        lines.push({ id: `${row.module}.${a}`, kind: "action", page: row.page, label: `${row.label}: ${actionLabel(row.module, a)}`,
          cells: keys.map((k) => !!roles[k]?.actions?.[row.module]?.[a]) });
      }
    }
    return { id: s.id, label: s.label, lines };
  });
  return { roleKeys: keys, sections };
}

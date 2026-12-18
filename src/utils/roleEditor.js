// Pure helpers for the Role Management editor (modules/users-roles).
// UI-only: they never change what a permission means. A role is still
// { label, icon, color, badge, pages: string[], actions: { [module]: { [action]: bool } } }
// and is read by resolveCanView / resolveCanDo in auth/authStore.js exactly as before.

// One row per page the sidebar (or the Reports menu) can show, in sidebar order.
// `module` is the actions key that belongs to that page (null = page has no buttons to gate).
export const ROLE_PAGE_ROWS = [
  { page: "dashboard", label: "Dashboard",         module: null },
  { page: "inventory", label: "Item Master",       module: "inventory" },
  { page: "inward",    label: "Inward",            module: "inward" },
  { page: "outward",   label: "Outward / BOM",     module: "outward" },
  { page: "pending",   label: "Pending Stock",     module: "pending" },
  { page: "pipeline",  label: "Order Pipeline",    module: "pipeline" },
  { page: "machines",  label: "Machine Tracker",   module: "machines" },
  { page: "vendors",   label: "Vendors",           module: "vendors" },
  { page: "analytics", label: "Analytics",         module: null },
  { page: "ai",        label: "AI Assistant",      module: null },
  { page: "whatsapp",  label: "WhatsApp",          module: null },
  { page: "history",   label: "History & Reports", module: null },
  { page: "reports",   label: "Machine Reports",   module: null },
  { page: "audit",     label: "Audit Trail",       module: null },
  { page: "settings",  label: "Settings",          module: null },
  { page: "users",     label: "User Management",   module: "users" },
  { page: "roles",     label: "Role Management",   module: "roles" },
];

// The action keys the editor shows per module (same keys as before this change).
export const ROLE_MODULE_ACTIONS = {
  inventory: ["add", "edit", "delete", "adjust"],
  pipeline:  ["create", "approve", "reject", "ordered", "receive", "delete"],
  outward:   ["bom", "manual", "editBOM"],
  machines:  ["updateStage", "acceptReady", "dispatch"],   // acceptReady added 2026-12-15 (owner): Accept into Ready
  vendors:   ["add", "edit", "delete"],
  inward:    ["submit"],
  pending:   ["fulfill", "clear"],
  users:     ["view", "create", "edit", "delete"],
  roles:     ["view", "create", "edit", "delete"],
};

// 2026-12-15 (feat/roles-organize, owner 16:03): keys the screens and the database
// already check (canDo / has_permission) but this editor never showed, so a role —
// above all a NEW role — could not be given or refused them here. Only ADDED to
// the list; a missing key and `false` already meant the same (resolveCanDo,
// has_permission), so showing them changes nobody's access. Labels and help:
// auth/permissionCatalog.js. tests/permissionCatalog.test.mjs keeps every canDo
// key used in src/ on this list.
export const ROLE_EXTRA_ACTIONS = {
  machines: ["accept", "finishTransfer", "release", "configDept"],
  outward:  ["delete"],
};
for (const [m, keys] of Object.entries(ROLE_EXTRA_ACTIONS)) {
  for (const k of keys) if (!ROLE_MODULE_ACTIONS[m].includes(k)) ROLE_MODULE_ACTIONS[m].push(k);
}

// Plain-English names for the action chips. Unknown keys fall back to the key itself.
export const ACTION_LABELS = {
  add: "Add", edit: "Edit", delete: "Delete", adjust: "Adjust stock",
  create: "Create", approve: "Approve", reject: "Reject", ordered: "Mark ordered", receive: "Receive",
  bom: "Issue BOM", manual: "Manual issue", editBOM: "Edit BOM",
  updateStage: "Change stage", acceptReady: "Accept into Ready", dispatch: "Dispatch", submit: "Submit", fulfill: "Fulfil", clear: "Clear", view: "View",
};

// Pages that can never be switched off for the super_admin key (lock-out guard).
export const SUPER_ADMIN_LOCKED_PAGES = ["settings", "users", "roles"];

export function lockedPagesFor(roleKey) {
  return roleKey === "super_admin" ? SUPER_ADMIN_LOCKED_PAGES : [];
}

function clone(x) { try { return JSON.parse(JSON.stringify(x ?? null)); } catch { return null; } }

/** Fill every editor action with false when missing; keep any extra keys untouched. */
export function normalizeRoleForm(role, roleKey) {
  const f = clone(role) || {};
  f.label = f.label ?? ""; f.icon = f.icon ?? "👤"; f.color = f.color ?? "#2640B0"; f.badge = f.badge ?? "";
  f.pages = Array.isArray(f.pages) ? [...f.pages] : [];
  f.actions = f.actions && typeof f.actions === "object" ? f.actions : {};
  for (const [m, acts] of Object.entries(ROLE_MODULE_ACTIONS)) {
    if (!f.actions[m] || typeof f.actions[m] !== "object") f.actions[m] = {};
    for (const a of acts) if (f.actions[m][a] === undefined) f.actions[m][a] = false;
  }
  return applyLocks(f, roleKey);
}

/** Force the locked pages on (super_admin only). */
export function applyLocks(form, roleKey) {
  const locked = lockedPagesFor(roleKey);
  if (!locked.length) return form;
  const pages = [...(form.pages || [])];
  for (const p of locked) if (!pages.includes(p)) pages.push(p);
  return { ...form, pages };
}

export function setPage(form, page, on, roleKey) {
  if (!on && lockedPagesFor(roleKey).includes(page)) return form;
  const has = (form.pages || []).includes(page);
  if (on === has) return form;
  return { ...form, pages: on ? [...form.pages, page] : form.pages.filter((p) => p !== page) };
}

export function setAction(form, module, action, on) {
  return { ...form, actions: { ...form.actions, [module]: { ...(form.actions?.[module] || {}), [action]: !!on } } };
}

/** Whole-row "All" (page on + every shown action on) or "None" (page off + every shown action off). */
export function setRow(form, page, on, roleKey) {
  const row = ROLE_PAGE_ROWS.find((r) => r.page === page);
  let next = setPage(form, page, on, roleKey);
  if (row?.module) {
    const acts = { ...(next.actions?.[row.module] || {}) };
    for (const a of ROLE_MODULE_ACTIONS[row.module] || []) acts[a] = !!on;
    next = { ...next, actions: { ...next.actions, [row.module]: acts } };
  }
  return next;
}

/** "all" | "none" | "some" for a row (page switch + its shown actions). */
export function rowState(form, page) {
  const row = ROLE_PAGE_ROWS.find((r) => r.page === page);
  const flags = [(form.pages || []).includes(page)];
  if (row?.module) for (const a of ROLE_MODULE_ACTIONS[row.module] || []) flags.push(!!form.actions?.[row.module]?.[a]);
  if (flags.every(Boolean)) return "all";
  if (!flags.some(Boolean)) return "none";
  return "some";
}

/** Start from another role: copy its pages and ALL its actions (incl. keys the grid does not show). */
export function copyPermissionsFrom(form, source, roleKey) {
  if (!source) return form;
  const src = normalizeRoleForm(source);
  return applyLocks({ ...form, pages: [...src.pages], actions: src.actions }, roleKey);
}

/** "Sees 6 of 17 pages" numbers. Counts only the rows the editor shows. */
export function pageSummary(form) {
  const pages = form?.pages || [];
  const on = ROLE_PAGE_ROWS.filter((r) => pages.includes(r.page)).length;
  return { on, total: ROLE_PAGE_ROWS.length, text: `Sees ${on} of ${ROLE_PAGE_ROWS.length} pages` };
}

/** Read-only preview: sidebar labels this role will see, in sidebar order. */
export function previewPages(form) {
  const pages = form?.pages || [];
  return ROLE_PAGE_ROWS.filter((r) => pages.includes(r.page)).map((r) => r.label);
}

/** Search: match page label, page key, or any action label of the row. */
export function filterRows(query, rows = ROLE_PAGE_ROWS) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((r) => {
    if (r.label.toLowerCase().includes(q) || r.page.includes(q)) return true;
    return (ROLE_MODULE_ACTIONS[r.module] || []).some((a) => (ACTION_LABELS[a] || a).toLowerCase().includes(q));
  });
}

function stable(x) {
  if (Array.isArray(x)) return x.map(stable);
  if (x && typeof x === "object") return Object.keys(x).sort().reduce((o, k) => { o[k] = stable(x[k]); return o; }, {});
  return x;
}

/** True when the form differs from the snapshot taken when the editor opened. Page order is ignored. */
export function isDirty(initial, form) {
  if (!initial || !form) return false;
  const norm = (f) => stable({ ...f, pages: [...(f.pages || [])].sort() });
  return JSON.stringify(norm(initial)) !== JSON.stringify(norm(form));
}

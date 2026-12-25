import React, { useState, useEffect, useRef } from "react";
import { PageHeader } from "../../shared/components/PageHeader.jsx";
import "./usersRoles.css";
import { useAuth } from "../../auth/AuthContext.jsx";
import { DEFAULT_ROLES } from "../../auth/authStore.js";
import { appendAuditWithUser } from "../../auth/auditStore.js";
import { failMessage } from "../../utils/failMessage.js";
import { useDialogFocus } from "../../shared/ui/useDialogFocus.js";
import { settle } from "../../utils/settle.js";
import {
  LayoutDashboard, Package, ArrowDownToLine, ArrowUpFromLine, Hourglass, RefreshCw, Wrench, Factory,
  BarChart3, Bot, ScrollText, ShieldCheck, Settings, User, KeyRound, MessageCircle, FileText, Search, Lock, Eye,
  Info, Table2, Check, Minus,
} from "lucide-react";
import {
  ROLE_PAGE_ROWS, lockedPagesFor, normalizeRoleForm, applyLocks,
  setPage, setAction, setRow, rowState, copyPermissionsFrom, pageSummary, previewPages, isDirty,
} from "../../utils/roleEditor.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { canWriteSuperAdminOnly, ROLES_SUPER_ADMIN_ONLY_NOTE } from "../../auth/userEditLogic.js";
// 2026-12-15 (feat/roles-organize): sections by department, clear labels + help per switch,
// fixed rules shown read-only, and Compare roles. Display only — who may do what is unchanged.
import {
  sectionedRows, searchRows, orderedActions, actionLabel, actionHelp, PAGE_HELP, fixedRulesFor, compareMatrix,
} from "../../auth/permissionCatalog.js";
import { toast } from "../../shared/ui/toast.js";   // hunt A7 (2026-12-25): in-app message instead of window.alert

// Rows, action keys and labels live in utils/roleEditor.js (pure, unit-tested).
const PAGE_LABELS = Object.fromEntries(ROLE_PAGE_ROWS.map((r) => [r.page, r.label]));

// Same stroked icons as the sidebar (navItems.js), so a row looks like the menu item it controls.
const PAGE_ICONS = {
  dashboard: LayoutDashboard, inventory: Package, inward: ArrowDownToLine, outward: ArrowUpFromLine,
  pending: Hourglass, pipeline: RefreshCw, machines: Wrench, vendors: Factory, analytics: BarChart3,
  ai: Bot, whatsapp: MessageCircle, history: ScrollText, reports: FileText, audit: ShieldCheck,
  settings: Settings, users: User, roles: KeyRound,
};

const COLORS = ["#2640B0","#2E50D6","#15803d","#b45309","#be185d","#0f766e","#6d28d9","#B45309"];
const ICONS  = ["👑","🛒","📦","🔧","🔑","📊","🏭","⚙️","👤","🔐"];

function makeEmptyRole() {
  return normalizeRoleForm({ label: "", icon: "👤", color: "#2640B0", badge: "", pages: ["dashboard"], actions: {} });
}

export default function RoleManagementPage({ canDo }) {
  const { currentUser, roles, setRoles, createRoleSupa, updateRoleSupa, deleteRoleSupa } = useAuth();
  const isSuperAdmin = currentUser?.role === "super_admin";

  const [editKey,    setEditKey]    = useState(null);
  const [editForm,   setEditForm]   = useState(null);
  const [showModal,  setShowModal]  = useState(false);
  const [isNew,      setIsNew]      = useState(false);
  const [newRoleKey, setNewRoleKey] = useState("");
  const [keyErr,     setKeyErr]     = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState(null);
  // Owner rule: every irreversible action asks "Are you sure?" first.
  const [resetConfirm, setResetConfirm] = useState(false);

  // Esc closes the top popup (same as its ✕ / Cancel).
  useEffect(() => {
    if (!showModal && !deleteConfirm && !resetConfirm) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (resetConfirm) { setResetConfirm(false); return; }
      if (deleteConfirm) { setDeleteConfirm(null); return; }
      setShowModal(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showModal, deleteConfirm, resetConfirm]);

  const canEdit = isSuperAdmin || canDo?.("roles", "edit");
  const canCreate = isSuperAdmin || canDo?.("roles", "create");
  const canDelete = isSuperAdmin || canDo?.("roles", "delete");
  // 2026-12-11 — with Supabase on, roles_insert/update/delete allow only a
  // Super Admin, so Admin's New Role / Edit / Delete always failed. Show them
  // only when the database will accept the save (owner yes 11:47, item 4).
  const rolesWritable = canWriteSuperAdminOnly({ supabase: isSupabaseEnabled(), isSuperAdmin });
  const showEdit = canEdit && rolesWritable;
  const showCreate = canCreate && rolesWritable;
  const showDelete = canDelete && rolesWritable;

  // Snapshot taken when the editor opens: drives the "Unsaved changes" bar and Discard.
  const [initialForm, setInitialForm] = useState(null);
  const [pageQuery, setPageQuery] = useState("");
  const [showPreview, setShowPreview] = useState(false);
  const [copySource, setCopySource] = useState("");
  // Compare roles (read-only overview on the page, outside the editor).
  const [showCompare, setShowCompare] = useState(false);
  const [compareQuery, setCompareQuery] = useState("");

  const resetEditorExtras = () => { setPageQuery(""); setShowPreview(false); setCopySource(""); };

  const openEdit = (key, role) => {
    const conf = normalizeRoleForm(role, key);
    setEditKey(key);
    setEditForm(conf);
    setInitialForm(conf);
    setIsNew(false);
    setNewRoleKey(key);
    setKeyErr("");
    resetEditorExtras();
    setShowModal(true);
  };

  const openAdd = () => {
    const blank = makeEmptyRole();
    setEditKey(null);
    setEditForm(blank);
    setInitialForm(blank);
    setIsNew(true);
    setNewRoleKey("");
    setKeyErr("");
    resetEditorExtras();
    setShowModal(true);
  };

  const formKey = isNew ? newRoleKey.trim() : editKey;
  const dirty = isDirty(initialForm, editForm);
  const togglePage = (page) => setEditForm((f) => setPage(f, page, !(f.pages || []).includes(page), formKey));
  const toggleAction = (module, action) => setEditForm((f) => setAction(f, module, action, !f.actions?.[module]?.[action]));
  const setWholeRow = (page, on) => setEditForm((f) => setRow(f, page, on, formKey));
  const copyFrom = (srcKey) => {
    setCopySource(srcKey);
    if (!srcKey) return;
    setEditForm((f) => copyPermissionsFrom(f, roles[srcKey], formKey));
  };
  const discardChanges = () => { if (initialForm) setEditForm(initialForm); setCopySource(""); };

  const handleSave = async () => {
    if (!editForm.label.trim()) return;
    const key = isNew ? newRoleKey.trim() : editKey;
    if (!key) { setKeyErr("Role name/key is required"); return; }
    if (isNew && roles[key]) { setKeyErr("A role with this key already exists"); return; }
    const oldRole = roles[key] || null;
    const newRole = applyLocks({ ...editForm, label: editForm.label.trim(), badge: editForm.badge.trim() || editForm.label.trim() }, key);
    // AWAIT Supabase persistence — only update UI on success (B3 fix)
    const op  = isNew ? createRoleSupa : updateRoleSupa;
    const res = await op(key, newRole);
    if (!res?.success) { setKeyErr(res?.error || "Failed to save role"); return; }
    appendAuditWithUser({
      type: isNew ? "role_create" : "role_edit", module: "Role Mgmt",
      action: isNew ? `Role Created: ${newRole.label}` : `Role Updated: ${newRole.label}`,
      ref: key,
      oldValue: oldRole ? { label: oldRole.label, pages: oldRole.pages, actions: oldRole.actions } : null,
      newValue: { label: newRole.label, pages: newRole.pages, actions: newRole.actions },
    });
    setShowModal(false);
  };

  const handleDelete = async (key) => {
    const old = roles[key];
    const res = await settle(deleteRoleSupa(key));
    if (!res?.success) { toast.error(failMessage("delete this role", res?.error)); return; }
    appendAuditWithUser({
      type: "role_delete", module: "Role Mgmt",
      action: `Role Deleted: ${old?.label || key}`,
      ref: key,
      oldValue: old ? { label: old.label, pages: old.pages, actions: old.actions } : null,
    });
    setDeleteConfirm(null);
  };

  const handleReset = async () => {
    // For each default role: if it exists → update; if not → create.
    // Skips super_admin (system row). Awaits each Supabase write.
    const failures = [];
    for (const [key, role] of Object.entries(DEFAULT_ROLES)) {
      if (key === "super_admin") continue; // system row — never overwrite via reset
      const op = roles[key] ? updateRoleSupa : createRoleSupa;
      const res = await op(key, role);
      if (!res?.success) failures.push({ key, error: res?.error });
    }
    if (failures.length) {
      toast.error(`Reset partially failed for ${failures.length} role(s)`, {
        description: failures.map(f => `• ${f.key}: ${f.error}`).join("\n"), duration: 10000 });
      return;
    }
    appendAuditWithUser({
      type: "role_reset", module: "Role Mgmt",
      action: "Roles reset to defaults",
      ref: "all",
    });
  };

  const inputCls = "w-full px-3 py-2 rounded-lg text-sm placeholder-slate-400 outline-none transition-all";
  const inputStyle = { background: "#ffffff", border: "1px solid rgba(26,31,46,0.14)", color: "#111827" };

  return (
    <div className="um-page flex-1 flex flex-col overflow-hidden">
      {/* Header */}
      <PageHeader title="Role Management" subtitle={`${Object.keys(roles).length} role${Object.keys(roles).length !== 1 ? "s" : ""} configured`}>
          <button type="button" onClick={() => setShowCompare((v) => !v)} aria-pressed={showCompare} data-compare-roles-toggle
            className="um-act rm-compare-btn px-3 py-1.5 rounded-lg text-xs font-medium transition-all">
            <Table2 size={14} aria-hidden="true" /> {showCompare ? "Hide comparison" : "Compare roles"}
          </button>
          {isSuperAdmin && (
            <button onClick={() => setResetConfirm(true)}
              className="um-act px-3 py-1.5 rounded-lg text-xs font-medium text-slate-500 hover:text-slate-900 transition-all"
              style={{ background: "rgba(26,31,46,0.05)", border: "1px solid rgba(26,31,46,0.1)" }}>
              Reset to Defaults
            </button>
          )}
          {showCreate && (
            <button onClick={openAdd}
              className="um-act px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all"
              style={{ background: "#2640B0", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
              + New Role
            </button>
          )}
        </PageHeader>

      {!rolesWritable && (canEdit || canCreate || canDelete) && (
        <div className="mx-6 mt-4 px-3 py-2 rounded-lg text-[11px] font-semibold" role="note"
             style={{ background: "rgba(217, 119, 6,0.08)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.3)" }}>
          {ROLES_SUPER_ADMIN_ONLY_NOTE}
        </div>
      )}

      {/* Role Cards */}
      <div className="rm-grid flex-1 overflow-y-auto px-6 py-5">
        {showCompare && (() => {
          const cmp = compareMatrix(roles);
          const q = compareQuery.trim().toLowerCase();
          const sections = cmp.sections
            .map((sec) => ({ ...sec, lines: q ? sec.lines.filter((l) => l.label.toLowerCase().includes(q) || sec.label.toLowerCase().includes(q)) : sec.lines }))
            .filter((sec) => sec.lines.length);
          const cols = cmp.roleKeys.length + 2;
          return (
            <section className="rc-panel" data-compare-roles aria-label="Compare roles">
              <div className="rc-head">
                <div>
                  <h4>Compare roles</h4>
                  <p className="re-muted">Every switch, every role, side by side. Read-only — use Edit on a role to change it.</p>
                </div>
                <label className="re-search">
                  <Search size={14} aria-hidden="true" />
                  <span className="sr-only">Search permissions</span>
                  <input type="search" value={compareQuery} onChange={(e) => setCompareQuery(e.target.value)} placeholder="Search permissions" />
                </label>
              </div>
              <div className="rc-scroll" tabIndex={0} role="region" aria-label="Permissions by role (scrolls sideways on small screens)">
                <table className="rc-table">
                  <thead>
                    <tr>
                      <th scope="col" className="rc-first">Permission</th>
                      <th scope="col">Super Admin</th>
                      {cmp.roleKeys.map((k) => <th scope="col" key={k}>{roles[k]?.label || k}</th>)}
                    </tr>
                  </thead>
                  {sections.map((sec) => (
                    <tbody key={sec.id}>
                      <tr className="rc-sec"><th scope="rowgroup" colSpan={cols}>{sec.label}</th></tr>
                      {sec.lines.map((l) => (
                        <tr key={l.id} className={l.kind === "page" ? "rc-pageline" : undefined} data-compare-line={l.id}>
                          <th scope="row" className="rc-first">{l.label}</th>
                          <td><Check size={14} aria-label="Yes" className="rc-yes" /></td>
                          {l.cells.map((v, i) => (
                            <td key={cmp.roleKeys[i]}>{v ? <Check size={14} aria-label="Yes" className="rc-yes" /> : <Minus size={14} aria-label="No" className="rc-no" />}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  ))}
                </table>
                {sections.length === 0 && (
                  <div className="re-empty">No permission matches “{compareQuery}”. <button type="button" className="re-link" onClick={() => setCompareQuery("")}>Clear search</button></div>
                )}
              </div>
            </section>
          );
        })()}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {/* Super Admin — always shown, not editable */}
          <div className="rounded-2xl p-5" style={{ background: "rgba(236,72,153,0.06)", border: "1px solid rgba(236,72,153,0.2)" }}>
            <div className="flex items-start justify-between mb-4">
              <div className="flex items-center gap-3">
                <span className="text-2xl">🔑</span>
                <div>
                  <div className="font-bold text-sm" style={{ color: "var(--text-strong)" }}>Super Admin</div>
                  <div className="text-[10px] mt-0.5" style={{ color: "#be185d" }}>Full System Access</div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[9px] font-bold text-pink-300 uppercase tracking-wide" style={{ background: "rgba(236,72,153,0.15)" }}>Built-in</span>
            </div>
            <p className="text-xs text-slate-500">Unrestricted access to all modules and settings. Cannot be modified.</p>
          </div>

          {Object.entries(roles).map(([key, role]) => (
            <div key={key} className="rounded-2xl p-5" style={{ background: `${role.color}08`, border: `1px solid ${role.color}28` }}>
              <div className="rm-head flex items-start justify-between mb-4">
                <div className="flex items-center gap-3">
                  <span className="text-2xl">{role.icon}</span>
                  <div>
                    <div className="font-bold text-sm" style={{ color: "var(--text-strong)" }}>{role.label}</div>
                    <div className="text-[10px] mt-0.5" style={{ color: role.color }}>{role.badge}</div>
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {showEdit && (
                    <button onClick={() => openEdit(key, role)}
                      className="um-act px-2.5 py-1 rounded-lg text-[10px] font-medium text-slate-600 hover:text-slate-900 transition-all"
                      style={{ background: "rgba(26,31,46,0.06)", border: "1px solid rgba(26,31,46,0.1)" }}>
                      Edit
                    </button>
                  )}
                  {showDelete && (
                    <button onClick={() => setDeleteConfirm(key)}
                      className="um-act px-2.5 py-1 rounded-lg text-[10px] font-medium text-red-700 hover:text-red-900 transition-all"
                      style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)" }}>
                      Delete
                    </button>
                  )}
                </div>
              </div>
              <div className="mb-3">
                <div className="text-[10px] text-slate-500 mb-1.5 font-medium">{pageSummary(role).text}</div>
                <div className="flex flex-wrap gap-1">
                  {(role.pages || []).map((p) => (
                    <span key={p} className="px-1.5 py-0.5 rounded text-[9px] text-slate-600" style={{ background: "rgba(26,31,46,0.06)" }}>{PAGE_LABELS[p] || p}</span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Edit/Add Modal */}
      {showModal && editForm && (
        <RoleDialog role="dialog" label={isNew ? "New role" : `Edit role ${editForm.label}`} className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(15,20,28,0.14)", backdropFilter: "blur(4px)" }}>
          <div className="re-modal w-full max-w-4xl rounded-2xl flex flex-col mx-4" style={{ background: "#ffffff", border: "1px solid rgba(26,31,46,0.1)", boxShadow: "0 32px 80px rgba(15,20,28,0.18)", maxHeight: "min(90vh, 90dvh)" }}>
            {/* Modal Header */}
            <div className="flex items-center justify-between px-6 py-4 flex-shrink-0" style={{ borderBottom: "1px solid rgba(26,31,46,0.07)" }}>
              <h3 className="font-bold text-sm" style={{ color: "var(--text-strong)" }}>{isNew ? "New Role" : `Edit: ${editForm.label}`}</h3>
              <button onClick={() => setShowModal(false)} aria-label="Close" className="text-slate-600 hover:text-slate-900 transition-colors text-lg leading-none">✕</button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4">
              {/* Basic Info */}
              <div className="grid grid-cols-2 gap-3 mb-5">
                <div className="col-span-2">
                  <label htmlFor="re-role-label" className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Role Label *</label>
                  <input id="re-role-label" value={editForm.label} onChange={(e) => setEditForm((f) => ({ ...f, label: e.target.value }))}
                    placeholder="e.g. Purchase Manager" className={inputCls} style={inputStyle} />
                </div>
                {isNew && (
                  <div className="col-span-2">
                    <label htmlFor="re-role-key" className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Role Key (unique) *</label>
                    <input id="re-role-key" value={newRoleKey} onChange={(e) => { setNewRoleKey(e.target.value); setKeyErr(""); }}
                      aria-invalid={keyErr ? true : undefined} aria-describedby={keyErr ? "re-role-key-err" : undefined}
                      placeholder="e.g. Purchase Manager" className={inputCls} style={inputStyle} />
                    {keyErr && <div id="re-role-key-err" role="alert" className="text-red-600 text-[10px] mt-1">{keyErr}</div>}
                  </div>
                )}
                <div>
                  <label htmlFor="re-role-badge" className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Badge Text</label>
                  <input id="re-role-badge" value={editForm.badge} onChange={(e) => setEditForm((f) => ({ ...f, badge: e.target.value }))}
                    placeholder="e.g. Full Access" className={inputCls} style={inputStyle} />
                </div>
                <div className="role-icon-field">
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Icon</label>
                  <div className="role-icon-pick flex gap-1.5 flex-wrap">
                    {ICONS.map((ic) => (
                      <button key={ic} onClick={() => setEditForm((f) => ({ ...f, icon: ic }))}
                        aria-label={`Icon ${ic}`} aria-pressed={editForm.icon === ic}
                        className="w-8 h-8 rounded-lg flex items-center justify-center text-base transition-all"
                        style={{ background: editForm.icon === ic ? "rgba(38, 64, 176,0.3)" : "rgba(26,31,46,0.05)", border: editForm.icon === ic ? "1px solid rgba(38, 64, 176,0.6)" : "1px solid rgba(26,31,46,0.08)" }}>
                        {ic}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="col-span-2">
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Color</label>
                  <div className="flex gap-1.5">
                    {COLORS.map((c) => (
                      <button key={c} onClick={() => setEditForm((f) => ({ ...f, color: c }))}
                        aria-label={`Colour ${c}`} aria-pressed={editForm.color === c}
                        className="w-7 h-7 rounded-full transition-all"
                        style={{ background: c, boxShadow: editForm.color === c ? `0 0 0 3px ${c}40, 0 0 0 2px ${c}` : "none" }} />
                    ))}
                  </div>
                </div>
              </div>

              {/* Permissions: one grid, pages as rows */}
              <section className="re-perm" aria-label="What this role can see and do">
                <div className="re-toolbar">
                  <div className="re-title">
                    <h4>Access</h4>
                    <span className="re-chip" data-role-summary aria-live="polite">{pageSummary(editForm).text}</span>
                  </div>
                  <div className="re-tools">
                    <label className="re-search">
                      <Search size={14} aria-hidden="true" />
                      <span className="sr-only">Search pages or permissions</span>
                      <input type="search" value={pageQuery} onChange={(e) => setPageQuery(e.target.value)} placeholder="Search pages or permissions" />
                    </label>
                    <label className="re-copy">
                      <span className="sr-only">Copy from role</span>
                      <select value={copySource} onChange={(e) => copyFrom(e.target.value)}>
                        <option value="">Copy from role…</option>
                        {Object.entries(roles).filter(([k]) => k !== editKey).map(([k, r]) => (
                          <option key={k} value={k}>{r.label || k}</option>
                        ))}
                      </select>
                    </label>
                    <button type="button" className="re-btn" aria-pressed={showPreview} onClick={() => setShowPreview((v) => !v)}>
                      <Eye size={14} aria-hidden="true" /> Preview as this role
                    </button>
                  </div>
                </div>

                {showPreview && (
                  <div className="re-preview" data-role-preview>
                    <div className="re-preview-head">Sidebar for {editForm.label.trim() || "this role"}</div>
                    {previewPages(editForm).length ? (
                      <ul>{ROLE_PAGE_ROWS.filter((r) => (editForm.pages || []).includes(r.page)).map((r) => {
                        const Icon = PAGE_ICONS[r.page] || FileText;
                        return <li key={r.page}><Icon size={14} aria-hidden="true" />{r.label}</li>;
                      })}</ul>
                    ) : (
                      <p className="re-muted">No pages. Users with this role will see an empty menu.</p>
                    )}
                    <p className="re-muted">Read-only preview. Modules switched off in Settings stay hidden for everyone.</p>
                  </div>
                )}

                <div className="re-grid" role="table" aria-label="Page access and actions">
                  <div className="re-row re-head" role="row">
                    <span role="columnheader">Page</span>
                    <span role="columnheader">Can open</span>
                    <span role="columnheader">Can do</span>
                    <span role="columnheader" className="re-right">Whole row</span>
                  </div>
                  {sectionedRows(searchRows(pageQuery)).map((section) => (
                    <div key={section.id} role="rowgroup" className="re-section" data-perm-section={section.id} aria-label={section.label}>
                      <div role="row" className="re-section-head">
                        <span role="columnheader" aria-colspan={4}>{section.label}
                          <span className="re-section-count">{section.rows.filter((r) => (editForm.pages || []).includes(r.page)).length} of {section.rows.length} pages on</span>
                        </span>
                      </div>
                  {section.rows.map((row) => {
                    const Icon = PAGE_ICONS[row.page] || FileText;
                    const on = (editForm.pages || []).includes(row.page);
                    const locked = lockedPagesFor(formKey).includes(row.page);
                    const state = rowState(editForm, row.page);
                    const acts = row.module ? orderedActions(row.module) : [];
                    const fixed = fixedRulesFor(row.page);
                    return (
                      <div key={row.page} className={`re-row${on ? " is-on" : ""}`} role="row" data-page-row={row.page}>
                        <span className="re-page" role="cell"><Icon size={16} aria-hidden="true" />{row.label}</span>
                        <span role="cell" className="re-cell-open">
                          <button type="button" role="switch" aria-checked={on} disabled={locked}
                            aria-label={`${row.label}: can open`} className="re-switch" onClick={() => togglePage(row.page)}
                            title={locked ? "Always on for Super Admin" : undefined}>
                            <span className="re-knob" />
                          </button>
                          {locked && <Lock size={12} aria-label="Locked" className="re-lock" />}
                        </span>
                        <span role="cell" className="re-acts">
                          {acts.length ? acts.map((a) => {
                            const checked = !!editForm.actions?.[row.module]?.[a];
                            const label = actionLabel(row.module, a);
                            return (
                              <button key={a} type="button" className="re-pill" aria-pressed={checked} data-perm={`${row.module}.${a}`}
                                title={actionHelp(row.module, a) || undefined}
                                aria-label={`${row.label}: ${label}`} onClick={() => toggleAction(row.module, a)}>
                                {label}
                              </button>
                            );
                          }) : <span className="re-muted">View only</span>}
                        </span>
                        <span role="cell" className="re-right re-rowbtns">
                          <button type="button" className="re-link" disabled={state === "all"} onClick={() => setWholeRow(row.page, true)} aria-label={`${row.label}: turn all on`}>All</button>
                          <button type="button" className="re-link" disabled={state === "none" || locked} onClick={() => setWholeRow(row.page, false)} aria-label={`${row.label}: turn all off`}>None</button>
                        </span>
                        <details className="re-info" data-perm-help={row.page}>
                          <summary><Info size={13} aria-hidden="true" /> What these switches do{fixed.length ? ` · ${fixed.length} fixed rule${fixed.length > 1 ? "s" : ""}` : ""}</summary>
                          <dl>
                            <div><dt>Can open</dt><dd>{PAGE_HELP[row.page] || row.label}</dd></div>
                            {acts.map((a) => (
                              <div key={a}><dt>{actionLabel(row.module, a)}</dt><dd>{actionHelp(row.module, a) || "—"}</dd></div>
                            ))}
                          </dl>
                          {fixed.length > 0 && (
                            <div className="re-fixed" data-fixed-rules={row.page}>
                              <div className="re-fixed-head"><Lock size={12} aria-hidden="true" /> Fixed rules — no switch changes these</div>
                              <ul>{fixed.map((f) => <li key={f.text}><b>{f.text}:</b> {f.who}</li>)}</ul>
                            </div>
                          )}
                        </details>
                      </div>
                    );
                  })}
                    </div>
                  ))}
                  {searchRows(pageQuery).length === 0 && (
                    <div className="re-empty">No page or permission matches “{pageQuery}”. <button type="button" className="re-link" onClick={() => setPageQuery("")}>Clear search</button></div>
                  )}
                </div>
                <p className="re-muted re-foot-note">The database enforces these rules too; hiding a page here is not the only lock.</p>
              </section>
            </div>

            {/* Footer: unsaved-changes bar */}
            <div className={`re-bar${dirty ? " is-dirty" : ""}`} data-unsaved={dirty ? "true" : "false"}>
              <span className="re-bar-msg" aria-live="polite">{dirty ? "Unsaved changes" : "No changes"}</span>
              <div className="re-bar-btns">
                <button onClick={() => setShowModal(false)} className="re-btn">Cancel</button>
                {dirty && <button onClick={discardChanges} className="re-btn">Discard</button>}
                <button onClick={handleSave} disabled={!editForm.label.trim() || (isNew && !newRoleKey.trim())} className="re-btn re-primary">
                  {isNew ? "Create Role" : "Save Changes"}
                </button>
              </div>
            </div>
          </div>
        </RoleDialog>
      )}

      {/* Reset to Defaults confirm (in-app, not window.confirm) */}
      {resetConfirm && (
        <RoleDialog role="alertdialog" label="Reset all roles?" data-reset-roles-confirm className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(15,20,28,0.14)", backdropFilter: "blur(4px)" }}
             onClick={(e) => e.target === e.currentTarget && setResetConfirm(false)}>
          <div className="w-full max-w-sm rounded-2xl p-6 mx-4" style={{ background: "#ffffff", border: "1px solid rgba(239,68,68,0.25)", boxShadow: "0 32px 80px rgba(15,20,28,0.18)" }}>
            <div className="text-center">
              <div className="text-3xl mb-3">⚠️</div>
              <h3 className="font-bold text-sm mb-2" style={{ color: "var(--text-strong)" }}>Are you sure?</h3>
              <p className="text-xs text-slate-600">Reset all roles to default permissions? This changes every role's access.</p>
            </div>
            <div className="flex gap-2.5 mt-6">
              <button onClick={() => setResetConfirm(false)}
                className="flex-1 py-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 transition-all"
                style={{ background: "rgba(26,31,46,0.05)", border: "1px solid rgba(26,31,46,0.1)" }}>
                Cancel
              </button>
              <button onClick={() => { setResetConfirm(false); handleReset(); }}
                className="flex-1 py-2 rounded-lg text-xs font-semibold transition-all"
                style={{ background: "#dc2626", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
                Reset all roles
              </button>
            </div>
          </div>
        </RoleDialog>
      )}

      {/* Delete Confirm */}
      {deleteConfirm && (
        <RoleDialog role="alertdialog" label="Delete role?" className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(15,20,28,0.14)", backdropFilter: "blur(4px)" }}>
          <div className="w-full max-w-sm rounded-2xl p-6 mx-4" style={{ background: "#ffffff", border: "1px solid rgba(239,68,68,0.25)", boxShadow: "0 32px 80px rgba(15,20,28,0.18)" }}>
            <div className="text-center">
              <div className="text-3xl mb-3">⚠️</div>
              <h3 className="font-bold text-sm mb-2" style={{ color: "var(--text-strong)" }}>Delete Role?</h3>
              <p className="text-xs text-slate-600">Delete role <span className="font-semibold" style={{ color: "var(--text-strong)" }}>{roles[deleteConfirm]?.label}</span>? Users with this role will lose access.</p>
            </div>
            <div className="flex gap-2.5 mt-6">
              <button onClick={() => setDeleteConfirm(null)}
                className="flex-1 py-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 transition-all"
                style={{ background: "rgba(26,31,46,0.05)", border: "1px solid rgba(26,31,46,0.1)" }}>
                Cancel
              </button>
              <button onClick={() => handleDelete(deleteConfirm)}
                className="flex-1 py-2 rounded-lg text-xs font-semibold transition-all"
                style={{ background: "#dc2626", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
                Delete role
              </button>
            </div>
          </div>
        </RoleDialog>
      )}
    </div>
  );
}

// fix/roles-dialog-focus (2026-12-15): the role editor, "Reset all roles?" and "Delete role?"
// pop-ups did not take keyboard focus (Tab walked through the page behind the backdrop) and
// focus was lost on close. Same behaviour as every other ERP pop-up now (useDialogFocus):
// focus moves to the first field / button inside, Tab stays inside, focus returns to the
// button that opened it. Esc is still handled by the page (see the effect at the top).
export function RoleDialog({ role = "dialog", label, children, ...rest }) {
  const ref = useRef(null);
  useDialogFocus(ref);
  return <div ref={ref} role={role} aria-modal="true" aria-label={label} {...rest}>{children}</div>;
}

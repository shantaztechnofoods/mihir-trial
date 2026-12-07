import React, { useState, useEffect, useRef, useCallback } from "react";
import { PageHeader } from "../../shared/components/PageHeader.jsx";
import "./usersRoles.css";
import { useAuth } from "../../auth/AuthContext.jsx";
import { hashPassword, getRoleLabel, getRoleColor, fetchAllUsers, updateUserDepartments, updateUserProfile, mapSupabaseUser } from "../../auth/authStore.js";
import { passwordError, planUserEdit, canEditStatus, canManageLogins, summariseEdit, MIN_PASSWORD_LENGTH, SUPER_ADMIN_ONLY_NOTE } from "../../auth/userEditLogic.js";
import { normalizeUsername, cleanUsernameInput, usernameRuleError, departmentRuleError, errorField, roleChoices } from "../../auth/userRules.js";
import { DEPARTMENT_SEQUENCE } from "../../utils/handoverLogic.js";
import { makeInFlight, makeLatest } from "../../utils/inFlight.js";
import { appendAuditWithUser } from "../../auth/auditStore.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { adminCreateUser, adminDeactivateUser, adminDeleteUser, adminResetPassword } from "../../stores/adminApi.js";

function genId() {
  return "u_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// The departments a login can belong to. "BOM Issued" is the rack and "Ready"
// is a finished machine; neither is a place where anyone works.
const WORK_DEPARTMENTS = DEPARTMENT_SEQUENCE.filter((d) => d !== "BOM Issued" && d !== "Ready");

// Role given automatically to a Department Staff login (see migration 059): the
// floor permissions of "Production" — Accept, Finish & Transfer, Part Received,
// Work Completed — without issuing BOMs, and nothing administrative.
export const DEPARTMENT_STAFF_ROLE = "dept_staff";

// `kind` is only used when adding: "department" is the short Department Staff
// form (username, password, department); "other" is the full form with a Role.
const EMPTY_FORM = { kind: "department", mobile: "", fullName: "", username: "", password: "", confirm: "", role: "Admin", status: "active", departments: [] };

export default function UserManagementPage({ canDo }) {
  const { currentUser, users, setUsers, roles } = useAuth();
  const [showModal, setShowModal]   = useState(false);
  const [editUser,  setEditUser]    = useState(null);
  const [form,      setForm]        = useState(EMPTY_FORM);
  const [errors,    setErrors]      = useState({});
  const [submitting, setSubmitting] = useState(false);
  const [resetPw,   setResetPw]     = useState({ userId: null, pw: "", confirm: "" });
  const [showResetModal, setShowResetModal] = useState(false);
  const [resetSubmitting, setResetSubmitting] = useState(false);
  const [deleteSubmitting, setDeleteSubmitting] = useState(false);
  const [statusBusyId, setStatusBusyId] = useState(null); // id of user whose status is being toggled
  const [deleteConfirm, setDeleteConfirm]   = useState(null);
  const [search, setSearch]         = useState("");
  const [toast,  setToast]          = useState(null);   // { text, type: 'success' | 'error' }
  const [resetError, setResetError] = useState("");     // shown inside the Reset Password popup
  const [deleteError, setDeleteError] = useState("");   // shown inside the Delete popup
  // One-submit lock (fix/user-management-pro): a double click / double Enter
  // reaches the handler before React re-renders the disabled button, so the
  // lock is a ref, not state. Keys: "form", "reset", "delete:<id>", "status:<id>".
  const lockRef = useRef(null);
  if (!lockRef.current) lockRef.current = makeInFlight();
  const lock = lockRef.current;
  const latestRef = useRef(null);
  if (!latestRef.current) latestRef.current = makeLatest();
  const toastTimer = useRef(null);

  // Esc closes the top popup (same as its ✕ / Cancel), never while it is saving.
  useEffect(() => {
    if (!showModal && !showResetModal && !deleteConfirm) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (deleteConfirm) { if (!deleteSubmitting) setDeleteConfirm(null); return; }
      if (showResetModal) { if (!resetSubmitting) setShowResetModal(false); return; }
      if (showModal) setShowModal(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showModal, showResetModal, deleteConfirm, deleteSubmitting, resetSubmitting]);

  const isSuperAdmin = currentUser?.role === "super_admin";
  // With Supabase on, the admin-* Edge Functions and the users_update policy
  // refuse everyone but a Super Admin, so only a Super Admin sees the login buttons.
  const canManage = canManageLogins({ supabase: isSupabaseEnabled(), isSuperAdmin });

  // Errors stay on screen long enough to read (8 s); successes for 3 s.
  const showToast = (text, type = "success") => {
    setToast({ text, type });
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), type === "error" ? 8000 : 3000);
  };
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);

  // Re-read the user list from the database after every login action (success
  // or failure), so the screen always shows what is really saved. The newest
  // read wins when two overlap. Local mode: the list is already the store.
  const refreshUsers = useCallback(() => {
    if (!isSupabaseEnabled()) return Promise.resolve(null);
    return latestRef.current(fetchAllUsers(), (list) => { if (Array.isArray(list) && list.length) setUsers(list); });
  }, [setUsers]);

  const openAdd = () => {
    setEditUser(null);
    setForm(EMPTY_FORM);
    setErrors({});
    setShowModal(true);
  };

  const openEdit = (user) => {
    setEditUser(user);
    setForm({ kind: "other", mobile: user.mobile || "", fullName: user.fullName || user.username, username: user.username, password: "", confirm: "",
              role: user.role, status: user.status,
              departments: Array.isArray(user.departments) ? user.departments : [] });
    setErrors({});
    setShowModal(true);
  };

  // Minimal validation — only what we can't recover from on the server.
  // Duplicate-username check is the one inline check we keep so the user gets immediate feedback.
  // The same rules the server applies (src/auth/userRules.js ↔ userAdmin.js),
  // checked here first so nothing is sent that the server would refuse.
  const validate = () => {
    const e = {};
    const u = normalizeUsername(form.username);
    if (!editUser) {
      const uErr = usernameRuleError(u);
      if (uErr) e.username = uErr;
    }
    const pwErr = passwordError(form.password, { required: !editUser, confirm: form.confirm, needConfirm: true });
    if (pwErr) e.password = pwErr;
    const dup = users.find((x) => String(x.username || "").toLowerCase() === u && x.id !== editUser?.id);
    if (dup) e.username = `Username "${u}" is already taken. Choose another username.`;
    if (!editUser && form.kind === "department" && (form.departments || []).length !== 1) e.department = "Pick a department";
    if (editUser || form.kind === "other") {
      if (!roleOptions.some((r) => r.value === form.role)) e.role = "Pick a role from the list";
      else {
        const deps = (form.role === "super_admin" || !roleWorksOnFloor) ? [] : (form.departments || []);
        const dErr = departmentRuleError(form.role, deps, WORK_DEPARTMENTS);
        if (dErr) e.department = dErr;
      }
    }
    return e;
  };

  // Put a failed admin call's message under the field it belongs to.
  const showFieldError = (res, fallback) => {
    const field = errorField(res);
    const msg = res?.error || fallback;
    setErrors(field === "form" ? { form: msg } : { [field]: msg });
  };

  // A department login is the department head's login. Saved to
  // users.departments (migration 029), which is what scopes the Machine
  // Tracker's "My work" view to that department's machines.
  const persistDepartments = async (userId, departments) => {
    const res = await updateUserDepartments(userId, departments);
    if (res && res.success === false) {
      showToast(res.error || "Could not save departments", "error");
      return false;
    }
    setUsers((prev) => prev.map((u) => u.id === userId ? { ...u, departments: [...departments] } : u));
    return true;
  };

  const handleSave = () => lock.run("form", saveForm);

  const saveForm = async () => {
    const e = validate();
    if (Object.keys(e).length) { setErrors(e); return; }
    setErrors({});
    setSubmitting(true);
    try {
      if (editUser && isSupabaseEnabled()) {
        // Each part is saved for real and the list changes only after the
        // database / Edge Function says yes; a failure keeps the old values.
        const username = editUser.username;
        // Your own login and a Super Admin login are never enabled / disabled
        // from here (canEditStatus inside planUserEdit; the server refuses it too).
        const plan = planUserEdit(editUser, form, { currentUserId: currentUser?.id });
        const steps = [];
        if (plan.profilePatch) {
          const res = await updateUserProfile(editUser.id, plan.profilePatch);
          if (!res.success) {
            setErrors({ form: res.error || "Could not save the user" });
            showToast(`Not saved: ${res.error || "unknown error"}`, "error");
            refreshUsers();
            return;
          }
          setUsers((prev) => prev.map((u) => u.id === editUser.id ? { ...u, ...plan.localPatch } : u));
          appendAuditWithUser({
            type: "user_edit", module: "User Mgmt", action: `User Updated: ${username}`, ref: editUser.id,
            oldValue: { role: editUser.role, fullName: editUser.fullName, mobile: editUser.mobile, departments: editUser.departments || [] },
            newValue: plan.localPatch,
          });
          steps.push({ label: "Details", ok: true });
        }
        if (plan.statusChange) {
          const res = await adminDeactivateUser({ userId: editUser.id, status: plan.statusChange });
          if (res.success) setUsers((prev) => prev.map((u) => u.id === editUser.id ? { ...u, status: plan.statusChange } : u));
          steps.push({ label: "Status", ok: !!res.success, error: res.error });
        }
        if (plan.passwordChange) {
          const res = await adminResetPassword({ userId: editUser.id, newPassword: form.password });
          if (!res.success) setErrors({ password: res.error || "Password not changed" });
          steps.push({ label: "Password", ok: !!res.success, error: res.error });
        }
        const sum = summariseEdit(username, steps);
        if (!steps.length) { showToast(`No changes for ${username}`); setShowModal(false); return; }
        showToast(sum.text, sum.type);
        refreshUsers();
        if (sum.type === "error") { setErrors((prev) => ({ ...prev, form: sum.text })); return; }   // keep the form open so the owner sees what failed
      } else if (editUser) {
        const username = form.username.trim().toLowerCase();
        const fullName = (form.fullName || "").trim() || username;
        const oldSnap = { mobile: editUser.mobile, username: editUser.username, role: editUser.role, status: editUser.status };
        const status = canEditStatus(editUser, currentUser?.id) ? form.status : editUser.status;
        const newSnap = { mobile: form.mobile.trim(), username, role: form.role, status };
        setUsers((prev) => prev.map((u) => u.id !== editUser.id ? u : {
          ...u, ...newSnap, fullName, departments: [...(form.departments || [])],
          ...(form.password ? { password: hashPassword(form.password) } : {}),
        }));
        appendAuditWithUser({
          type: "user_edit", module: "User Mgmt",
          action: `User Updated: ${username}`,
          ref: editUser.id, oldValue: oldSnap, newValue: newSnap,
          details: { passwordChanged: !!form.password },
        });
        showToast(`Updated ${username}`);
      } else if (isSupabaseEnabled()) {
        const username = normalizeUsername(form.username);
        const staff = form.kind === "department";
        const res = await adminCreateUser({
          username, password: form.password,
          mobile: staff ? "" : form.mobile.trim(),
          roleKey: staff ? DEPARTMENT_STAFF_ROLE : form.role,
          status: staff ? "active" : form.status,
          departments: staff ? form.departments : (roleWorksOnFloor ? form.departments : []),
        });
        if (!res.success) {
          console.error("[UserManagement] create-user failed:", res);
          // The message goes under the field it is about (server `field`, else
          // the text: /password/i.test(res.error) → Password, …); anything
          // else (network, time-out, not deployed) shows above the buttons.
          showFieldError(res, "Could not create the user. Please try again.");
          showToast(`Not created: ${res.error || "please try again"}`, "error");
          refreshUsers();   // a time-out may still have created it — show the truth
          return;
        }
        // Show the new login at once (the server returns the saved row), then
        // re-read the whole list.
        if (res.user) {
          const row = mapSupabaseUser(res.user);
          setUsers((prev) => prev.some((u) => u.id === row.id) ? prev.map((u) => u.id === row.id ? row : u) : [...prev, row]);
        }
        const list = await fetchAllUsers(); if (Array.isArray(list) && list.length) setUsers(list);
        // Older admin-create-user deployments did not save departments; only
        // then is this second write needed (it is skipped when they match).
        const created = (list || []).find((u) => u.username === username) || (res.user ? mapSupabaseUser(res.user) : null);
        const savedDepts = [...(created?.departments || [])].sort().join("|");
        if (created && form.departments.length && (form.kind === "department" || roleWorksOnFloor) && savedDepts !== [...form.departments].sort().join("|")) {
          await persistDepartments(created.id, form.departments);
          appendAuditWithUser({
            type: "user_create", module: "User Mgmt",
            action: `Departments set for ${username}: ${form.departments.join(", ")}`,
            ref: created.id, newValue: { departments: form.departments },
          });
        }
        showToast(`Created ${username}`);
      } else {
        const username = normalizeUsername(form.username);
        const staff = form.kind === "department";
        const newUser = {
          id: genId(), username, fullName: username,
          mobile: staff ? "" : form.mobile.trim(), password: hashPassword(form.password),
          role: staff ? DEPARTMENT_STAFF_ROLE : form.role, status: staff ? "active" : form.status, lastLogin: null,
          departments: [...form.departments],
        };
        setUsers((prev) => [...prev, newUser]);
        appendAuditWithUser({
          type: "user_create", module: "User Mgmt",
          action: `User Created: ${username}`, ref: newUser.id,
          newValue: { username, role: newUser.role, status: newUser.status, mobile: newUser.mobile, departments: newUser.departments },
        });
        showToast(`Created ${username}`);
      }
      setShowModal(false);
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = (user) => lock.run(`delete:${user?.id}`, () => deleteUser(user));

  const deleteUser = async (user) => {
    // GUARD: prevent duplicate concurrent invocations (idempotency)
    if (deleteSubmitting) return;
    if (user.role === "super_admin") return;
    setDeleteSubmitting(true);
    setDeleteError("");
    try {
      if (isSupabaseEnabled()) {
        console.log("[UserManagement] delete user", { id: user.id, username: user.username });
        const res = await adminDeleteUser({ userId: user.id });
        console.log("[UserManagement] adminDeleteUser response", res);
        if (!res.success) {
          // Do NOT touch local state on failure — operator sees the row stayed = the delete didn't happen
          showToast(`Delete failed: ${res.error}`, "error");
          setDeleteError(res.error || "Could not delete. Please try again.");
          refreshUsers();
          if (res.code === "user_missing") setDeleteConfirm(null);
          return;
        }
        // SUCCESS — remove from local list IMMEDIATELY (don't wait for a refetch)
        // This guarantees the row disappears the moment the API confirms.
        setUsers((prev) => prev.filter((u) => u.id !== user.id));
        // Background sync to catch any other concurrent changes (best-effort, non-blocking)
        refreshUsers();
        if (res.note && res.note !== "User fully deleted") {
          console.warn("[UserManagement] delete note:", res.note);
        }
      } else {
        setUsers((prev) => prev.filter((u) => u.id !== user.id));
        appendAuditWithUser({
          type: "user_delete", module: "User Mgmt",
          action: `User Deleted: ${user.username}`,
          ref: user.id,
          oldValue: { username: user.username, role: user.role, status: user.status },
        });
      }
      showToast(`Deleted ${user.username}`);
      setDeleteConfirm(null);
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleToggleStatus = (user) => lock.run(`status:${user?.id}`, () => toggleStatus(user));

  const toggleStatus = async (user) => {
    // Idempotency: same user can't toggle twice while in flight
    if (statusBusyId === user.id) return;
    if (user.role === "super_admin") return;
    const newStatus = user.status === "active" ? "disabled" : "active";
    setStatusBusyId(user.id);
    // Optimistic UI update
    setUsers((prev) => prev.map((u) => u.id !== user.id ? u : { ...u, status: newStatus }));
    try {
      if (isSupabaseEnabled()) {
        const res = await adminDeactivateUser({ userId: user.id, status: newStatus });
        if (!res.success) {
          setUsers((prev) => prev.map((u) => u.id !== user.id ? u : { ...u, status: user.status }));
          showToast(`Status change failed: ${res.error}`, "error");
          refreshUsers();
          return;
        }
        refreshUsers();
        if (res.warning) { showToast(res.warning, "error"); return; }
      } else {
        appendAuditWithUser({
          type: newStatus === "disabled" ? "user_disabled" : "user_enabled",
          module: "User Mgmt",
          action: `User ${newStatus === "disabled" ? "Disabled" : "Enabled"}: ${user.username}`,
          ref: user.id, oldValue: { status: user.status }, newValue: { status: newStatus },
        });
      }
      showToast(newStatus === "disabled" ? `${user.username} is disabled — this login cannot sign in now` : `${user.username} is enabled — this login can sign in again`);
    } finally {
      setStatusBusyId(null);
    }
  };

  const openReset = (user) => {
    setResetPw({ userId: user.id, pw: "", confirm: "" });
    setResetSubmitting(false);
    setResetError("");
    setShowResetModal(true);
  };

  const handleResetPassword = () => lock.run("reset", resetPassword);

  const resetPassword = async () => {
    // GUARD: prevent duplicate concurrent invocations (the #1 cause of multi-click symptom)
    if (resetSubmitting) return;
    if (passwordError(resetPw.pw, { required: true, confirm: resetPw.confirm, needConfirm: true })) return;
    setResetSubmitting(true);                          // disable button immediately
    setResetError("");
    try {
      const user = users.find((u) => u.id === resetPw.userId);
      if (isSupabaseEnabled()) {
        const res = await adminResetPassword({ userId: resetPw.userId, newPassword: resetPw.pw });
        if (!res.success) {
          showToast(`Reset failed: ${res.error}`, "error");
          setResetError(res.error || "Password not changed. Please try again.");
          refreshUsers();
          if (res.code === "user_missing") setShowResetModal(false);
          return;
        }
      } else {
        setUsers((prev) => prev.map((u) => u.id !== resetPw.userId ? u : { ...u, password: hashPassword(resetPw.pw) }));
        appendAuditWithUser({
          type: "user_password_reset", module: "User Mgmt",
          action: `Password Reset (admin): ${user?.username || resetPw.userId}`,
          ref: resetPw.userId,
        });
      }
      showToast(`New password saved for ${user?.username || ""} — they sign in with it from now on`);
      setShowResetModal(false);
    } finally {
      setResetSubmitting(false);
    }
  };

  // Super Admin once (the roles table also has a super_admin row).
  const roleOptions = roleChoices(roles);
  // You cannot change the role of your own login (status: canEditStatus).
  const isEditingSelf = !!editUser && editUser.id === currentUser?.id;

  // A department only means something for a role that can work a machine
  // through the handover chain. Read it off the role itself rather than
  // hard-coding role names, so a custom role created in Role Management
  // behaves correctly too.
  const roleWorksOnFloor = (() => {
    if (form.role === "super_admin") return false;
    const r = roles?.[form.role];
    const m = r?.actions?.machines;
    return !!(m && (m.finishTransfer || m.accept));
  })();

  const filtered = users.filter((u) =>
    !search ||
    String(u.username || "").toLowerCase().includes(search.toLowerCase()) ||
    getRoleLabel(u, roles).toLowerCase().includes(search.toLowerCase())
  );

  const fmtDate = (iso) => {
    if (!iso) return "—";
    try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; }
  };

  const inputCls = "w-full px-3 py-2 rounded-lg text-sm placeholder-slate-400 outline-none transition-all";
  const inputStyle = { background: "#ffffff", border: "1px solid rgba(26,31,46,0.14)", color: "#111827" };

  return (
    <div className="um-page flex-1 flex flex-col overflow-hidden">
      {/* Toast */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-[60] flex items-center gap-3 px-4 py-3 rounded-xl shadow-2xl"
             style={{
               background: toast.type === "error" ? "rgba(239,68,68,0.15)" : "rgba(34,197,94,0.15)",
               border: `1px solid ${toast.type === "error" ? "rgba(239,68,68,0.4)" : "rgba(34,197,94,0.4)"}`,
               color: toast.type === "error" ? "#dc2626" : "#15803d",
               animation: "slideUp 0.2s ease both",
             }}>
          <span>{toast.type === "error" ? "❌" : "✅"}</span>
          <span className="text-xs font-semibold">{toast.text}</span>
        </div>
      )}

      {/* Header */}
      <PageHeader title="User Management" subtitle={`${users.length} user${users.length !== 1 ? "s" : ""} in the system`}>
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search users" placeholder="Search users…"
            className="um-search px-3 py-1.5 rounded-lg text-xs placeholder-slate-400 outline-none w-full sm:w-44"
            style={inputStyle} />
          {!canManage && (
            <span className="text-[11px] font-semibold text-slate-500" role="note">{SUPER_ADMIN_ONLY_NOTE}</span>
          )}
          {canManage && (isSuperAdmin || canDo?.("users", "create")) && (
            <button onClick={openAdd}
              className="um-act px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all"
              style={{ background: "#2640B0", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
              + Add User
            </button>
          )}
        </PageHeader>

      {/* Table */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-4">
        <div className="rounded-xl overflow-x-auto" style={{ border: "1px solid rgba(26,31,46,0.07)" }}>
          <table className="w-full text-xs um-table" style={{ minWidth: 720 }}>
            <thead>
              <tr style={{ background: "rgba(26,31,46,0.04)", borderBottom: "1px solid rgba(26,31,46,0.07)" }}>
                <th className="px-4 py-3 text-left font-semibold text-slate-600">Username</th>
                <th className="px-4 py-3 text-left font-semibold text-slate-600">Mobile</th>
                <th className="px-4 py-3 text-left font-semibold text-slate-600">Role</th>
                <th className="px-4 py-3 text-left font-semibold text-slate-600">Status</th>
                <th className="px-4 py-3 text-left font-semibold text-slate-600">Last Login</th>
                <th className="px-4 py-3 text-right font-semibold text-slate-600">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((user) => {
                const rLabel = getRoleLabel(user, roles);
                const rColor = getRoleColor(user, roles);
                const isSelf = user.id === currentUser?.id;
                const isSA   = user.role === "super_admin";
                return (
                  <tr key={user.id} style={{ borderBottom: "1px solid rgba(26,31,46,0.05)" }}
                      onMouseEnter={(e) => e.currentTarget.style.background = "rgba(26,31,46,0.04)"}
                      onMouseLeave={(e) => e.currentTarget.style.background = ""}>
                    <td data-label="User" className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <div className="w-7 h-7 rounded-full flex items-center justify-center text-[10px] font-black text-slate-900 flex-shrink-0"
                             style={{ background: `linear-gradient(135deg,${rColor}80,${rColor}40)` }}>
                          {user.username.slice(0, 2).toUpperCase()}
                        </div>
                        <div className="font-mono font-semibold" style={{ color: "var(--text-strong)" }}>{user.username}</div>
                      </div>
                    </td>
                    <td data-label="Mobile" className="px-4 py-3 text-slate-600">{user.mobile || "—"}</td>
                    <td data-label="Role" className="px-4 py-3">
                      <span className="um-role-chip px-2 py-0.5 rounded-full text-[10px] font-semibold" style={{ background: rColor + "22", color: rColor, "--chip": rColor }}>{rLabel}</span>
                    </td>
                    <td data-label="Status" className="px-4 py-3">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${user.status === "active" ? "text-emerald-400" : "text-slate-500"}`}
                            style={{ background: user.status === "active" ? "rgba(52,211,153,0.12)" : "rgba(148,163,184,0.12)" }}>
                        {user.status === "active" ? "Active" : "Disabled"}
                      </span>
                    </td>
                    <td data-label="Last Login" className="px-4 py-3 text-slate-500">{fmtDate(user.lastLogin)}</td>
                    <td data-label="Actions" className="um-actions px-4 py-3">
                      <div className="flex items-center gap-1.5 justify-end">
                        {canManage && (isSuperAdmin || canDo?.("users", "edit")) && (
                          <button onClick={() => openEdit(user)}
                            className="um-act px-2.5 py-1 rounded-lg text-[10px] font-medium text-slate-600 hover:text-slate-900 transition-all"
                            style={{ background: "rgba(26,31,46,0.06)", border: "1px solid rgba(26,31,46,0.1)" }}>
                            Edit
                          </button>
                        )}
                        {canManage && (isSuperAdmin || canDo?.("users", "edit")) && (
                          <button onClick={() => openReset(user)}
                            className="um-act px-2.5 py-1 rounded-lg text-[10px] font-medium text-blue-700 hover:text-blue-900 transition-all"
                            style={{ background: "rgba(46, 80, 214,0.08)", border: "1px solid rgba(46, 80, 214,0.2)" }}>
                            Reset PW
                          </button>
                        )}
                        {!isSelf && !isSA && canManage && (isSuperAdmin || canDo?.("users", "edit")) && (
                          <button onClick={() => handleToggleStatus(user)}
                            disabled={statusBusyId === user.id}
                            className={`um-act px-2.5 py-1 rounded-lg text-[10px] font-medium transition-all ${user.status === "active" ? "text-amber-700 hover:text-amber-900" : "text-emerald-700 hover:text-emerald-900"}`}
                            style={{
                              background: user.status === "active" ? "rgba(251,191,36,0.08)" : "rgba(52,211,153,0.08)",
                              border: `1px solid ${user.status === "active" ? "rgba(251,191,36,0.2)" : "rgba(52,211,153,0.2)"}`,
                              opacity: statusBusyId === user.id ? 0.5 : 1,
                              cursor: statusBusyId === user.id ? "wait" : "pointer",
                            }}
                          >
                            {statusBusyId === user.id ? "…" : (user.status === "active" ? "Disable" : "Enable")}
                          </button>
                        )}
                        {!isSelf && !isSA && canManage && (isSuperAdmin || canDo?.("users", "delete")) && (
                          <button onClick={() => { setDeleteError(""); setDeleteConfirm(user); }}
                            className="um-act px-2.5 py-1 rounded-lg text-[10px] font-medium text-red-700 hover:text-red-900 transition-all"
                            style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)" }}>
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr className="um-empty"><td colSpan={6} className="px-4 py-10 text-center text-slate-600 text-xs">No users found</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add/Edit Modal */}
      {showModal && (
        <div role="dialog" aria-modal="true" aria-label={editUser ? "Edit user" : "Add new user"} className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(15,20,28,0.45)", backdropFilter: "blur(4px)" }}
             onClick={(e) => e.target === e.currentTarget && setShowModal(false)}>
          <div className="w-full max-w-md rounded-2xl p-6 mx-4 max-h-[92dvh] overflow-y-auto" style={{ background: "#ffffff", border: "1px solid rgba(26,31,46,0.1)", boxShadow: "0 32px 80px rgba(15,20,28,0.18)" }}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-bold text-sm" style={{ color: "#0f141c" }}>{editUser ? "Edit User" : "Add New User"}</h3>
              <button onClick={() => setShowModal(false)} aria-label="Close" className="text-slate-600 hover:text-slate-900 transition-colors text-lg leading-none">✕</button>
            </div>

            <form onSubmit={(ev) => { ev.preventDefault(); if (!submitting) handleSave(); }} className="space-y-3.5">
              {!editUser && (
                <div className="flex gap-1.5" role="tablist" aria-label="Type of login">
                  {[["department", "Department Staff"], ["other", "Other role"]].map(([k, label]) => (
                    <button key={k} type="button" role="tab" aria-selected={form.kind === k}
                      onClick={() => setForm((f) => ({ ...f, kind: k, departments: [] }))}
                      className="flex-1 text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-all"
                      style={form.kind === k
                        ? { background: "rgba(46, 80, 214,0.12)", border: "1px solid rgba(46, 80, 214,0.5)", color: "#2640B0" }
                        : { background: "rgba(26,31,46,0.04)", border: "1px solid rgba(26,31,46,0.12)", color: "#64748b" }}>
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Username *</label>
                <input value={form.username} autoFocus
                  onChange={(e) => setForm((f) => ({ ...f, username: cleanUsernameInput(e.target.value) }))}
                  placeholder="e.g. mihir or john_doe" className={inputCls + " font-mono"} style={inputStyle}
                  aria-invalid={!!errors.username} autoComplete="off" spellCheck={false}
                  disabled={!!editUser} />
                {editUser && <div className="text-[10px] text-slate-600 mt-1">Username cannot be changed after creation</div>}
                {!editUser && !errors.username && <div className="text-[10px] text-slate-500 mt-1">2–30 characters: small letters, numbers, dot, dash or underscore. This is what the person types to sign in.</div>}
                {errors.username && <div className="text-red-600 text-[10px] mt-1">{errors.username}</div>}
              </div>
              {/* Optional, and never needed to create a login — kept on the edit
                  form so an existing user can still have a number added. */}
              {editUser && (
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Full Name</label>
                  <input value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                    placeholder="e.g. Ramesh Patel" className={inputCls} style={inputStyle} />
                </div>
              )}
              {editUser && (
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Mobile Number</label>
                  <input value={form.mobile} onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))}
                    placeholder="e.g. 9876543210" className={inputCls} style={inputStyle} />
                </div>
              )}
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">
                  {editUser ? "New Password (leave blank to keep current)" : "Password *"}
                </label>
                <input type="password" value={form.password} onChange={(e) => setForm((f) => ({ ...f, password: e.target.value }))}
                  placeholder={editUser ? "Leave blank to keep current" : `At least ${MIN_PASSWORD_LENGTH} characters`} className={inputCls} style={inputStyle} />
              </div>
              {(!editUser || form.password) && (
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Confirm password{editUser ? "" : " *"}</label>
                  <input type="password" value={form.confirm} onChange={(e) => setForm((f) => ({ ...f, confirm: e.target.value }))}
                    placeholder="Repeat password" className={inputCls} style={inputStyle} />
                </div>
              )}
              {errors.password && <div role="alert" className="text-red-600 text-[10px] -mt-2">{errors.password}</div>}
              {(editUser || form.kind === "other") && (
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Role *</label>
                <select value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                  className={inputCls} style={inputStyle} disabled={isEditingSelf} aria-invalid={!!errors.role}>
                  {!roleOptions.some((r) => r.value === form.role) && <option value={form.role} disabled>Pick a role…</option>}
                  {roleOptions.map((r) => (
                    <option key={r.value} value={r.value} style={{ background: "#ffffff" }}>{r.label}</option>
                  ))}
                </select>
                {isEditingSelf && <div className="text-[10px] text-slate-500 mt-1">You cannot change the role of your own login.</div>}
                {errors.role && <div role="alert" className="text-red-600 text-[10px] mt-1">{errors.role}</div>}
              </div>
              )}
              {/* Department(s) this login belongs to. Only meaningful for a role
                  that works on the Machine Tracker: it decides which machines
                  that login opens on. An Admin or Purchase Manager has no
                  department, so the picker is not shown to them at all. */}
              {!editUser && form.kind === "department" && (
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Department *</label>
                <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Department">
                  {WORK_DEPARTMENTS.map((d) => {
                    const on = (form.departments || [])[0] === d;
                    return (
                      <button key={d} type="button" role="radio" aria-checked={on}
                              onClick={() => setForm((f) => ({ ...f, departments: [d] }))}
                              className="text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-all"
                              style={on
                                ? { background: "rgba(46, 80, 214,0.12)", border: "1px solid rgba(46, 80, 214,0.5)", color: "#2640B0" }
                                : { background: "rgba(26,31,46,0.04)", border: "1px solid rgba(26,31,46,0.12)", color: "#64748b" }}>
                        {d}
                      </button>
                    );
                  })}
                </div>
                {errors.department && <div className="text-red-600 text-[10px] mt-1">{errors.department}</div>}
              </div>
              )}
              {(editUser || form.kind === "other") && roleWorksOnFloor && (
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">
                  Department
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {WORK_DEPARTMENTS.map((d) => {
                    const on = (form.departments || []).includes(d);
                    return (
                      <button key={d} type="button"
                              aria-pressed={on}
                              onClick={() => setForm((f) => {
                                const cur = f.departments || [];
                                return { ...f, departments: cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d] };
                              })}
                              className="text-[11px] font-semibold px-3 py-1.5 rounded-lg transition-all"
                              style={on
                                ? { background: "rgba(46, 80, 214,0.12)", border: "1px solid rgba(46, 80, 214,0.5)", color: "#2640B0" }
                                : { background: "rgba(26,31,46,0.04)", border: "1px solid rgba(26,31,46,0.12)", color: "#64748b" }}>
                        {d}
                      </button>
                    );
                  })}
                </div>
                <div className="text-[10px] text-slate-500 mt-1.5">
                  {(form.departments || []).length === 0
                    ? "Pick one — without it this login sees every machine, not just its own."
                    : `This login opens on ${form.departments.join(" and ")} work only.`}
                </div>
                {errors.department && <div role="alert" className="text-red-600 text-[10px] mt-1">{errors.department}</div>}
              </div>
              )}

              {/* A new login is always active. Existing users are enabled and
                  disabled with the button on their row in the list, so the
                  dropdown only duplicated it. */}
              {editUser && canEditStatus(editUser, currentUser?.id) && (
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Status</label>
                  <select value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))}
                    className={inputCls} style={inputStyle}>
                    <option value="active" style={{ background: "#ffffff" }}>Active</option>
                    <option value="disabled" style={{ background: "#ffffff" }}>Disabled</option>
                  </select>
                </div>
              )}

              {errors.form && <div role="alert" className="text-red-600 text-[11px] font-semibold">{errors.form}</div>}
              <div className="flex gap-2.5 pt-2">
                <button type="button" onClick={() => setShowModal(false)} disabled={submitting}
                  className="flex-1 py-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 transition-all"
                  style={{ background: "rgba(26,31,46,0.05)", border: "1px solid rgba(26,31,46,0.1)" }}>
                  Cancel
                </button>
                <button type="submit" disabled={submitting}
                  className="flex-1 py-2 rounded-lg text-xs font-semibold transition-all"
                  style={{
                    background: submitting ? "rgba(38, 64, 176,0.4)" : "#2640B0",
                    boxShadow: submitting ? "none" : "0 4px 12px rgba(38, 64, 176,0.35)",
                    cursor: submitting ? "wait" : "pointer",
                    color: "#ffffff",
                  }}>
                  {submitting ? "Saving…" : (editUser ? "Save Changes" : "Create User")}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {showResetModal && (
        <div role="dialog" aria-modal="true" aria-label="Reset password" className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(15,20,28,0.45)", backdropFilter: "blur(4px)" }}
             onClick={(e) => { if (!resetSubmitting && e.target === e.currentTarget) setShowResetModal(false); }}>
          <div className="w-full max-w-sm rounded-2xl p-6 mx-4" style={{ background: "#ffffff", border: "1px solid rgba(26,31,46,0.1)", boxShadow: "0 32px 80px rgba(15,20,28,0.18)" }}>
            <div className="flex items-center justify-between mb-5">
              <h3 className="font-bold text-sm" style={{ color: "#0f141c" }}>Reset Password</h3>
              <button onClick={() => !resetSubmitting && setShowResetModal(false)} aria-label="Close" className="text-slate-600 hover:text-slate-900 transition-colors text-lg leading-none">✕</button>
            </div>
            <form onSubmit={(ev) => { ev.preventDefault(); ev.stopPropagation(); if (!resetSubmitting) handleResetPassword(); }} className="space-y-3.5">
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">New Password</label>
                <input type="password" autoFocus value={resetPw.pw}
                  onChange={(e) => setResetPw((r) => ({ ...r, pw: e.target.value }))}
                  disabled={resetSubmitting}
                  placeholder="Enter new password" className={inputCls} style={inputStyle} />
              </div>
              <div>
                <label className="block text-[10px] font-semibold text-slate-600 mb-1.5 uppercase tracking-wide">Confirm Password</label>
                <input type="password" value={resetPw.confirm}
                  onChange={(e) => setResetPw((r) => ({ ...r, confirm: e.target.value }))}
                  disabled={resetSubmitting}
                  placeholder="Repeat password" className={inputCls} style={inputStyle} />
                {resetPw.pw && passwordError(resetPw.pw, { required: true, confirm: resetPw.confirm, needConfirm: !!resetPw.confirm }) && (
                  <div className="text-red-600 text-[10px] mt-1">{passwordError(resetPw.pw, { required: true, confirm: resetPw.confirm, needConfirm: !!resetPw.confirm })}</div>
                )}
              </div>
              {resetError && <div role="alert" className="text-red-600 text-[11px] font-semibold">{resetError}</div>}
              <div className="flex gap-2.5 pt-2">
                <button type="button" onClick={() => !resetSubmitting && setShowResetModal(false)} disabled={resetSubmitting}
                  className="flex-1 py-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 transition-all"
                  style={{ background: "rgba(26,31,46,0.05)", border: "1px solid rgba(26,31,46,0.1)", opacity: resetSubmitting ? 0.5 : 1 }}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetSubmitting || !!passwordError(resetPw.pw, { required: true, confirm: resetPw.confirm, needConfirm: true })}
                  onClick={(ev) => {
                    // Belt-and-braces: in addition to <form onSubmit>, run the handler from the
                    // button's onClick too. This guarantees one click triggers the action even if
                    // the form-submit event is intercepted by something else in the React tree.
                    ev.preventDefault();
                    ev.stopPropagation();
                    if (!resetSubmitting && !passwordError(resetPw.pw, { required: true, confirm: resetPw.confirm, needConfirm: true })) {
                      handleResetPassword();
                    }
                  }}
                  className="flex-1 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2"
                  style={{
                    background: "linear-gradient(135deg,#2E50D6,#2640B0)",
                    opacity: (resetSubmitting || !!passwordError(resetPw.pw, { required: true, confirm: resetPw.confirm, needConfirm: true })) ? 0.5 : 1,
                    cursor: resetSubmitting ? "wait" : (!resetPw.pw || resetPw.pw !== resetPw.confirm) ? "not-allowed" : "pointer",
                    color: "#ffffff",
                  }}
                >
                  {resetSubmitting && (
                    <span className="inline-block w-3 h-3 rounded-full animate-spin" style={{ border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff" }} />
                  )}
                  {resetSubmitting ? "Resetting…" : "Reset Password"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirm */}
      {deleteConfirm && (
        <div role="alertdialog" aria-modal="true" aria-label="Delete user?" className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: "rgba(15,20,28,0.45)", backdropFilter: "blur(4px)" }}
             onClick={(e) => { if (!deleteSubmitting && e.target === e.currentTarget) setDeleteConfirm(null); }}>
          <div className="w-full max-w-sm rounded-2xl p-6 mx-4" style={{ background: "#ffffff", border: "1px solid rgba(239,68,68,0.25)", boxShadow: "0 32px 80px rgba(15,20,28,0.18)" }}>
            <div className="text-center">
              <div className="text-3xl mb-3">⚠️</div>
              <h3 className="font-bold text-sm mb-2" style={{ color: "var(--text-strong)" }}>Delete User?</h3>
              <p className="text-xs text-slate-600">Delete <span className="font-mono font-semibold" style={{ color: "var(--text-strong)" }}>{deleteConfirm.username}</span>? This cannot be undone.</p>
              {deleteError && <p role="alert" className="text-[11px] font-semibold text-red-600 mt-3">{deleteError}</p>}
            </div>
            <div className="flex gap-2.5 mt-6">
              <button
                type="button"
                onClick={() => { if (!deleteSubmitting) setDeleteConfirm(null); }}
                disabled={deleteSubmitting}
                className="flex-1 py-2 rounded-lg text-xs font-semibold text-slate-500 hover:text-slate-900 transition-all"
                style={{ background: "rgba(26,31,46,0.05)", border: "1px solid rgba(26,31,46,0.1)", opacity: deleteSubmitting ? 0.5 : 1 }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={(ev) => {
                  // Stop event propagation so it can't bubble to the backdrop click handler
                  ev.preventDefault();
                  ev.stopPropagation();
                  // The idempotency guard inside handleDelete is the authoritative protection;
                  // disabled prop is a UI hint only.
                  if (!deleteSubmitting) handleDelete(deleteConfirm);
                }}
                disabled={deleteSubmitting}
                className="flex-1 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-2"
                style={{
                  background: "#dc2626",
                  boxShadow: deleteSubmitting ? "none" : "0 4px 12px rgba(239,68,68,0.35)",
                  opacity: deleteSubmitting ? 0.6 : 1,
                  cursor: deleteSubmitting ? "wait" : "pointer",
                  color: "#ffffff",
                }}
              >
                {deleteSubmitting && (
                  <span className="inline-block w-3 h-3 rounded-full animate-spin" style={{ border: "2px solid rgba(255,255,255,0.3)", borderTopColor: "#fff" }} />
                )}
                {deleteSubmitting ? "Deleting…" : "Delete"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import React, { useState, useEffect, useRef, useCallback, lazy, Suspense } from "react";
import { PageHeader } from "../../shared/components/PageHeader.jsx";
import "./usersRoles.css";
import { useAuth } from "../../auth/AuthContext.jsx";
import { hashPassword, getRoleLabel, getRoleColor, fetchAllUsers, updateUserDepartments, updateUserProfile, mapSupabaseUser } from "../../auth/authStore.js";
import { passwordError, planUserEdit, canEditStatus, canManageLogins, summariseEdit, MIN_PASSWORD_LENGTH, SUPER_ADMIN_ONLY_NOTE } from "../../auth/userEditLogic.js";
import { normalizeUsername, cleanUsernameInput, usernameRuleError, departmentRuleError, errorField, roleChoices } from "../../auth/userRules.js";
import { DEPARTMENT_SEQUENCE } from "../../utils/handoverLogic.js";
import { makeInFlight, makeLatest } from "../../utils/inFlight.js";
import { settle } from "../../utils/settle.js";
import { appendAuditWithUser } from "../../auth/auditStore.js";
import { sanitizeUserAudit, userCreatedAudit, userDeletedAudit, userStatusAudit, userPasswordAudit } from "./userAudit.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { adminCreateUser, adminDeactivateUser, adminDeleteUser, adminResetPassword } from "../../stores/adminApi.js";
import { generatePassword, loginShareText, lastLoginText, filterUsers } from "../../auth/passwordKit.js";
import { UmDialog, UsernameRules, PasswordFields, CopyButton, LoginDetails, StatusChip, roleHelp, DEPT_HELP } from "./UserMgmtParts.jsx";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { ROLE_PAGE_ROWS, pageSummary } from "../../utils/roleEditor.js";
import { actionLabel, orderedActions } from "../../auth/permissionCatalog.js";
import { Search, UserPlus, KeyRound, Pencil, Ban, RotateCcw, Trash2, CheckCircle2, AlertTriangle, Users } from "lucide-react";
import { failMessage } from "../../utils/failMessage.js";

// Guided Add user cards + summary load on demand (page chunk size budget); warmed up when
// the page opens so the cards are there by the time Add User is pressed (no layout jump).
// The job logic (jobPresets.js) rides in the same on-demand chunk; the page reads it from
// `guided` (the loaded module's `api`). Until it is loaded no job can be picked, so Create waits.
const GUIDED_KIND = "job";   // = jobPresets.GUIDED_KIND (tests/userJobPresets.test.mjs)
const loadGuided = () => importWithReload(() => import("./GuidedJobFields.jsx"));
const GuidedJobFields = lazy(loadGuided);
const GUIDED_CATALOG = Object.freeze({ ROLE_PAGE_ROWS, pageSummary, actionLabel, orderedActions });
const ALL_PAGES = Object.freeze(ROLE_PAGE_ROWS.map((r) => r.page));   // "every page" for the full-access rule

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

// `kind` is only used when adding: "job" (the default since 2027-01-01, owner 09:59) asks
// "What is this person's job?" and fills role + departments from the existing roles
// (jobPresets.js); "department" is the short Department Staff form (username, password,
// department); "other" is the full form with a Role. The role never starts as Admin:
// one careless save must not make a full-access login (owner 2027-01-01 09:59).
const EMPTY_FORM = { kind: GUIDED_KIND, job: "", mobile: "", fullName: "", username: "", password: "", confirm: "", role: "", status: "active", departments: [] };

// A guided "Department worker" is saved exactly like the Department Staff form.
const isStaffForm = (f) => f.kind === "department" || (f.kind === GUIDED_KIND && f.role === DEPARTMENT_STAFF_ROLE);

export default function UserManagementPage({ canDo }) {
  const { currentUser, users, setUsers, roles, usersReady } = useAuth();
  // perf/login-fast-0102 — right after Sign In the list may still be on its way: say so, not "No users found".
  const usersLoading = usersReady === false && users.length === 0;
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
  const [deleteCode, setDeleteCode]   = useState("");   // server code of a refused delete ("has_history" → use Disable)
  // feat/user-mgmt-world-class: look + flow only (who may do what is unchanged).
  const [showPw, setShowPw]           = useState(false);  // Add / Edit form: show the typed password
  const [created, setCreated]         = useState(null);   // { username, password, roleLabel, departments } — shown ONCE
  const [resetStep, setResetStep]     = useState("enter"); // "enter" → "confirm" (names the user) → "done"
  // Owner, 2026-12-15 16:36: a reset signs the user out of every device. null = not
  // reported (local mode); { ok, warning } = what admin-reset-password answered.
  const [resetSignedOut, setResetSignedOut] = useState(null);
  const [resetShow, setResetShow]     = useState(false);
  const [resetFieldError, setResetFieldError] = useState("");
  const [statusConfirm, setStatusConfirm] = useState(null); // the user whose Disable / Enable waits for "yes"
  const [statusError, setStatusError] = useState("");
  // The "shown once" cards ignore taps for a moment, so the second tap of a
  // double tap on Create / Yes cannot close them before anyone has read them.
  const cardShownAt = useRef(0);
  const cardArmed = () => Date.now() - cardShownAt.current > 450;
  const [roleFilter, setRoleFilter]   = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  // One-submit lock (fix/user-management-pro): a double click / double Enter
  // reaches the handler before React re-renders the disabled button, so the
  // lock is a ref, not state. Keys: "form", "reset", "delete:<id>", "status:<id>".
  const lockRef = useRef(null);
  if (!lockRef.current) lockRef.current = makeInFlight();
  const lock = lockRef.current;
  const latestRef = useRef(null);
  if (!latestRef.current) latestRef.current = makeLatest();
  const toastTimer = useRef(null);
  const [guided, setGuided] = useState(null);   // jobPresets api, once the guided chunk is loaded
  useEffect(() => {
    let live = true;
    const warm = () => { loadGuided().then((m) => { if (live && m?.api) setGuided(m.api); }).catch(() => {}); };
    const id = typeof window !== "undefined" && window.requestIdleCallback ? window.requestIdleCallback(warm, { timeout: 1500 }) : setTimeout(warm, 300);
    return () => { live = false; try { if (window.cancelIdleCallback) window.cancelIdleCallback(id); clearTimeout(id); } catch { /* ignore */ } };
  }, []);
  // Add User pressed before the warm-up finished (or it failed offline): load it now.
  useEffect(() => {
    if (!showModal || guided) return undefined;
    let live = true;
    loadGuided().then((m) => { if (live && m?.api) setGuided(m.api); }).catch(() => {});
    return () => { live = false; };
  }, [showModal, guided]);

  // Esc closes the top popup (same as its ✕ / Cancel), never while it is saving.
  useEffect(() => {
    if (!showModal && !showResetModal && !deleteConfirm && !statusConfirm) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      if (statusConfirm) { if (statusBusyId !== statusConfirm.id) setStatusConfirm(null); return; }
      if (deleteConfirm) { if (!deleteSubmitting) setDeleteConfirm(null); return; }
      if (showResetModal) { if (!resetSubmitting) setShowResetModal(false); return; }
      if (showModal) setShowModal(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [showModal, showResetModal, deleteConfirm, deleteSubmitting, resetSubmitting, statusConfirm, statusBusyId]);

  // The generated / typed reset password must not linger in React state once
  // the Reset popup closes (✕, Cancel, Done, Esc, or a refused reset).
  useEffect(() => {
    if (showResetModal) return;
    setResetPw((r) => (r.pw || r.confirm ? { ...r, pw: "", confirm: "" } : r));
  }, [showResetModal]);

  // 2026-12-15 (feat/roles-organize): the same for the Add / Edit form — a typed or
  // generated password used to stay in React state after ✕ / Cancel / Esc / Save
  // until the next Add or Edit opened. Cleared as soon as the form closes.
  useEffect(() => {
    if (showModal) return;
    setForm((f) => (f.password || f.confirm ? { ...f, password: "", confirm: "" } : f));
  }, [showModal]);

  const isSuperAdmin = currentUser?.role === "super_admin";
  const guidedOpts = { isSuperAdmin, allPages: ALL_PAGES };   // full-access jobs: Super Admin only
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
    setShowPw(false);
    setCreated(null);
    setShowModal(true);
  };

  const openEdit = (user) => {
    setEditUser(user);
    setForm({ kind: "other", mobile: user.mobile || "", fullName: user.fullName || user.username, username: user.username, password: "", confirm: "",
              role: user.role, status: user.status,
              departments: Array.isArray(user.departments) ? user.departments : [] });
    setErrors({});
    setShowPw(false);
    setCreated(null);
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
    if (!editUser && form.kind === GUIDED_KIND) {
      const jErr = guided ? guided.jobFormError(form, roles, guidedOpts) : { field: "job", text: "Pick what this person does" };
      if (jErr) e[jErr.field] = jErr.text;
    }
    if (editUser || form.kind === "other" || (form.kind === GUIDED_KIND && !e.job)) {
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
    const res = await settle(updateUserDepartments(userId, departments));
    if (res && res.success === false) {
      showToast(res.error || "Could not save departments", "error");
      return false;
    }
    setUsers((prev) => prev.map((u) => u.id === userId ? { ...u, departments: [...departments] } : u));
    return true;
  };

  // 2026-12-17 (data-safety hunt #1): every User Management write logs through here, in BOTH modes
  // (Supabase and local), after the write succeeded; a password value is never in the row.
  const writeUserAudit = (entry) => appendAuditWithUser(sanitizeUserAudit(entry));

  const handleSave = () => lock.run("form", saveForm);

  const saveForm = async () => {
    const e = validate();
    if (Object.keys(e).length) {
      setErrors(e);
      // Guided form: bring the job cards / department chips into view so the grey tap is never a silent no-op.
      const spot = e.job ? "[data-job-picker]" : (e.department && form.kind === GUIDED_KIND ? "[data-job-depts]" : null);
      if (spot) { try { document.querySelector(spot)?.scrollIntoView({ block: "center", behavior: "smooth" }); } catch { /* ignore */ } }
      return;
    }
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
          writeUserAudit({
            type: "user_edit", module: "User Mgmt", action: `User Updated: ${username}`, ref: editUser.id,
            oldValue: { role: editUser.role, fullName: editUser.fullName, mobile: editUser.mobile, departments: editUser.departments || [] },
            newValue: plan.localPatch,
          });
          steps.push({ label: "Details", ok: true });
        }
        if (plan.statusChange) {
          const res = await adminDeactivateUser({ userId: editUser.id, status: plan.statusChange });
          if (res.success) setUsers((prev) => prev.map((u) => u.id === editUser.id ? { ...u, status: plan.statusChange } : u));
          if (res.success) writeUserAudit(userStatusAudit(editUser, editUser.status, plan.statusChange, "edit"));
          steps.push({ label: "Status", ok: !!res.success, error: res.error });
        }
        if (plan.passwordChange) {
          const res = await adminResetPassword({ userId: editUser.id, newPassword: form.password });
          if (!res.success) setErrors({ password: res.error || "Password not changed" });
          else writeUserAudit(userPasswordAudit(editUser, editUser.id, "edit"));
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
        writeUserAudit({
          type: "user_edit", module: "User Mgmt",
          action: `User Updated: ${username}`,
          ref: editUser.id, oldValue: oldSnap, newValue: newSnap,
          details: { passwordChanged: !!form.password },
        });
        showToast(`Updated ${username}`);
      } else if (isSupabaseEnabled()) {
        const username = normalizeUsername(form.username);
        const staff = isStaffForm(form);
        const sentDepartments = staff ? form.departments : (roleWorksOnFloor ? form.departments : []);   // what the server gets (and the audit logs)
        const res = await adminCreateUser({
          username, password: form.password,
          mobile: staff ? "" : form.mobile.trim(),
          roleKey: staff ? DEPARTMENT_STAFF_ROLE : form.role,
          status: staff ? "active" : form.status,
          departments: sentDepartments,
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
        const madeUser = (list || []).find((u) => u.username === username) || (res.user ? mapSupabaseUser(res.user) : null);
        writeUserAudit(userCreatedAudit({
          id: madeUser?.id, username, role: staff ? DEPARTMENT_STAFF_ROLE : form.role, status: staff ? "active" : form.status,
          mobile: staff ? "" : form.mobile.trim(), departments: [...sentDepartments],
        }));
        // Older admin-create-user deployments did not save departments; only
        // then is this second write needed (it is skipped when they match).
        const created = (list || []).find((u) => u.username === username) || (res.user ? mapSupabaseUser(res.user) : null);
        const savedDepts = [...(created?.departments || [])].sort().join("|");
        if (created && form.departments.length && (isStaffForm(form) || roleWorksOnFloor) && savedDepts !== [...form.departments].sort().join("|")) {
          await persistDepartments(created.id, form.departments);
          writeUserAudit({
            type: "user_create", module: "User Mgmt",
            action: `Departments set for ${username}: ${form.departments.join(", ")}`,
            ref: created.id, newValue: { departments: form.departments },
          });
        }
        showToast(`Created ${username}`);
        cardShownAt.current = Date.now();
        setCreated({ username, password: form.password, roleKey: staff ? DEPARTMENT_STAFF_ROLE : form.role, departments: [...form.departments] });
        return;
      } else {
        const username = normalizeUsername(form.username);
        const staff = isStaffForm(form);
        const newUser = {
          id: genId(), username, fullName: username,
          mobile: staff ? "" : form.mobile.trim(), password: hashPassword(form.password),
          role: staff ? DEPARTMENT_STAFF_ROLE : form.role, status: staff ? "active" : form.status, lastLogin: null,
          departments: [...form.departments],
        };
        setUsers((prev) => [...prev, newUser]);
        writeUserAudit(userCreatedAudit(newUser));
        showToast(`Created ${username}`);
        cardShownAt.current = Date.now();
        setCreated({ username, password: form.password, roleKey: newUser.role, departments: [...newUser.departments] });
        return;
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
    setDeleteCode("");
    try {
      if (isSupabaseEnabled()) {
        console.log("[UserManagement] delete user", { id: user.id, username: user.username });
        const res = await adminDeleteUser({ userId: user.id });
        console.log("[UserManagement] adminDeleteUser response", res);
        if (!res.success) {
          // Do NOT touch local state on failure — operator sees the row stayed = the delete didn't happen
          showToast(failMessage("delete this login", res.error), "error");
          setDeleteError(res.error || "Could not delete. Please try again.");
          setDeleteCode(res.code || "");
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
      }
      writeUserAudit(userDeletedAudit(user));   // both modes, after the delete went through
      showToast(`Deleted ${user.username}`);
      setDeleteConfirm(null);
    } finally {
      setDeleteSubmitting(false);
    }
  };

  const handleToggleStatus = (user) => lock.run(`status:${user?.id}`, () => toggleStatus(user));

  const toggleStatus = async (user) => {
    // Idempotency: same user can't toggle twice while in flight
    if (statusBusyId === user.id) return false;
    if (user.role === "super_admin") return false;
    const newStatus = user.status === "active" ? "disabled" : "active";
    setStatusBusyId(user.id);
    setStatusError("");
    // Optimistic UI update
    setUsers((prev) => prev.map((u) => u.id !== user.id ? u : { ...u, status: newStatus }));
    try {
      if (isSupabaseEnabled()) {
        const res = await adminDeactivateUser({ userId: user.id, status: newStatus });
        if (!res.success) {
          setUsers((prev) => prev.map((u) => u.id !== user.id ? u : { ...u, status: user.status }));
          showToast(failMessage("change the status", res.error), "error");
          setStatusError(res.error || "Not changed. Please try again.");
          refreshUsers();
          return false;
        }
        refreshUsers();
        writeUserAudit(userStatusAudit(user, user.status, newStatus));   // the status changed (a warning below is about sign-out only)
        if (res.warning) { showToast(res.warning, "error"); return true; }
      } else {
        writeUserAudit(userStatusAudit(user, user.status, newStatus));
      }
      showToast(newStatus === "disabled" ? `${user.username} is disabled — this login cannot sign in now` : `${user.username} is enabled — this login can sign in again`);
      return true;
    } finally {
      setStatusBusyId(null);
    }
  };

  const openReset = (user) => {
    setResetPw({ userId: user.id, pw: "", confirm: "" });
    setResetSubmitting(false);
    setResetError("");
    setResetFieldError("");
    setResetStep("enter");
    setResetSignedOut(null);
    setResetShow(false);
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
          showToast(failMessage("reset the password", res.error), "error");
          setResetError(res.error || "Password not changed. Please try again.");
          refreshUsers();
          if (res.code === "user_missing") setShowResetModal(false);
          if (res.field === "password") setResetStep("enter");   // e.g. the sign-in service refused the password: fix it there
          return;
        }
        setResetSignedOut({ ok: res.signedOutEverywhere === true, warning: res.warning || "" });
      } else {
        setUsers((prev) => prev.map((u) => u.id !== resetPw.userId ? u : { ...u, password: hashPassword(resetPw.pw) }));
      }
      writeUserAudit(userPasswordAudit(user, resetPw.userId));   // both modes; never the password itself
      showToast(`New password saved for ${user?.username || ""} — they sign in with it from now on`);
      cardShownAt.current = Date.now();
      setResetStep("done");   // show the new login details once, with Copy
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
    // 2027-01-01 (migration 124): the Production Head may Accept / Finish & Transfer for EVERY department but has no department
    // of his own — no department chips (a department would lock his view and his fits to it).
    if (form.role === "Production Head") return false;
    const r = roles?.[form.role];
    const m = r?.actions?.machines;
    return !!(m && (m.finishTransfer || m.accept));
  })();

  // Search + role + status (feat/user-mgmt-world-class). Display only.
  const roleLabelOf = (u) => getRoleLabel(u, roles);
  const filtered = filterUsers(users, { q: search, role: roleFilter, status: statusFilter, roleLabel: roleLabelOf });
  const activeCount = users.filter((u) => u.status === "active").length;
  const disabledCount = users.length - activeCount;
  const rolesInUse = roleOptions.filter((r) => users.some((u) => u.role === r.value));
  const filtersOn = !!search || roleFilter !== "all" || statusFilter !== "all";
  const clearFilters = () => { setSearch(""); setRoleFilter("all"); setStatusFilter("all"); };

  const fmtDate = (iso) => {
    if (!iso) return "Never signed in";
    try { return new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }); } catch { return iso; }
  };
  // The person's name in sentences ("Ramesh Patel will be signed out…").
  const nameOf = (u) => (u?.fullName && u.fullName !== u.username ? u.fullName : u?.username) || "This person";
  const appUrl = typeof window !== "undefined" ? window.location.origin : "";
  const shareText = (username, password) => loginShareText({ username, password, url: appUrl });

  const usernameTaken = users.filter((x) => x.id !== editUser?.id).map((x) => x.username);
  const formPwReady = !passwordError(form.password, { required: true, confirm: form.confirm, needConfirm: true });
  const formUserReady = !!editUser || !usernameRuleError(normalizeUsername(form.username));
  const resetUser = users.find((u) => u.id === resetPw.userId) || null;
  const resetPwError = passwordError(resetPw.pw, { required: true, confirm: resetPw.confirm, needConfirm: true });

  const generateForForm = () => { const g = generatePassword(); setForm((f) => ({ ...f, password: g, confirm: g })); setShowPw(true); setErrors((e) => ({ ...e, password: undefined })); };
  const generateForReset = () => { const g = generatePassword(); setResetPw((r) => ({ ...r, pw: g, confirm: g })); setResetShow(true); setResetFieldError(""); };
  const resetContinue = () => {
    const err = passwordError(resetPw.pw, { required: true, confirm: resetPw.confirm, needConfirm: true });
    if (err) { setResetFieldError(err); return; }
    setResetFieldError(""); setResetError(""); setResetStep("confirm");
  };
  const askStatus = (user) => { setStatusError(""); setStatusConfirm(user); };
  const confirmStatus = async () => {
    const user = statusConfirm; if (!user) return;
    const done = await handleToggleStatus(user);
    if (done === true) setStatusConfirm(null);
  };
  const closeAdd = () => { setShowModal(false); setCreated(null); };
  const canEditLogins = canManage && (isSuperAdmin || !!canDo?.("users", "edit"));

  // Guided Add user (owner 2027-01-01 09:59 / 10:34). Display + form fill only.
  const guidedJobs = guided ? guided.jobChoices(roles, guidedOpts) : [];
  const guidedOn = !editUser && form.kind === GUIDED_KIND;
  const guidedJob = guidedOn && guided ? guided.jobById(form.job, roles, guidedOpts) : null;
  const guidedWaiting = guidedOn && !guidedJob;
  // Picking a job fills role + departments; an empty password gets a strong one
  // (shown, with Copy), so a floor login is: job · department · username · Create.
  const pickJob = (id) => {
    const g = generatePassword();
    setForm((f) => {
      const next = guided.formForJob(id, f, roles, guidedOpts);
      return next.password || next.confirm ? next : { ...next, password: g, confirm: g };
    });
    setShowPw(true);
    setErrors((e) => ({ ...e, job: undefined, department: undefined, role: undefined, password: undefined }));
  };

  return (
    <div className="um-page flex-1 flex flex-col overflow-hidden">
      {/* Toast */}
      {toast && (
        <div role="status" className={`um-toast ${toast.type === "error" ? "is-bad" : "is-ok"}`}>
          {toast.type === "error" ? <AlertTriangle size={16} aria-hidden="true" /> : <CheckCircle2 size={16} aria-hidden="true" />}
          <span>{toast.text}</span>
        </div>
      )}

      {/* Header */}
      <PageHeader title="User Management" subtitle={`${users.length} login${users.length !== 1 ? "s" : ""} · ${activeCount} active${disabledCount ? ` · ${disabledCount} disabled` : ""}`}>
          {!canManage && (
            <span className="text-[11px] font-semibold text-slate-500" role="note">{SUPER_ADMIN_ONLY_NOTE}</span>
          )}
          {canManage && (isSuperAdmin || canDo?.("users", "create")) && (
            <button onClick={openAdd} className="um-act um-btn um-btn-pri btn-primary-brand">
              <UserPlus size={16} aria-hidden="true" /> Add User
            </button>
          )}
        </PageHeader>

      {/* Find: search · status chips · role */}
      <div className="um-toolbar">
        <label className="um-searchbox">
          <Search size={16} aria-hidden="true" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search users" placeholder="Search name, username or department"
            className="um-search" type="search" autoComplete="off" />
        </label>
        <div className="um-seg" role="group" aria-label="Show logins">
          {[["all", "All", users.length], ["active", "Active", activeCount], ["disabled", "Disabled", disabledCount]].map(([k, label, n]) => (
            <button key={k} type="button" aria-pressed={statusFilter === k} onClick={() => setStatusFilter(k)} className="um-seg-btn" data-status-filter={k}>
              {label}<span className="um-count">{n}</span>
            </button>
          ))}
        </div>
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} aria-label="Filter by role" className="um-select">
          <option value="all">All roles</option>
          {rolesInUse.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
        </select>
      </div>

      {/* List */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pb-6">
        <div className="um-card rounded-xl overflow-x-auto">
          <table className="w-full um-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Role</th>
                <th>Status</th>
                <th>Last login</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((user) => {
                const rLabel = getRoleLabel(user, roles);
                const rColor = getRoleColor(user, roles);
                const isSelf = user.id === currentUser?.id;
                const isSA   = user.role === "super_admin";
                const active = user.status === "active";
                const depts  = Array.isArray(user.departments) ? user.departments : [];
                return (
                  <tr key={user.id} className={active ? "" : "is-off"}>
                    <td data-label="User">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="um-avatar" style={{ "--chip": rColor }} aria-hidden="true">{user.username.slice(0, 2).toUpperCase()}</div>
                        <div className="min-w-0">
                          <div className="um-uname font-mono">{user.username}</div>
                          <div className="um-sub">
                            {user.fullName && user.fullName !== user.username ? user.fullName : ""}
                            {isSelf && <span className="um-you">You</span>}
                            {user.mobile ? <span className="um-mob">{user.mobile}</span> : null}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td data-label="Role">
                      <span className="um-role-chip" style={{ "--chip": rColor }}>{rLabel}</span>
                      {depts.length > 0 && <div className="um-sub">{depts.join(", ")}</div>}
                    </td>
                    <td data-label="Status"><StatusChip active={active} /></td>
                    <td data-label="Last login" className="um-when">
                      <span title={user.lastLogin ? fmtDate(user.lastLogin) : "Never signed in"}>{lastLoginText(user.lastLogin)}</span>
                    </td>
                    <td data-label="Actions" className="um-actions">
                      <div className="um-acts">
                        {canManage && (isSuperAdmin || canDo?.("users", "edit")) && (
                          <button onClick={() => openEdit(user)} className="um-act um-btn um-btn-ghost">
                            <Pencil size={14} aria-hidden="true" /> Edit
                          </button>
                        )}
                        {canManage && (isSuperAdmin || canDo?.("users", "edit")) && (
                          <button onClick={() => openReset(user)} className="um-act um-btn um-btn-ghost">
                            <KeyRound size={14} aria-hidden="true" /> Reset password
                          </button>
                        )}
                        {!isSelf && !isSA && canManage && (isSuperAdmin || canDo?.("users", "edit")) && (
                          <button onClick={() => askStatus(user)} disabled={statusBusyId === user.id}
                            className={`um-act um-btn ${active ? "um-btn-warn" : "um-btn-ok"}`}>
                            {active ? <Ban size={14} aria-hidden="true" /> : <RotateCcw size={14} aria-hidden="true" />}
                            {statusBusyId === user.id ? "Saving…" : (active ? "Disable" : "Enable")}
                          </button>
                        )}
                        {!isSelf && !isSA && canManage && (isSuperAdmin || canDo?.("users", "delete")) && (
                          <button onClick={() => { setDeleteError(""); setDeleteCode(""); setDeleteConfirm(user); }}
                            className="um-act um-btn um-btn-dangerghost" aria-label={`Delete ${user.username}`}>
                            <Trash2 size={14} aria-hidden="true" /> <span>Delete</span>
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr className="um-empty"><td colSpan={5}>
                  <div className="um-empty-box">
                    <Users size={28} aria-hidden="true" />
                    <b>{filtersOn ? "No logins match" : usersLoading ? "Loading logins…" : "No users found"}</b>
                    <span>{filtersOn ? "Try another word, or show every login." : usersLoading ? "One moment." : "Press Add User to make the first login."}</span>
                    {filtersOn && <button type="button" className="um-btn um-btn-ghost" onClick={clearFilters}>Show all logins</button>}
                  </div>
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit — and, after Create, the login details shown once */}
      {showModal && (created ? (
        <UmDialog label="Login ready" title="Login ready" tone="ok" onClose={() => { if (cardArmed()) closeAdd(); }} backdropClose={false}
          icon={<CheckCircle2 size={22} />}
          subtitle={`Give these to ${created.username}. The password is shown only now.`}
          footer={<>
            <button type="button" className="um-btn um-btn-ghost" onClick={() => { if (!cardArmed()) return; setCreated(null); setForm(EMPTY_FORM); setErrors({}); setShowPw(false); }}>Add another</button>
            <button type="button" className="um-btn um-btn-pri" onClick={() => { if (cardArmed()) closeAdd(); }}>Done</button>
          </>}>
          <div data-created-card>
            <LoginDetails username={created.username} password={created.password} note="Keep it private. They can sign in now." />
            <div className="um-created-meta">
              <span className="um-role-chip" style={{ "--chip": getRoleColor({ role: created.roleKey }, roles) }}>{getRoleLabel({ role: created.roleKey }, roles)}</span>
              {created.departments.length > 0 && <span className="um-sub">{created.departments.join(", ")}</span>}
            </div>
            <CopyButton text={() => shareText(created.username, created.password)} className="um-btn um-btn-pri um-btn-block" />
          </div>
        </UmDialog>
      ) : (
        <UmDialog bare label={editUser ? "Edit user" : "Add new user"} onClose={() => !submitting && setShowModal(false)} busy={submitting}
          title={editUser ? `Edit ${editUser.username}` : "Add new user"}
          subtitle={editUser ? "Change details, role or password. The username stays the same." : "Make a username and password for one person."}>
            <form onSubmit={(ev) => { ev.preventDefault(); if (!submitting) handleSave(); }} className="um-dlg-form" noValidate>
             <div className="um-dlg-body">
              {!editUser && (
                <div className="um-field">
                  <div className="um-tabs" role="tablist" aria-label="Type of login">
                    {[[GUIDED_KIND, "By job"], ["department", "Department Staff"], ["other", "Other role"]].map(([k, label]) => (
                      <button key={k} type="button" role="tab" aria-selected={form.kind === k} data-kind={k}
                        onClick={() => setForm((f) => (f.kind === k ? f : { ...f, kind: k, job: "", role: "", departments: [] }))} className="um-tab">
                        {label}
                      </button>
                    ))}
                  </div>
                  <p className="um-help">{form.kind === GUIDED_KIND
                    ? "Pick the job. The role and what this login can do fill in by themselves."
                    : form.kind === "department"
                    ? "For a floor worker. They see only the machines of their department."
                    : "For office staff and heads: Admin, Purchase, Store, Production and others."}</p>
                </div>
              )}
              {!editUser && form.kind === GUIDED_KIND && (
                <>
                  <SafeBoundary name="user-guided">
                    <Suspense fallback={<div className="um-jobs-wait" aria-busy="true">Loading jobs…</div>}>
                      <GuidedJobFields jobs={guidedJobs} job={guidedJob} form={form} errors={errors} roles={roles}
                        roleLabel={guidedJob ? getRoleLabel({ role: guidedJob.role }, roles) : ""}
                        workDepartments={WORK_DEPARTMENTS} deptHelp={DEPT_HELP} onPick={pickJob} catalog={GUIDED_CATALOG}
                        onToggleDept={(d) => { setForm((f) => ({ ...f, departments: guided.toggleJobDepartment(f.job, f.departments, d, roles, guidedOpts) })); setErrors((x) => ({ ...x, department: undefined })); }} />
                    </Suspense>
                  </SafeBoundary>
                </>
              )}
              <div className="um-field">
                <label htmlFor="um-username" className="um-label">Username{editUser ? "" : " *"}</label>
                <input id="um-username" value={form.username} autoFocus={!editUser && form.kind !== GUIDED_KIND}
                  onChange={(e) => setForm((f) => ({ ...f, username: cleanUsernameInput(e.target.value) }))}
                  placeholder="e.g. ramesh or ramesh.p" className="um-input um-mono"
                  aria-invalid={!!errors.username} autoComplete="off" autoCapitalize="none" spellCheck={false}
                  disabled={!!editUser} />
                {editUser && <div className="um-help">Username cannot be changed after creation.</div>}
                {!editUser && <p className="um-help">This is what the person types to sign in.</p>}
                {!editUser && <UsernameRules value={form.username} taken={usernameTaken} />}
                {errors.username && <div role="alert" className="um-err">{errors.username}</div>}
              </div>
              {/* Optional, and never needed to create a login — kept on the edit
                  form so an existing user can still have a number added. */}
              {editUser && (
                <div className="um-field">
                  <label htmlFor="um-fullname" className="um-label">Full name</label>
                  <input id="um-fullname" value={form.fullName} onChange={(e) => setForm((f) => ({ ...f, fullName: e.target.value }))}
                    placeholder="e.g. Ramesh Patel" className="um-input" />
                </div>
              )}
              {editUser && (
                <div className="um-field">
                  <label htmlFor="um-mobile" className="um-label">Mobile Number</label>
                  <input id="um-mobile" value={form.mobile} onChange={(e) => setForm((f) => ({ ...f, mobile: e.target.value }))}
                    placeholder="e.g. 9876543210" className="um-input" inputMode="tel" />
                </div>
              )}
              <PasswordFields idBase="um-pw"
                label={editUser ? "New password" : "Password"} confirmLabel="Confirm password"
                required={!editUser} showConfirm={!editUser || !!form.password}
                placeholder={editUser ? "Leave blank to keep the current password" : `At least ${MIN_PASSWORD_LENGTH} characters`}
                value={form.password} confirm={form.confirm} username={form.username}
                onChange={(pw, c) => setForm((f) => ({ ...f, password: pw, confirm: c }))}
                show={showPw} onToggleShow={() => setShowPw((v) => !v)} onGenerate={generateForForm}
                error={errors.password} />
              {!editUser && (
                <CopyButton text={() => shareText(form.username, form.password)} disabled={!formUserReady || !formPwReady}
                  className="um-btn um-btn-ghost um-btn-block" />
              )}
              {(editUser || form.kind === "other") && (
              <div className="um-field">
                <label htmlFor="um-role" className="um-label">Role *</label>
                <select id="um-role" value={form.role} onChange={(e) => setForm((f) => ({ ...f, role: e.target.value }))}
                  className="um-input" disabled={isEditingSelf} aria-invalid={!!errors.role}>
                  {!roleOptions.some((r) => r.value === form.role) && <option value={form.role} disabled>Pick a role…</option>}
                  {roleOptions.map((r) => (
                    <option key={r.value} value={r.value}>{r.label}</option>
                  ))}
                </select>
                <p className="um-help">{roleHelp(form.role, roles)}</p>
                {isEditingSelf && <div className="um-help">You cannot change the role of your own login.</div>}
                {errors.role && <div role="alert" className="um-err">{errors.role}</div>}
              </div>
              )}
              {/* Department(s) this login belongs to. Only meaningful for a role
                  that works on the Machine Tracker: it decides which machines
                  that login opens on. An Admin or Purchase Manager has no
                  department, so the picker is not shown to them at all. */}
              {!editUser && form.kind === "department" && (
              <div className="um-field">
                <span className="um-label" id="um-dept-label">Department *</span>
                <div className="um-chips" role="radiogroup" aria-labelledby="um-dept-label">
                  {WORK_DEPARTMENTS.map((d) => {
                    const on = (form.departments || [])[0] === d;
                    return (
                      <button key={d} type="button" role="radio" aria-checked={on}
                              onClick={() => setForm((f) => ({ ...f, departments: [d] }))} className="um-chip">
                        {d}
                      </button>
                    );
                  })}
                </div>
                <p className="um-help">{(form.departments || [])[0]
                  ? `${DEPT_HELP[form.departments[0]] || ""} This login opens on ${form.departments[0]} work only.`.trim()
                  : "Choose the one department this person works in."}</p>
                {errors.department && <div role="alert" className="um-err">{errors.department}</div>}
              </div>
              )}
              {(editUser || form.kind === "other") && roleWorksOnFloor && (
              <div className="um-field">
                <span className="um-label" id="um-depts-label">Department</span>
                <div className="um-chips" role="group" aria-labelledby="um-depts-label">
                  {WORK_DEPARTMENTS.map((d) => {
                    const on = (form.departments || []).includes(d);
                    return (
                      <button key={d} type="button"
                              aria-pressed={on}
                              onClick={() => setForm((f) => {
                                const cur = f.departments || [];
                                return { ...f, departments: cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d] };
                              })}
                              className="um-chip">
                        {d}
                      </button>
                    );
                  })}
                </div>
                <p className="um-help">
                  {(form.departments || []).length === 0
                    ? "Pick one — without it this login sees every machine, not just its own."
                    : `This login opens on ${form.departments.join(" and ")} work only.`}
                  {form.role === DEPARTMENT_STAFF_ROLE && (form.departments || []).length > 1 && (
                    <span data-multi-dept-help> They pick one department at a time in the left menu.</span>
                  )}
                </p>
                {errors.department && <div role="alert" className="um-err">{errors.department}</div>}
              </div>
              )}

              {/* A new login is always active. Existing users are enabled and
                  disabled with the button on their row in the list, so the
                  dropdown only duplicated it. */}
              {editUser && canEditStatus(editUser, currentUser?.id) && (
                <div className="um-field">
                  <label htmlFor="um-status" className="um-label">Status</label>
                  <select id="um-status" value={form.status} onChange={(e) => setForm((f) => ({ ...f, status: e.target.value }))} className="um-input">
                    <option value="active">Active</option>
                    <option value="disabled">Disabled</option>
                  </select>
                </div>
              )}

              {errors.form && <div role="alert" className="um-err um-err-box">{errors.form}</div>}
             </div>
              <div className="um-dlg-foot">
                <button type="button" onClick={() => setShowModal(false)} disabled={submitting} className="um-btn um-btn-ghost">
                  Cancel
                </button>
                {/* Guided: grey until a job is picked (aria-disabled, still tappable: a tap
                    shows "Pick what this person does" at the job cards instead of doing nothing). */}
                <button type="submit" disabled={submitting} className={`um-btn um-btn-pri${guidedWaiting ? " is-waiting" : ""}`} aria-busy={submitting}
                  aria-disabled={guidedWaiting || undefined} data-create-user>
                  {submitting && <span className="um-spin" aria-hidden="true" />}
                  {submitting ? "Saving…" : (editUser ? "Save Changes" : "Create User")}
                </button>
              </div>
            </form>
        </UmDialog>
      ))}

      {/* Reset password: new password → "are you sure" naming the person → details shown once */}
      {showResetModal && (
        <UmDialog bare label="Reset password" busy={resetSubmitting} onClose={() => !resetSubmitting && (resetStep !== "done" || cardArmed()) && setShowResetModal(false)} backdropClose={resetStep !== "done"}
          tone={resetStep === "done" ? "ok" : ""}
          icon={resetStep === "done" ? <CheckCircle2 size={22} /> : <KeyRound size={20} />}
          title={resetStep === "done" ? "Password changed" : resetStep === "confirm" ? `Change ${resetUser?.username || "this"}'s password?` : `New password for ${resetUser?.username || "this login"}`}
          subtitle={resetStep === "done" ? `Give the new password to ${resetUser?.username || "them"}. It is shown only now.`
            : resetStep === "confirm" ? null : "Make a new password, then share it with them."}>
          {resetStep === "enter" && (
            <form onSubmit={(ev) => { ev.preventDefault(); ev.stopPropagation(); resetContinue(); }} className="um-dlg-form" noValidate>
              <div className="um-dlg-body">
                <PasswordFields idBase="um-rpw" label="New password" confirmLabel="Confirm password" autoFocus
                  value={resetPw.pw} confirm={resetPw.confirm} username={resetUser?.username || ""}
                  onChange={(pw, c) => { setResetPw((r) => ({ ...r, pw, confirm: c })); setResetFieldError(""); }}
                  show={resetShow} onToggleShow={() => setResetShow((v) => !v)} onGenerate={generateForReset}
                  placeholder={`At least ${MIN_PASSWORD_LENGTH} characters`} error={resetFieldError} />
                <CopyButton text={() => shareText(resetUser?.username || "", resetPw.pw)} disabled={!!resetPwError}
                  className="um-btn um-btn-ghost um-btn-block" />
                {resetError && <div role="alert" className="um-err um-err-box">{resetError}</div>}
              </div>
              <div className="um-dlg-foot">
                <button type="button" onClick={() => setShowResetModal(false)} className="um-btn um-btn-ghost">Cancel</button>
                <button type="submit" className="um-btn um-btn-pri">Next: confirm</button>
              </div>
            </form>
          )}
          {resetStep === "confirm" && (
            <form onSubmit={(ev) => { ev.preventDefault(); ev.stopPropagation(); if (!resetSubmitting && !resetPwError) handleResetPassword(); }} className="um-dlg-form" data-reset-confirm>
              <div className="um-dlg-body">
                <p className="um-text">
                  <b>{nameOf(resetUser)}</b>'s old password stops working at once. Next time, they sign in with the new password.
                </p>
                <div className="um-callout">On the next screen you can copy the new login and give it to them.</div>
                {resetError && <div role="alert" className="um-err um-err-box">{resetError}</div>}
              </div>
              <div className="um-dlg-foot">
                <button type="button" onClick={() => { setResetError(""); setResetStep("enter"); }} disabled={resetSubmitting} className="um-btn um-btn-ghost">Back</button>
                <button type="submit" disabled={resetSubmitting || !!resetPwError} className="um-btn um-btn-pri" aria-busy={resetSubmitting}>
                  {resetSubmitting && <span className="um-spin" aria-hidden="true" />}
                  {resetSubmitting ? "Changing…" : "Yes, change password"}
                </button>
              </div>
            </form>
          )}
          {resetStep === "done" && (
            <>
              <div className="um-dlg-body">
                <LoginDetails username={resetUser?.username || ""} password={resetPw.pw} note="The old password no longer works." />
                {resetSignedOut && (resetSignedOut.ok || resetSignedOut.warning) && (
                  <div className="um-callout" role="status" data-reset-signed-out={resetSignedOut.ok ? "yes" : "unconfirmed"}>
                    {resetSignedOut.ok ? `${nameOf(resetUser)} has been signed out on all devices.` : resetSignedOut.warning}
                  </div>
                )}
                <CopyButton text={() => shareText(resetUser?.username || "", resetPw.pw)} className="um-btn um-btn-pri um-btn-block" />
              </div>
              <div className="um-dlg-foot">
                <button type="button" className="um-btn um-btn-pri" onClick={() => { if (cardArmed()) setShowResetModal(false); }}>Done</button>
              </div>
            </>
          )}
        </UmDialog>
      )}

      {/* Disable / Enable — in-page "are you sure", naming the person and what happens */}
      {statusConfirm && (() => {
        const u = users.find((x) => x.id === statusConfirm.id) || statusConfirm;
        const disabling = u.status === "active";
        const busy = statusBusyId === u.id;
        return (
          <UmDialog alert dataAttr="data-status-confirm" label={disabling ? "Disable user?" : "Enable user?"} busy={busy}
            onClose={() => setStatusConfirm(null)} tone={disabling ? "warn" : "ok"}
            icon={disabling ? <Ban size={20} /> : <RotateCcw size={20} />}
            title={disabling ? `Disable ${u.username}?` : `Enable ${u.username}?`}
            footer={<>
              <button type="button" className="um-btn um-btn-ghost" disabled={busy} onClick={() => setStatusConfirm(null)}>Cancel</button>
              <button type="button" className={`um-btn ${disabling ? "um-btn-warnsolid" : "um-btn-pri"}`} disabled={busy} aria-busy={busy} onClick={confirmStatus}>
                {busy && <span className="um-spin" aria-hidden="true" />}
                {busy ? "Saving…" : (disabling ? "Disable login" : "Enable login")}
              </button>
            </>}>
            <p className="um-text">
              {disabling
                ? <><b>{nameOf(u)}</b> will be signed out on all devices and cannot log in.</>
                : <><b>{nameOf(u)}</b> can log in again with their current password.</>}
            </p>
            <p className="um-help">{disabling ? "Their work and history stay. You can enable this login again at any time." : "Their role and department stay the same."}</p>
            {statusError && <div role="alert" className="um-err um-err-box">{statusError}</div>}
          </UmDialog>
        );
      })()}

      {/* Delete Confirm */}
      {deleteConfirm && (() => {
        const u = deleteConfirm;
        const refused = deleteCode === "has_history" || deleteCode === "history_lookup";
        const live = users.find((x) => x.id === u.id) || u;
        return (
          <UmDialog alert label="Delete user?" busy={deleteSubmitting} onClose={() => setDeleteConfirm(null)} tone="bad"
            icon={refused ? <Ban size={20} /> : <Trash2 size={20} />}
            title={refused ? `${u.username} cannot be deleted` : `Delete ${u.username}?`}
            footer={refused ? <>
              <button type="button" className="um-btn um-btn-ghost" onClick={() => setDeleteConfirm(null)}>Close</button>
              {live.status === "active" && canEditLogins && (
                <button type="button" className="um-btn um-btn-warnsolid" onClick={() => { setDeleteConfirm(null); askStatus(live); }}>
                  <Ban size={15} aria-hidden="true" /> Disable instead
                </button>
              )}
            </> : <>
              <button type="button" onClick={() => { if (!deleteSubmitting) setDeleteConfirm(null); }} disabled={deleteSubmitting} className="um-btn um-btn-ghost">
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
                aria-busy={deleteSubmitting}
                className="um-btn um-btn-danger"
              >
                {deleteSubmitting && <span className="um-spin" aria-hidden="true" />}
                {deleteSubmitting ? "Deleting…" : "Delete"}
              </button>
            </>}>
            {refused ? (
              <p className="um-text"><b>Use Disable</b> instead: {nameOf(u)} cannot log in, and the history keeps their name.</p>
            ) : (
              <>
                <p className="um-text">This removes the login of <b>{nameOf(u)}</b> for good. It cannot be undone.</p>
                <p className="um-help">A login that has done any work cannot be deleted. Use Disable for it instead.</p>
              </>
            )}
            {deleteError && <p role="alert" className="um-err um-err-box">{deleteError}</p>}
          </UmDialog>
        );
      })()}
    </div>
  );
}

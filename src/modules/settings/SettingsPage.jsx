// src/modules/settings/SettingsPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useRef } from "react";
import { useTabIndicator } from "../../shared/motion/useTabIndicator.js";
import { LeadIcon, LeadLabel } from "../../shared/components/LeadIcon.jsx";
import { SETTINGS_TAB_MODULE } from "../../utils/modules.js";
import { readDeptWorkflowSettings, writeDeptWorkflowSettings, formatDuration, canConfigureDept } from "../../utils/handoverLogic.js";
import { canEditWorkDays, upcomingOffDays, setWorkingDay, keepWorkCalendar } from "../../utils/workDays.js";
import { POSettings } from "../order-pipeline/index.js";
import { REPORT_LANGS, canEditReportMaster } from "../reports/index.js";
import { AdminCleanupPanel } from "./AdminCleanupPanel.jsx";
import { ChecklistAdminPanel } from "./ChecklistAdminPanel.jsx";
import { DeptEmployeesRow, EmployeeMembersPanel } from "./EmployeeMembersPanel.jsx";
import { DepartmentHeadsPanel } from "./DepartmentHeadsPanel.jsx";
import { ModulesPanel } from "./ModulesPanel.jsx";
import { DriveBackupPanel } from "./DriveBackupPanel.jsx";
import { ReportMasterPanel } from "./ReportMasterPanel.jsx";
import { SLabel, Section, Toggle } from "./settingsUi.jsx";
import { APP_BUILD } from "../../shared/buildInfo.js";
import { csvCell } from "../../utils/csvSafe.js"; // no spreadsheet formulas in CSV (16-owasp #9)
import { DataHealthPanel } from "../../shared/components/DataHealthPanel.jsx";
import { SETTINGS_DEFAULTS } from "../../shared/settingsDefaults.js";
import { OrgGroup } from "../../shared/ui/OrgLayout.jsx";
import { SignaturePad } from "../../shared/ui/SignaturePad.jsx";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import { ThemeSwitch } from "../../shared/ui/ThemeSwitch.jsx";
import SaveMorph from "./SaveMorph.jsx";
import { readHapticPref, writeHapticPref, tapHaptic } from "../../utils/haptics.js";
import "./settings.css";
import { extraLocalBackupKeys } from "./backupData.js"; // fix/backup-residuals (11-7)
import { localIsoDate } from "../../stores/localDate.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { getSupabase } from "../../supabase/client.js";
import { canWriteSuperAdminOnly, DEPT_MEMBERS_SUPER_ADMIN_ONLY_NOTE } from "../../auth/userEditLogic.js";
import { collectSupabaseBackup, readActiveItems, itemRowsToCsvRows, failureText, canBackupData } from "./backupData.js";
import { mergeFormOntoLive, parseBase } from "./settingsMerge.js";
import { imageFileProblem } from "./imageUpload.js";
import { appendAuditWithUser } from "../../auth/auditStore.js";
import { failReason } from "../../utils/failMessage.js";

export function SettingsPage({ settings: initialSettings = SETTINGS_DEFAULTS, onSave, isSuperAdmin = false, canDo = () => true, onRegisterSignature, currentUser = null,
  // Phase B — checklist admin props (optional)
  checklistTemplates = [], onCreateChecklistTemplate, onUpdateChecklistTemplate, onDeleteChecklistTemplate,
  // Migration 029 — department-wise employee assignment (optional)
  allUsers = [], onSaveUserDepartments,
  // 2026-12-06 — mark an off day as a working day (App.handleSetWorkingDay)
  onSetWorkingDay = null,
  // Scoped view — when provided, only show matching tabs and start on initialTab
  initialTab = "company", restrictTabs = null, pageTitle = "Settings",
  // Admin Data Cleanup (migration 051) — optional
  machineLog = [], onAdminCleanup,
  // Go-live module switch — optional (absent ⇒ every tab, no Modules tab)
  moduleOn = null, onSaveModules = null,
  // 2026-12-05 — data health self-check row (Super Admin / Admin; null otherwise)
  dataHealth = null, onNavigate = null, canView = null }) {
  // Snapshot of the last KNOWN-PERSISTED settings — used for the dirty-state pill
  // ("Unsaved changes") so operators see they need to click Save. Updated only after
  // a save round-trips successfully.
  const lastSavedSnapshotRef = useRef(JSON.stringify(initialSettings));
  const [saveError, setSaveError] = useState("");   // surfaces Supabase upsert failures
  const [settings, setSettings] = useState(() => ({ ...SETTINGS_DEFAULTS, ...initialSettings }));
  const [hapticOn, setHapticOn] = useState(() => readHapticPref());
  // 2026-11-04 (fix/live-sync) — settings saved on another screen arrive here
  // live. The form adopts them only while it is untouched since the last value
  // it took; an edit in progress is never overwritten.
  const formBaseRef = useRef(JSON.stringify({ ...SETTINGS_DEFAULTS, ...initialSettings }));
  const formNowRef = useRef(settings);
  formNowRef.current = settings;
  useEffect(() => {
    const incoming = { ...SETTINGS_DEFAULTS, ...initialSettings };
    const inJson = JSON.stringify(incoming);
    const nowJson = JSON.stringify(formNowRef.current);
    if (nowJson === inJson) { formBaseRef.current = inJson; return; }
    if (nowJson !== formBaseRef.current) return;      // operator is editing
    formBaseRef.current = inJson;
    lastSavedSnapshotRef.current = JSON.stringify(initialSettings);
    setSettings(incoming);
  }, [initialSettings]);
  // tabPick = the tab the user chose; `tab` (below) = the one actually shown, which is
  // always a visible tab (a module switched OFF elsewhere hides its tab and its content).
  const [tabPick,  setTab]      = useState(initialTab);  // Settings tab: company | po | inventory | notifications | data
  const tabBarRef = useRef(null);
  useTabIndicator(tabBarRef, tabPick, { variant: "line" });   // motion3: underline slides
  const [saved,    setSaved]    = useState(false);
  const [backupOk, setBackupOk] = useState(false);
  // Data & Backup: progress while the database is read, and a red line when a table fails.
  const [backupBusy, setBackupBusy] = useState("");      // "" | "backup" | "excel"
  const [backupProgress, setBackupProgress] = useState("");
  const [backupError, setBackupError] = useState("");
  const [excelOk, setExcelOk] = useState(false);
  const logoRef = useRef(null);

  const upd = (key, val) => setSettings((prev) => ({ ...prev, [key]: val }));

  const handleLogoUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const problem = imageFileProblem(file, 600 * 1024);   // same 600 KB limit as the Company tab logo
    if (problem) { alert(problem); e.target.value = ""; return; }
    const reader = new FileReader();
    reader.onload = (ev) => upd("logo", ev.target.result);
    reader.readAsDataURL(file);
  };

  // 2026-12-07 (hunt: reports/settings) — a save sends the live settings with only the
  // keys this form changed on top (settingsMerge.js), so a dirty form can no longer put
  // back a key another admin saved meanwhile. Nothing saved elsewhere → exactly the form.
  const onTopOfLive = (form) => {
    const base = parseBase(formBaseRef.current);
    if (!base) return form;
    const live = { ...SETTINGS_DEFAULTS, ...initialSettings };
    if (JSON.stringify(live) === formBaseRef.current) return form;
    return mergeFormOntoLive(form, base, live);
  };

  // keepEditsAfterFailedSave (2026-12-17, hunt #5): a refused save is now rolled back in the app
  // (rollbackSettings), so the stored values come back as `initialSettings`. The form's base goes
  // back to what it was before this save, so the live-sync effect above sees "operator is editing"
  // and keeps what was typed (with the red error and Unsaved pill) for a retry — as before.
  // Save now AWAITS the result. Success → green "✅ Saved!" + snapshot updates.
  // Failure → red banner with the error so operators know the company didn't persist.
  // Optional latest-po payload lets the explicit "Save Company" button persist with the
  // current edits even before React has flushed the local state update.
  const handleSave = async (latestPo) => {
    setSaveError("");
    const baseBefore = formBaseRef.current;   // hunt #5: see keepEditsAfterFailedSave
    const form = latestPo ? { ...settings, po: latestPo } : settings;
    const next = onTopOfLive(form);   // only the keys this form changed; others stay as saved elsewhere
    if (latestPo || next !== form) setSettings(next);  // commit any pending po edits before persistence
    const res = await onSave?.(next);
    if (res && res.success === false) {
      formBaseRef.current = baseBefore;   // keepEditsAfterFailedSave
      setSaveError(res.error || "Save failed. Please retry.");
      return;
    }
    lastSavedSnapshotRef.current = JSON.stringify(next);
    formBaseRef.current = JSON.stringify(next);   // the form's starting copy = what was just saved (a later clear / change back is a real edit)
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  };

  // Persist ONE settings key straight away, without waiting for the page-level
  // "Save Changes" button.
  //
  // Most of this page is a form: you type a GST number, you scan the rest, you
  // press Save. Leaving on a half-typed field should lose it. But a few panels
  // are not forms — each row is a finished record. Adding eight factory workers
  // and watching the list say "8 employees configured", each with an Active
  // badge, reads as saved. It wasn't: the per-row Save only touched local state,
  // and a reload dropped all eight (found 2026-10-29). That is data loss, not a
  // forgotten draft, so those panels persist per row and say so.
  const persistPatch = async (key, value) => {
    setSaveError("");
    const baseBefore = formBaseRef.current;   // hunt #5: see keepEditsAfterFailedSave
    const next = onTopOfLive({ ...settings, [key]: value });
    setSettings(next);
    const res = await onSave?.(next);
    if (res && res.success === false) {
      formBaseRef.current = baseBefore;   // keepEditsAfterFailedSave
      setSaveError(res.error || "Save failed. Please retry.");
      return { success: false, error: res.error };
    }
    lastSavedSnapshotRef.current = JSON.stringify(next);
    formBaseRef.current = JSON.stringify(next);   // the form's starting copy = what was just saved (a later clear / change back is a real edit)
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
    return { success: true };
  };

  // 2026-12-06 — "Working day" toggle on an upcoming off day. Saved at once
  // (no Save Changes needed); the form copy follows so a later Save keeps it.
  const [workDayBusy, setWorkDayBusy] = useState("");
  const applyWorkingDay = async (date, on) => {
    if (!onSetWorkingDay || workDayBusy) return;
    setSaveError(""); setWorkDayBusy(date);
    try {
      const res = await onSetWorkingDay(date, on, "settings");
      if (res && res.success === false) { setSaveError(res.error || "Could not save the working day. Please retry."); return; }
      const heads = setWorkingDay(settings, date, on);
      setSettings((prev) => ({ ...prev, departmentHeads: heads }));
      try { const snap = JSON.parse(lastSavedSnapshotRef.current); lastSavedSnapshotRef.current = JSON.stringify({ ...snap, departmentHeads: heads }); } catch { /* snapshot unreadable — dirty pill shows */ }
    } finally { setWorkDayBusy(""); }
  };

  const downloadBlob = (blob, name) => {
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a); a.click();
    document.body.removeChild(a); URL.revokeObjectURL(url);
  };

  // 2026-12-06 — Supabase mode reads every table fresh from the database first
  // (read-only, paged; backupData.js). The file downloads only when every table
  // was read; otherwise a red line names the tables that failed. Local mode keeps
  // the localStorage file, as before.
  // A full copy of the company data: any role that can open Settings (as before
  // #406; canBackupData), and every attempt is written to the audit log.
  const canBackup = canBackupData(currentUser);
  const handleBackup = async () => {
    if (backupBusy) return;
    if (!canBackup) { setBackupError("Sign in to download a backup."); return; }
    setBackupError(""); setBackupOk(false);
    if (isSupabaseEnabled()) {
      setBackupBusy("backup");
      const res = await collectSupabaseBackup(getSupabase(), {
        onProgress: ({ done, total, label }) => setBackupProgress(label ? `Reading ${label} (${done + 1} of ${total})…` : ""),
      });
      setBackupBusy(""); setBackupProgress("");
      if (!res.ok) {
        setBackupError(failureText(res.failed));
        appendAuditWithUser({ type: "data_backup_failed", module: "Settings", action: `Full backup failed: ${res.failed.map((f) => f.label).join(", ")}`, ref: "backup" });
        return;
      }
      downloadBlob(new Blob([JSON.stringify(res.backup, null, 2)], { type: "application/json" }), `ERP_Backup_${localIsoDate()}.json`);
      const rows = Object.values(res.backup.counts || {}).reduce((n, c) => n + c, 0);
      appendAuditWithUser({ type: "data_backup_downloaded", module: "Settings", action: `Downloaded full backup (${Object.keys(res.backup.counts || {}).length} tables, ${rows.toLocaleString("en-IN")} rows)`, ref: "backup", newValue: res.backup.counts });
      setBackupOk(true); setTimeout(() => setBackupOk(false), 2500);
      return;
    }
    const keys = ["erp_items","erp_pos","erp_vendors","erp_bomdefs","erp_outward","erp_inward","erp_pending","erp_followups","erp_machines","erp_audit","erp_settings"];
    keys.push(...extraLocalBackupKeys(localStorage, keys)); // audit 11-7: Machine Tracker history, signatures, archived items
    const backup = { exportedAt: new Date().toISOString(), version: "1.0", data: {} };
    keys.forEach((k) => {
      try { backup.data[k] = JSON.parse(localStorage.getItem(k) || "null"); } catch {}
    });
    downloadBlob(new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" }), `ERP_Backup_${localIsoDate()}.json`);
    appendAuditWithUser({ type: "data_backup_downloaded", module: "Settings", action: "Downloaded backup (this device's saved data)", ref: "backup" });
    setBackupOk(true); setTimeout(() => setBackupOk(false), 2500);
  };

  const handleExportExcel = async () => {
    if (backupBusy) return;
    setBackupError(""); setExcelOk(false);
    const headers = ["Category","Code","Name","Stock","Min Stock","Unit","Status","Last Rate (₹)","Location"];
    let rows;
    if (isSupabaseEnabled()) {
      setBackupBusy("excel"); setBackupProgress("Reading items…");
      const client = getSupabase();
      const res = client ? await readActiveItems(client) : { error: "not connected" };
      setBackupBusy(""); setBackupProgress("");
      if (res.error) { setBackupError(failureText([{ label: "Items" }])); return; }
      rows = itemRowsToCsvRows(res.rows);
    } else {
      try {
        const rawItems = JSON.parse(localStorage.getItem("erp_items") || "{}");
        rows = Object.entries(rawItems).flatMap(([cat, list]) =>
          (list || []).map((i) => [cat, i.code, i.name, i.stock, i.min, i.unit, i.status, i.lastPurchaseRate || 0, i.location || ""])
        );
      } catch {
        setBackupError("Could not read the saved items on this device.");
        return;
      }
    }
    const csv = [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");
    downloadBlob(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8;" }), `Inventory_Export_${localIsoDate()}.csv`);
    setExcelOk(true); setTimeout(() => setExcelOk(false), 2500);
  };

  const inpCls = "w-full bg-white border border-slate-200 rounded-lg px-4 py-2.5 text-[13px] text-[#111827] placeholder-slate-400 outline-none focus:border-blue-500/40 transition-colors";

  // SLabel / Toggle / Section are hoisted to module scope (above SETTINGS_DEFAULTS).
  // Defining them inside this component remounted every <Section> subtree on each
  // keystroke (new function identity per render), which stole focus from inputs.

  // Settings tabs — compact, professional, no long scroll.
  // The legacy single-company section (companyName/gst/phone/email/address/logo on the
  // top-level settings object) was superseded by the multi-company PO Settings; the PDF
  // and WhatsApp flows read from settings.po.companies, not the legacy fields. Hidden
  // from UI; the legacy fields stay on the settings object for backward compat.
  // Dirty = working-copy diverges from the last-saved snapshot. Drives the orange pill
  // on the Save button so operators see they need to click Save before navigating away.
  // Inline compute (cheap; the settings object is small).
  const isDirty = JSON.stringify(settings) !== lastSavedSnapshotRef.current;

  const SETTINGS_TABS = [
    { id: "company",       label: "🏭 Company",        desc: "Multiple companies + active selection" },
    { id: "po",            label: "🧾 Purchase Order", desc: "Template, T&C, declaration" },
    { id: "inventory",     label: "📦 Inventory",      desc: "Currency + low-stock rules" },
    { id: "department",    label: "🔧 Department Workflow Settings", desc: "Deadlines & HOLD rules · employees per department · working calendar" },
    { id: "checklists",    label: "📋 Department Checklists", desc: "Department checklists — what each department must check" },
    { id: "employees",     label: "👥 Employees",            desc: "Manage display names for factory workers" },
    { id: "reports",       label: "📄 Report Settings",      desc: "Logo, company line, PDF language" },
    { id: "reportMaster",  label: "📑 Report Master",        desc: "What each report shows · who can open it" },
    { id: "notifications", label: "🔔 Notifications",  desc: "WhatsApp / email alerts" },
    { id: "data",          label: "💾 Data & Backup",  desc: "Export + backup" },
    ...(isSuperAdmin && onSaveModules ? [{ id: "modules", label: "🧩 Modules", desc: "Turn whole modules on / off (super admin)" }] : []),
  ];
  // Tabs of a switched-OFF module (Purchase Order, Inventory, WhatsApp alerts) hide with it.
  const moduleTabs = typeof moduleOn === "function" ? SETTINGS_TABS.filter((t) => !SETTINGS_TAB_MODULE[t.id] || moduleOn(SETTINGS_TAB_MODULE[t.id])) : SETTINGS_TABS;
  const visibleTabs = restrictTabs ? moduleTabs.filter((t) => restrictTabs.includes(t.id)) : moduleTabs;
  const activeTab = visibleTabs.find((t) => t.id === tabPick) || visibleTabs[0] || { id: "", label: "", desc: "" };
  const tab = activeTab.id;

  return (
    <div className="flex-1 overflow-y-auto settings-page">{/* settings-page: fix/scout-bugs-0102 — the phone subtitle wraps (settings.css) */}
      <Topbar title={pageTitle} subtitle={`${activeTab.desc} · Build ${APP_BUILD}`} themeSwitch={false}>
        {isDirty && !saved && (
          <span className="text-[10px] font-bold px-2.5 py-1 rounded-full"
                style={{ background: "rgba(217, 119, 6,0.15)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.35)" }}>
            ● Unsaved changes
          </span>
        )}
        <button onClick={() => handleSave()}
                className="st-save inline-flex items-center gap-2 text-xs font-bold px-4 py-2 rounded-lg transition-all duration-200"
                style={{ background: saved ? "var(--st-okBg, rgba(22,163,74,0.12))" : "var(--st-saveBg, #2640B0)", color: saved ? "var(--st-okTx, #15803d)" : "var(--st-saveTx, #fff)", border: saved ? "var(--st-okBorder, 1px solid rgba(22,163,74,0.35))" : "var(--st-saveBorder, 1px solid rgba(38, 64, 176,0.45))", boxShadow: saved ? "none" : "var(--st-saveShadow, 0 0 12px rgba(46, 80, 214,0.3))" }}>
          <SaveMorph saved={saved} hold={2500}><LeadLabel text="💾 Save Changes" /></SaveMorph>
        </button>
      </Topbar>

      {dataHealth && <DataHealthPanel problems={dataHealth} onNavigate={onNavigate} canView={canView} variant="row" />}

      {saveError && (
        <div className="mx-6 mt-4 max-w-5xl px-4 py-3 rounded-xl flex items-start gap-3"
             style={{ background: "rgba(239,68,68,0.10)", border: "1px solid rgba(239,68,68,0.40)" }}>
          <span className="text-base flex-shrink-0">⚠️</span>
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-bold text-red-200">Save failed — settings were not saved. Check the internet and press Save again.</div>
            <div className="text-[11px] text-slate-400 mt-0.5 break-words">{saveError}</div>
            <div className="text-[11px] text-slate-500 mt-1">Your local edits are still here. Fix the issue (check console for details) and click Save again.</div>
          </div>
          <button onClick={() => setSaveError("")} aria-label="Close error" className="flex-shrink-0 text-slate-500 hover:text-slate-900 text-sm">✕</button>
        </div>
      )}

      {/* Appearance — Light / Dark / Auto, this person in this browser only (2026-11-05) */}
      <div className="px-6 pt-4 max-w-5xl">
        <div data-settings-appearance className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl px-4 py-3"
             style={{ background: "var(--p-s1)", border: "1px solid var(--p-line)" }}>
          <div className="min-w-0 flex-1 basis-[220px]">
            <div className="text-[13px] font-semibold" style={{ color: "var(--p-tx1)" }}>Appearance</div>
            <div className="text-[12px] mt-0.5" style={{ color: "var(--p-tx3)" }}>Light or dark screen. Saved in this browser only.</div>
          </div>
          <ThemeSwitch withLabels />
          {/* 2026-11-06 (worker-ease) — very light vibration on confirm / save taps (phones only). */}
          <div data-settings-haptic className="w-full flex items-center gap-4 pt-3 mt-1" style={{ borderTop: "1px solid var(--p-line)" }}>
            <div className="min-w-0 flex-1">
              <div id="tap-vibration-label" className="text-[13px] font-semibold" style={{ color: "var(--p-tx1)" }}>Tap vibration</div>
              <div className="text-[12px] mt-0.5" style={{ color: "var(--p-tx3)" }}>A very light buzz when Accept, Finish &amp; Transfer or Save is pressed. Phones only. Saved on this device.</div>
            </div>
            <button type="button" role="switch" aria-checked={hapticOn} aria-labelledby="tap-vibration-label" data-haptic-toggle
                    className="wk-switch" onClick={() => { const v = writeHapticPref(!hapticOn); setHapticOn(v); if (v) tapHaptic(); }}><i aria-hidden="true" /></button>
          </div>
          {/* 2026-12-10 — Festival decorations (Login + Dashboard header): Auto / Off for everyone.
              Super Admin only; saved at once through the normal settings save (audit: settings_updated). */}
          {isSuperAdmin && (
            <div data-settings-festive className="w-full flex flex-wrap items-center gap-x-4 gap-y-2 pt-3 mt-1" style={{ borderTop: "1px solid var(--p-line)" }}>
              <div className="min-w-0 flex-1 basis-[220px]">
                <div id="festive-label" className="text-[13px] font-semibold" style={{ color: "var(--p-tx1)" }}>Festival decorations</div>
                <div className="text-[12px] mt-0.5" style={{ color: "var(--p-tx3)" }}>Christmas in December, Uttarayan in January, on the Login page and the Dashboard header. Everyone sees it.</div>
              </div>
              <div role="radiogroup" aria-labelledby="festive-label" className="inline-flex p-0.5 rounded-lg" style={{ background: "var(--p-s2)", border: "1px solid var(--p-line)" }}>
                {[["auto", "Auto"], ["off", "Off"]].map(([v, label]) => {
                  const on = (settings.festiveMode === "off" ? "off" : "auto") === v;
                  return (
                    <button key={v} type="button" role="radio" aria-checked={on} data-festive-mode={v}
                            onClick={() => { if (!on) persistPatch("festiveMode", v); }}
                            className="min-h-[36px] px-4 rounded-md text-[13px] font-semibold"
                            style={{ background: on ? "var(--p-s1)" : "transparent", color: on ? "var(--p-tx1)" : "var(--p-tx3)", boxShadow: on ? "0 1px 2px rgba(11,18,32,.12)" : "none" }}>
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Tab bar */}
      <div className="px-6 pt-4 max-w-5xl">
        <div ref={tabBarRef} className="settings-tabs flex gap-1 border-b border-slate-200 overflow-x-auto">
          {visibleTabs.map((t) => {
            const sel = t.id === tab;
            return (
              <button key={t.id} onClick={() => setTab(t.id)} data-tab-active={sel ? "" : undefined}
                      className="text-[12px] font-bold px-3.5 py-2.5 -mb-px transition-all whitespace-nowrap"
                      style={{
                        color:       sel ? "var(--st-tabTx, #2E50D6)" : "var(--st-tabMuted, #6b7280)",
                        background:  sel ? "var(--st-tabWash, rgba(46, 80, 214,0.07))" : "transparent",
                        borderBottom: `2px solid ${sel ? "var(--st-tabLine, #2E50D6)" : "transparent"}`,
                      }}>
                <LeadLabel text={t.label} />
              </button>
            );
          })}
        </div>
      </div>

      <div className="px-6 pb-8 pt-5 max-w-5xl">

        {/* ── Company tab ───────────────────────────────────────────────────── */}
        {tab === "company" && (
          <POSettings
            mode="company"
            value={settings.po}
            settings={settings}
            isSuperAdmin={isSuperAdmin}
            onChange={(po) => upd("po", po)}
            onPersist={(latestPo) => handleSave(latestPo)}
          />
        )}

        {/* ── Purchase Order tab ────────────────────────────────────────────── */}
        {tab === "po" && (
          <POSettings
            mode="template"
            value={settings.po}
            settings={settings}
            isSuperAdmin={isSuperAdmin}
            onChange={(po) => upd("po", po)}
            onPersist={(latestPo) => handleSave(latestPo)}
          />
        )}

        {/* ── Report Settings (2026-10-30, admin only) ─────────────────────── */}
        {tab === "reports" && (() => {
          const rc = { ...SETTINGS_DEFAULTS.report, ...(settings.report || {}) };
          const setRc = (patch) => upd("report", { ...rc, ...patch });
          const canEdit = isSuperAdmin || canDo("machines", "configDept");
          return (
            <Section icon="📄" title="Report Settings">
              {!canEdit && (
                <div className="mb-4 px-3 py-2 rounded-lg text-[11px]" style={{ background: "rgba(217, 119, 6,0.08)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.3)" }}>
                  You can view these settings but not change them. Admin role required.
                </div>
              )}
              <div className="space-y-5">
                <div>
                  <SLabel text="PDF / print language" hint="Headings and column names on every printed or PDF report. Hinglish and Gujlish use Latin letters so they print on any device." />
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {REPORT_LANGS.map(([code, label]) => (
                      <button key={code} type="button" disabled={!canEdit} onClick={() => setRc({ language: code })} aria-pressed={rc.language === code}
                              className="text-[11px] font-bold px-3 py-1.5 rounded-lg border transition-all disabled:opacity-60"
                              style={rc.language === code ? { background: "#2E50D6", color: "#fff", borderColor: "#2E50D6" } : { background: "#fff", color: "#475569", borderColor: "rgba(17,24,39,0.15)" }}>
                        {label}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <SLabel text="Report header" hint="Printed at the top of every report. The logo and company name, GST, address and phone come from the Company tab." />
                  <label className="flex items-center gap-2 text-[12px] text-slate-700 mb-2">
                    <input type="checkbox" checked={!!rc.showLogo} disabled={!canEdit} onChange={(e) => setRc({ showLogo: e.target.checked })} className="accent-red-600 w-4 h-4" />
                    Show the company logo
                  </label>
                  <input value={rc.companyLine} disabled={!canEdit} aria-label="Extra line under the company name" onChange={(e) => setRc({ companyLine: e.target.value })}
                         placeholder="Extra line under the company name (e.g. Mfg. of food processing machinery)"
                         className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none disabled:opacity-60" />
                </div>
                <div>
                  <SLabel text="Report footer" htmlFor="rc-footer-note" hint="A note printed at the bottom of every report (e.g. 'Computer-generated report', a signature line, or a contact)." />
                  <input id="rc-footer-note" value={rc.footerNote} disabled={!canEdit} onChange={(e) => setRc({ footerNote: e.target.value })}
                         placeholder="e.g. This is a computer-generated report. For queries call +91 …"
                         className="w-full bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none disabled:opacity-60" />
                </div>
                <div>
                  <SLabel text="Signature / stamp" hint="Printed at the bottom right of every report. Upload a PNG/JPG of the signature or company stamp." />
                  <div className="flex items-center gap-3 flex-wrap">
                    {rc.signatureImage ? <img src={rc.signatureImage} alt="Signature" style={{ height: 48, border: "1px solid #e2e8f0", borderRadius: 6, background: "#fff" }} /> : <span className="text-[11px] text-slate-500">No signature / stamp uploaded</span>}
                    <label className="text-[11px] font-bold px-3 py-1.5 rounded-lg border cursor-pointer" style={{ borderColor: "rgba(17,24,39,0.15)", opacity: canEdit ? 1 : 0.6 }}>
                      Upload image
                      <input type="file" accept="image/*" disabled={!canEdit} className="hidden"
                             onChange={(e) => { const f = e.target.files && e.target.files[0]; if (!f) return; const bad = imageFileProblem(f, 300 * 1024); if (bad) { alert(bad); e.target.value = ""; return; } const r = new FileReader(); r.onload = () => setRc({ signatureImage: String(r.result || "") }); r.readAsDataURL(f); e.target.value = ""; }} />
                    </label>
                    {rc.signatureImage && canEdit && <button type="button" onClick={() => setRc({ signatureImage: "" })} className="text-[11px] font-bold text-red-600 underline">Remove</button>}
                    <input value={rc.signatureLabel || ""} disabled={!canEdit} aria-label="Label under the signature" onChange={(e) => setRc({ signatureLabel: e.target.value })} placeholder="Label under the signature (e.g. Authorised Signatory)"
                           className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none disabled:opacity-60 min-w-[240px]" />
                  </div>
                </div>
                <div>
                  <SLabel text="Page layout" hint="Paper size and orientation for PDF / print." />
                  <div className="flex items-center gap-2 flex-wrap">
                    {[["A4", "A4"], ["Letter", "Letter"], ["A3", "A3"]].map(([v, l]) => (
                      <button key={v} type="button" disabled={!canEdit} onClick={() => setRc({ pageSize: v })} aria-pressed={(rc.pageSize || "A4") === v}
                              className="text-[11px] font-bold px-3 py-1.5 rounded-lg border disabled:opacity-60"
                              style={(rc.pageSize || "A4") === v ? { background: "#2E50D6", color: "#fff", borderColor: "#2E50D6" } : { background: "#fff", color: "#475569", borderColor: "rgba(17,24,39,0.15)" }}>{l}</button>
                    ))}
                    <span className="w-2" />
                    {[["portrait", "Portrait"], ["landscape", "Landscape"]].map(([v, l]) => (
                      <button key={v} type="button" disabled={!canEdit} onClick={() => setRc({ orientation: v })} aria-pressed={(rc.orientation || "portrait") === v}
                              className="text-[11px] font-bold px-3 py-1.5 rounded-lg border disabled:opacity-60"
                              style={(rc.orientation || "portrait") === v ? { background: "#2E50D6", color: "#fff", borderColor: "#2E50D6" } : { background: "#fff", color: "#475569", borderColor: "rgba(17,24,39,0.15)" }}>{l}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <SLabel text="Displayed fields" hint="What each report shows, and who can open it, is set in one place now." />
                  <button type="button" data-open-report-master onClick={() => setTab("reportMaster")}
                          className="text-[11px] font-bold px-3 py-1.5 rounded-lg border" style={{ borderColor: "rgba(17,24,39,0.15)", color: "#2640B0" }}>
                    Open Report Master
                  </button>
                </div>
                <div>
                  <SLabel text="Test / pilot records" hint="Machines whose serial or BOM starts with TEST or PILOT are kept out of reports unless this is on." />
                  <label className="flex items-center gap-2 text-[12px] text-slate-700">
                    <input type="checkbox" checked={!!rc.includeTestRecords} disabled={!canEdit} onChange={(e) => setRc({ includeTestRecords: e.target.checked })} className="accent-red-600 w-4 h-4" />
                    Include test / pilot records in reports
                  </label>
                </div>
                {canEdit && isDirty && !saved && (
                  <div className="px-3 py-2 rounded-lg text-[11px] font-semibold" style={{ background: "rgba(217, 119, 6,0.10)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.4)" }}>
                    ● Unsaved changes — click <strong><LeadIcon e="💾" />Save Changes</strong> at the top to apply.
                  </div>
                )}
              </div>
            </Section>
          );
        })()}

        {/* ── Report Master tab (2026-11-24) ─────────────────────────────────── */}
        {tab === "reportMaster" && (
          <Section icon="📑" title="Report Master">
            <ReportMasterPanel report={{ ...SETTINGS_DEFAULTS.report, ...(settings.report || {}) }}
                               onChange={(next) => upd("report", next)}
                               canEdit={canEditReportMaster(currentUser?.role)} />
            {canEditReportMaster(currentUser?.role) && isDirty && !saved && (
              <div className="mt-4 px-3 py-2 rounded-lg text-[11px] font-semibold" style={{ background: "rgba(217, 119, 6,0.10)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.4)" }}>
                ● Unsaved changes — click <strong><LeadIcon e="💾" />Save Changes</strong> at the top to apply.
              </div>
            )}
          </Section>
        )}

        {/* ── Inventory tab ─────────────────────────────────────────────────── */}
        {tab === "inventory" && (
          <Section icon="📦" title="Inventory">
            <SLabel text="Currency" htmlFor="st-currency" hint="Shown throughout the ERP" />
            <select id="st-currency" value={settings.currency} onChange={(e) => upd("currency", e.target.value)}
                    className={inpCls} style={{ background: "var(--surface-input)", color: "var(--text)" }}>
              {["INR (₹)", "USD ($)", "EUR (€)", "GBP (£)", "AED (د.إ)"].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <div className="mt-3 px-3.5 py-3 rounded-xl" style={{ background: "rgba(46, 80, 214,0.06)", border: "1px solid rgba(46, 80, 214,0.18)" }}>
              <div className="text-[11px] text-blue-300 font-semibold"><LeadIcon e="ℹ️" />Low Stock Alerts</div>
              <div className="text-[11px] text-slate-400 mt-1">
                Low stock thresholds are set per item in <span className="text-slate-900 font-semibold">Item Master → Minimum Stock</span>.
                Items below their individual minimum are shown in Inventory and Order Pipeline automatically.
              </div>
            </div>
          </Section>
        )}

        {/* ── Department Workflow tab (Phase A) ─────────────────────────────── */}
        {tab === "department" && (() => {
          const current = readDeptWorkflowSettings(settings);
          const commitWorkflow = (patch) => {
            const nextWf = { ...current, ...patch, dept_durations: { ...current.dept_durations, ...(patch.dept_durations || {}) } };
            const merged = writeDeptWorkflowSettings(settings, nextWf);
            setSettings((prev) => ({ ...prev, department_workflow: merged.department_workflow }));
          };
          const canConfig = canConfigureDept(canDo);
          const DEPTS = ["Assembly", "Mechanical", "Electrical", "Trial"];
          return (
            <Section icon="🔧" title="Department Workflow Settings">
              {!canConfig && (
                <div className="mb-4 px-3 py-2 rounded-lg text-[11px]"
                     style={{ background: "rgba(217, 119, 6,0.08)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.3)" }}>
                  You can view these settings but not change them. Admin role required.
                </div>
              )}
              {canConfig && isDirty && !saved && (
                <div className="mb-4 px-3 py-2 rounded-lg text-[11px] font-semibold"
                     style={{ background: "rgba(217, 119, 6,0.10)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.4)" }}>
                  ● Unsaved changes — click <strong><LeadIcon e="💾" />Save Changes</strong> at the top to apply.
                </div>
              )}
              <div className="org-groups">
                <OrgGroup id="deadlines" icon="⏱️" title="Deadlines & HOLD rules"
                          hint="How long each department may work, and when a machine not accepted in time goes on HOLD.">
                  <div className="space-y-5">
                {/* ── Per-department work-duration limits (hours/days entry) ── */}
                <div>
                  <SLabel text="Per-department work time limits" hint="Admin-customizable duration for each department. If a department exceeds its limit, the operator must enter an explanation on Finish & Transfer." />
                  <div className="rounded-lg overflow-hidden" style={{ border: "1px solid rgba(17,24,39,0.10)" }}>
                    <div className="org-dur-head grid grid-cols-5 gap-2 px-3 py-2 text-[10px] font-bold uppercase tracking-wide text-slate-500" style={{ background: "rgba(17,24,39,0.03)" }}>
                      <div>Department</div>
                      <div>Days</div>
                      <div>Hours</div>
                      <div>Minutes</div>
                      <div>Saved value</div>
                    </div>
                    {DEPTS.map((d) => {
                      const mins = (current.dept_durations[d]?.minutes) ?? 0;
                      const days = Math.floor(mins / (24 * 60));
                      const hours = Math.floor((mins % (24 * 60)) / 60);
                      const minutes = mins % 60;
                      const setMinutes = (newMins) => commitWorkflow({ dept_durations: { [d]: { minutes: Math.max(0, newMins) } } });
                      return (
                        <div key={d} className="org-dur-row grid grid-cols-5 gap-2 px-3 py-2 items-center border-t border-slate-200">
                          <div className="text-[12px] font-semibold text-slate-700">{d}</div>
                          <input type="number" min="0" step="1" value={days} disabled={!canConfig} aria-label={`${d} time limit: days`}
                                 onChange={(e) => {
                                   const nd = Math.max(0, parseInt(e.target.value, 10) || 0);
                                   setMinutes(nd * 24 * 60 + hours * 60 + minutes);
                                 }}
                                 className="w-20 bg-slate-50 border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-500/40 disabled:opacity-60" />
                          <input type="number" min="0" max="23" step="1" value={hours} disabled={!canConfig} aria-label={`${d} time limit: hours`}
                                 onChange={(e) => {
                                   const nh = Math.max(0, Math.min(23, parseInt(e.target.value, 10) || 0));
                                   setMinutes(days * 24 * 60 + nh * 60 + minutes);
                                 }}
                                 className="w-20 bg-slate-50 border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-500/40 disabled:opacity-60" />
                          <input type="number" min="0" max="59" step="1" value={minutes} disabled={!canConfig} aria-label={`${d} time limit: minutes`}
                                 onChange={(e) => {
                                   const nm = Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0));
                                   setMinutes(days * 24 * 60 + hours * 60 + nm);
                                 }}
                                 className="w-20 bg-slate-50 border border-slate-200 rounded px-2 py-1 text-xs text-slate-900 outline-none focus:border-blue-500/40 disabled:opacity-60" />
                          <div className="text-[11px] text-slate-400 font-mono">{mins} min · {formatDuration(mins)}</div>
                        </div>
                      );
                    })}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-2">Durations are stored at the time of each handover, so changing them here does NOT retroactively re-flag past transfers. Defaults: Assembly 2d · Mechanical 2d · Electrical 1d · Trial 8h.</div>
                </div>
                {/* ── Acceptance timeout (separate from per-dept work duration) ── */}
                <div className="rounded-lg p-3" style={{ background: "rgba(46, 80, 214,0.04)", border: "1px solid rgba(46, 80, 214,0.2)" }}>
                  <SLabel text="Acceptance timeout (receiving dept)" hint="A handover not accepted within this window shows as OVERDUE / HOLD in Machine Tracker and reports. Separate from the department's work-duration limit." />
                  <div className="flex items-center gap-2 flex-wrap">
                    <input type="number" min="0" step="1" aria-label="Acceptance timeout: hours"
                           value={Math.floor(current.accept_timeout_minutes / 60)}
                           disabled={!canConfig}
                           onChange={(e) => {
                             const h = Math.max(0, parseInt(e.target.value, 10) || 0);
                             const rem = current.accept_timeout_minutes % 60;
                             commitWorkflow({ accept_timeout_minutes: h * 60 + rem });
                           }}
                           className="w-20 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500/40 disabled:opacity-60" />
                    <span className="text-[11px] text-slate-400">hours</span>
                    <input type="number" min="0" max="59" step="1" aria-label="Acceptance timeout: minutes"
                           value={current.accept_timeout_minutes % 60}
                           disabled={!canConfig}
                           onChange={(e) => {
                             const m = Math.max(0, Math.min(59, parseInt(e.target.value, 10) || 0));
                             const h = Math.floor(current.accept_timeout_minutes / 60);
                             commitWorkflow({ accept_timeout_minutes: h * 60 + m });
                           }}
                           className="w-20 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none focus:border-blue-500/40 disabled:opacity-60" />
                    <span className="text-[11px] text-slate-400">minutes</span>
                    <span className="text-[11px] text-slate-500 ml-2">= {current.accept_timeout_minutes} min total · default 2 hours</span>
                  </div>
                </div>
                  </div>
                </OrgGroup>

                {onSaveUserDepartments && (
                <OrgGroup id="employees" icon="👥" title="Employees per department"
                          hint="Who shows in the Finish & Transfer worker list for each department.">
                {/* ── Migration 029 — Department-wise employee assignment ── */}
                {onSaveUserDepartments && (() => {
                  const active       = (allUsers || []).filter((u) => u && u.status !== "disabled");
                  const totalAssigned = active.reduce((n, u) => n + (Array.isArray(u.departments) && u.departments.length ? 1 : 0), 0);
                  // 2026-12-11 — users_update lets only a Super Admin change ANOTHER
                  // user's departments, so with Supabase on Admin's Add / Remove here
                  // always failed. Show the pickers only when the save can succeed
                  // (owner yes 11:47, item 4).
                  const deptMembersWritable = canWriteSuperAdminOnly({ supabase: isSupabaseEnabled(), isSuperAdmin });
                  return (
                  <div className="pt-5 border-t border-slate-200">
                    <SLabel text="👥 Department Employees"
                            hint="Assign existing users to one or more departments. During Finish & Transfer, only this list shows up in the Workers / Main Employee pickers for that department. Reuses the existing user records — no new login or role is created." />
                    {/* Prominent empty-state banner so admins immediately know
                        this is where to set up the Finish & Transfer picker. */}
                    {canConfig && !deptMembersWritable && (
                      <div className="mb-3 px-3 py-2 rounded-lg text-[11px] font-semibold" role="note"
                           style={{ background: "rgba(217, 119, 6,0.08)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.3)" }}>
                        {DEPT_MEMBERS_SUPER_ADMIN_ONLY_NOTE}
                      </div>
                    )}
                    {canConfig && totalAssigned === 0 && (
                      <div className="mb-3 px-3 py-2.5 rounded-lg text-[11px] font-semibold"
                           style={{ background: "rgba(217, 119, 6,0.1)", color: "#B45309", border: "1px solid rgba(217, 119, 6,0.4)" }}>
                        <LeadIcon e="⚠" />No one is assigned to any department yet. Add workers below so operators see them on <strong>Machine Tracker → Finish &amp; Transfer</strong>.
                      </div>
                    )}
                    {active.length === 0 && (
                      <div className="mb-3 px-3 py-2.5 rounded-lg text-[11px] font-semibold"
                           style={{ background: "rgba(239,68,68,0.08)", color: "#dc2626", border: "1px solid rgba(239,68,68,0.3)" }}>
                        <LeadIcon e="⚠" />Could not load the user roster. If you don't see users here, apply migration <code>030_dept_roster_view.sql</code> or ask a super-admin to assign departments on your behalf.
                      </div>
                    )}
                    <div className="space-y-2">
                      {["Assembly", "Mechanical", "Electrical", "Trial"].map((dept) => {
                        const assigned   = active.filter((u) => Array.isArray(u.departments) && u.departments.includes(dept));
                        const notAssigned = active.filter((u) => !(Array.isArray(u.departments) && u.departments.includes(dept)));
                        return (
                          <DeptEmployeesRow
                            key={dept}
                            dept={dept}
                            assigned={assigned}
                            notAssigned={notAssigned}
                            canConfig={canConfig && deptMembersWritable}
                            onSaveUserDepartments={onSaveUserDepartments}
                          />
                        );
                      })}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-2">
                      Changing an assignment affects only future Finish &amp; Transfer pickers. Historical machine records keep the people they were saved against — later changes never alter past work logs.
                    </div>
                  </div>
                  );
                })()}
                </OrgGroup>
                )}

                <OrgGroup id="dept-heads" icon="👤" title="Department heads"
                          hint="Who leads each department. Shown on the Dashboard production line.">
                  <DepartmentHeadsPanel settings={settings} allUsers={allUsers} canEdit={canConfig}
                                        onSaveHeads={(heads) => persistPatch("departmentHeads", keepWorkCalendar(heads, initialSettings))} />
                </OrgGroup>

                <OrgGroup id="calendar" icon="📅" title="Working calendar"
                          hint="Weekly off day and holidays. All timers pause on these days.">
                {/* ── 2026-12-06 — upcoming off days, each with a "Working day" toggle ── */}
                {(() => {
                  const canWD = canEditWorkDays(currentUser, canDo) && !!onSetWorkingDay;
                  const rows = upcomingOffDays(Date.now(), current);
                  return (
                    <div className="mb-4" data-work-days>
                      <SLabel text="Upcoming off days" hint="Timers skip off days. If the factory works on one, switch on Working day and the timers count it." />
                      {rows.length === 0 ? (
                        <div className="text-[13px] text-slate-500 py-2">No off days in the next 60 days.</div>
                      ) : (
                        <ul className="rounded-lg overflow-hidden" style={{ border: "1px solid rgba(17,24,39,0.10)" }}>
                          {rows.map((r) => (
                            <li key={r.date} data-work-day={r.date} className="flex items-center gap-3 px-3 min-h-[52px] border-t first:border-t-0 border-slate-200">
                              <div className="flex-1 min-w-0">
                                <div className="text-[14px] font-semibold text-slate-900">{r.label}</div>
                                <div className="text-[12px] text-slate-500 truncate">{r.name || (r.reason === "weekly" ? "Weekly off" : "Holiday")}</div>
                              </div>
                              <button type="button" role="switch" aria-checked={r.working} aria-label={`Working day: ${r.label}`}
                                      disabled={!canWD || workDayBusy === r.date} onClick={() => applyWorkingDay(r.date, !r.working)}
                                      className="flex items-center gap-2 h-11 pl-2 flex-shrink-0 disabled:opacity-50">
                                <span className="text-[12px] font-semibold" style={{ color: r.working ? "#15803d" : "#64748b" }}>Working day</span>
                                <span data-wd-track className="relative w-11 h-6 rounded-full transition-colors" style={{ background: r.working ? "#15803d" : "#cbd5e1" }}>
                                  <span data-wd-knob className="absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all" style={{ left: r.working ? 22 : 2 }} />
                                </span>
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })()}
                {/* ── Working calendar (2026-10-30): weekly off + holidays ── */}
                {(() => {
                  const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
                  const off = current.weekly_off_days || [];
                  const hol = current.holidays || [];
                  const toggleDay = (i) => commitWorkflow({ weekly_off_days: off.includes(i) ? off.filter((d) => d !== i) : [...off, i].sort() });
                  const addHoliday = () => {
                    const date = (settings.__newHolidayDate || "").trim(); const name = (settings.__newHolidayName || "").trim();
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
                    commitWorkflow({ holidays: [...hol.filter((h) => h.date !== date), { date, name }] });
                    setSettings((prev) => ({ ...prev, __newHolidayDate: "", __newHolidayName: "" }));
                  };
                  return (
                    <div className="rounded-lg p-3" style={{ background: "rgba(99,102,241,0.05)", border: "1px solid rgba(99,102,241,0.25)" }}>
                      <SLabel text="Working calendar — weekly off & holidays" hint="On a closed day every department timer and the acceptance timer pause, and all deadlines move out by the closed time. Default weekly off: Tuesday." />
                      <div className="flex items-center gap-1.5 flex-wrap mb-3">
                        <span className="text-[11px] text-slate-500 mr-1">Weekly off:</span>
                        {DAYS.map((d, i) => (
                          <button key={d} type="button" disabled={!canConfig} onClick={() => toggleDay(i)} aria-pressed={off.includes(i)}
                                  className="text-[11px] font-bold px-2.5 py-1 rounded-lg border transition-all disabled:opacity-60"
                                  style={off.includes(i) ? { background: "#4338ca", color: "#fff", borderColor: "#4338ca" } : { background: "#fff", color: "#475569", borderColor: "rgba(17,24,39,0.15)" }}>
                            {d}
                          </button>
                        ))}
                      </div>
                      <div className="text-[11px] text-slate-500 mb-1.5">Holidays ({hol.length})</div>
                      {hol.length > 0 && (
                        <div className="flex flex-wrap gap-1.5 mb-2">
                          {hol.map((h) => (
                            <span key={h.date} className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full border bg-white" style={{ borderColor: "rgba(99,102,241,0.35)", color: "#3730a3" }}>
                              {h.date}{h.name ? ` · ${h.name}` : ""}
                              {canConfig && <button type="button" onClick={() => commitWorkflow({ holidays: hol.filter((x) => x.date !== h.date) })} className="st-x text-slate-400 hover:text-red-500" aria-label={`Remove holiday ${h.date}`}>×</button>}
                            </span>
                          ))}
                        </div>
                      )}
                      {canConfig && (
                        <div className="flex items-center gap-2 flex-wrap">
                          <input type="date" value={settings.__newHolidayDate || ""} onChange={(e) => setSettings((prev) => ({ ...prev, __newHolidayDate: e.target.value }))}
                                 aria-label="Holiday date" className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none" />
                          <input value={settings.__newHolidayName || ""} onChange={(e) => setSettings((prev) => ({ ...prev, __newHolidayName: e.target.value }))}
                                 placeholder="Name (e.g. Diwali)" aria-label="Holiday name" className="bg-slate-50 border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-900 outline-none min-w-[160px]" />
                          <button type="button" onClick={addHoliday} className="text-[11px] font-bold px-3 py-2 rounded-lg text-white" style={{ background: "#4338ca" }}>+ Add holiday</button>
                        </div>
                      )}
                    </div>
                  );
                })()}
                </OrgGroup>

                <OrgGroup id="advanced" icon="⚙️" title="Advanced" defaultOpen={false}
                          hint="Password at Accept Machine, and your own digital signature.">
                  <div className="space-y-5">
                {/* ── Transfer rules — password-at-accept toggle ── */}
                <div className="rounded-lg p-3" style={{ background: "rgba(234,179,8,0.04)", border: "1px solid rgba(234,179,8,0.2)" }}>
                  <SLabel text="Transfer rules" hint="Controls how a receiving-department operator confirms acceptance of a machine. Lower-friction default suits factory shop floors; stricter mode suits sensitive sites." />
                  <label className={`flex items-start gap-3 cursor-pointer ${!canConfig ? "cursor-not-allowed" : ""}`}>
                    <input type="checkbox" className="mt-0.5"
                           checked={!!current.require_password_at_accept}
                           disabled={!canConfig}
                           onChange={(e) => commitWorkflow({ require_password_at_accept: e.target.checked })} />
                    <div>
                      <div className="text-[12px] font-semibold text-slate-900">Require password re-entry at Accept Machine</div>
                      <div className="text-[10px] text-slate-500 mt-0.5">
                        OFF (recommended for factory use): receiving operator confirms with one click; their saved signature + authenticated session + role check + audit log are the proof chain.
                        ON: receiving operator must retype their password every time (slower but matches a stricter security posture).
                      </div>
                    </div>
                  </label>
                </div>
                {onRegisterSignature && currentUser && (
                  <div className="pt-5 border-t border-slate-200">
                    <SLabel text="My digital signature" hint="A one-time signature used when you accept a department handover. The acceptance also re-verifies your password." />
                    <SignaturePad
                      onSave={async (svg) => {
                        const r = await onRegisterSignature(svg);
                        if (r && r.success === false) {
                          setSaveError(r.error || "Signature save failed.");
                        } else {
                          setSaved(true);
                          setTimeout(() => setSaved(false), 2500);
                        }
                      }}
                    />
                  </div>
                )}
                  </div>
                </OrgGroup>
              </div>
            </Section>
          );
        })()}

        {/* ── Department Checklists tab (Phase B) ──────────────────────────── */}
        {tab === "checklists" && (
          <ChecklistAdminPanel
            templates={checklistTemplates}
            canConfig={canConfigureDept(canDo)}
            onCreate={onCreateChecklistTemplate}
            onUpdate={onUpdateChecklistTemplate}
            onDelete={onDeleteChecklistTemplate}
          />
        )}

        {/* ── Employees tab ─────────────────────────────────────────────────── */}
        {tab === "employees" && (
          <EmployeeMembersPanel
            members={settings.employeeMembers || []}
            canConfig={canConfigureDept(canDo)}
            onSave={(list) => persistPatch("employeeMembers", list)}
          />
        )}

        {/* ── Notifications tab ─────────────────────────────────────────────── */}
        {tab === "notifications" && (
          <div className="space-y-5">
          <Section icon="📱" title="WhatsApp Integration (Chakra HQ)">
            <div className="px-6 py-4 space-y-4">
              {/* Connection status */}
              <div className="flex items-center gap-3 p-3 rounded-xl" style={{ background: settings.waApiKey ? "rgba(34,197,94,0.08)" : "rgba(234,179,8,0.08)", border: `1px solid ${settings.waApiKey ? "rgba(34,197,94,0.3)" : "rgba(234,179,8,0.3)"}` }}>
                <span className="text-lg">{settings.waApiKey ? "🟢" : "🟡"}</span>
                <div>
                  <div className="text-[12px] font-bold" style={{ color: settings.waApiKey ? "#15803d" : "#a16207" }}>
                    {settings.waApiKey ? "Connected" : "Not Connected"}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    {settings.waApiKey ? "WhatsApp API ready — messages will be sent" : "Add API key below to activate WhatsApp alerts"}
                  </div>
                </div>
              </div>

              {/* API Key */}
              <div>
                <SLabel text="API Key (Chakra HQ)" htmlFor="wa-api-key" hint="Chakra HQ Dashboard → Settings → API → Copy Bearer Token" />
                <input id="wa-api-key" type="password" value={settings.waApiKey || ""} onChange={(e) => upd("waApiKey", e.target.value)}
                       placeholder="Paste bearer token"
                       className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none"
                       style={{ background: "rgba(17,24,39,0.04)", border: "1px solid rgba(17,24,39,0.12)" }} />
              </div>

              {/* Phone Number ID */}
              <div>
                <SLabel text="Phone Number ID" htmlFor="wa-phone-id" hint="Chakra HQ → WhatsApp → Phone Number ID" />
                <input id="wa-phone-id" type="text" value={settings.waPhoneId || ""} onChange={(e) => upd("waPhoneId", e.target.value)}
                       placeholder="e.g. 1234567890"
                       className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none"
                       style={{ background: "rgba(17,24,39,0.04)", border: "1px solid rgba(17,24,39,0.12)" }} />
              </div>

              {/* Owner Phone */}
              <div>
                <SLabel text="Owner / Admin Phone" htmlFor="wa-owner-phone" hint="With country code — e.g. 919876543210 (91 = India)" />
                <input id="wa-owner-phone" type="text" value={settings.waOwnerPhone || ""} onChange={(e) => upd("waOwnerPhone", e.target.value.replace(/[^0-9]/g, ""))}
                       placeholder="919876543210"
                       className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none font-mono"
                       style={{ background: "rgba(17,24,39,0.04)", border: "1px solid rgba(17,24,39,0.12)" }} />
              </div>

              {/* Dept head numbers */}
              <div>
                <SLabel text="Department Heads (comma-separated)" htmlFor="wa-group-numbers" hint="Phone numbers of department heads — alerts go to them" />
                <input id="wa-group-numbers" type="text" value={settings.waGroupNumbers || ""} onChange={(e) => upd("waGroupNumbers", e.target.value)}
                       placeholder="919876543210, 919876543211, 919876543212"
                       className="w-full rounded-lg px-3 py-2.5 text-[13px] text-slate-800 outline-none font-mono"
                       style={{ background: "rgba(17,24,39,0.04)", border: "1px solid rgba(17,24,39,0.12)" }} />
              </div>

              {/* Test button */}
              {settings.waApiKey && settings.waOwnerPhone && (
                <button onClick={async () => {
                  try {
                    const { callWhatsAppFn } = await import("../../stores/adminApi.js");
                    const res = await callWhatsAppFn("whatsapp-send", {
                      to: settings.waOwnerPhone,
                      message: `✅ Shantaz ERP WhatsApp Connected!\n\nTest message — ${new Date().toLocaleString("en-IN")}`,
                      apiKey: settings.waApiKey,
                      pluginId: settings.waPluginId || "",
                      phoneId: settings.waPhoneId,
                    });
                    if (res && !res.error) alert("✅ Test message sent! Check WhatsApp.");
                    else alert("❌ Test message not sent. Check the WhatsApp details above. " + failReason(res?.error));
                  } catch (err) { alert("❌ Test message not sent. Check the WhatsApp details above. " + failReason(err)); }
                }}
                  className="w-full py-3 rounded-lg text-[13px] font-bold text-white spring-tap focus-ring"
                  style={{ background: "#128c7e", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
                  📩 Send test message
                </button>
              )}
            </div>
          </Section>

          <Section icon="🔔" title="Which alerts to send">
            <Toggle
              checked={settings.waNotifyIssue}
              onChange={(v) => upd("waNotifyIssue", v)}
              label="🔴 Issue Raised Alert"
              desc="Owner and department heads get a WhatsApp as soon as an issue is raised" />
            <Toggle
              checked={settings.waNotifyTransfer}
              onChange={(v) => upd("waNotifyTransfer", v)}
              label="🟢 Transfer Complete"
              desc="Notify when a machine moves to the next department" />
            <Toggle
              checked={settings.waNotifyDeadline}
              onChange={(v) => upd("waNotifyDeadline", v)}
              label="🟡 Deadline Exceeded"
              desc="Alert when a department exceeds its time limit" />
            <Toggle
              checked={settings.waNotifyDaily}
              onChange={(v) => upd("waNotifyDaily", v)}
              label="📊 Daily Morning Summary"
              desc="Every day at 8 AM — active machines and pending issues" />
            <Toggle
              checked={settings.emailAlerts}
              onChange={(v) => upd("emailAlerts", v)}
              label="📧 Email Alerts"
              desc="Send the same notifications by email (future)" />
          </Section>
          </div>
        )}

        {/* ── Modules tab (go-live, super admin only) ───────────────────────── */}
        {activeTab.id === "modules" && isSuperAdmin && onSaveModules && (
          <ModulesPanel settings={initialSettings} onSaveModules={onSaveModules} />
        )}

        {/* ── Data & Backup tab ─────────────────────────────────────────────── */}
        {tab === "data" && (
          <Section icon="💾" title="Data & Backup">
            <div className="space-y-3">
              {isSuperAdmin && <DriveBackupPanel />}
              {canBackup && (
              <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200"
                   style={{ background: "rgba(17,24,39,0.03)" }}>
                <div>
                  <div className="text-[13px] font-semibold text-slate-900">Backup Data</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Download a full backup file of all ERP data</div>
                </div>
                <button onClick={handleBackup} disabled={!!backupBusy}
                        className="flex-shrink-0 text-[12px] font-bold px-4 py-2 rounded-lg border transition-all disabled:opacity-60 disabled:cursor-wait"
                        style={{ color: backupOk ? "#15803d" : "#2E50D6", background: backupOk ? "rgba(22,163,74,0.10)" : "rgba(46, 80, 214,0.06)", borderColor: backupOk ? "rgba(22,163,74,0.28)" : "rgba(46, 80, 214,0.22)" }}>
                  {backupBusy === "backup" ? "Reading data…" : backupOk ? "✅ Downloaded" : "⬇ Backup Now"}
                </button>
              </div>
              )}

              <div className="flex items-center justify-between p-4 rounded-xl border border-slate-200"
                   style={{ background: "rgba(17,24,39,0.03)" }}>
                <div>
                  <div className="text-[13px] font-semibold text-slate-900">Export Inventory to Excel</div>
                  <div className="text-[11px] text-slate-500 mt-0.5">Download all inventory items as a CSV file (opens in Excel)</div>
                </div>
                <button onClick={handleExportExcel} disabled={!!backupBusy}
                        className="flex-shrink-0 text-[12px] font-bold px-4 py-2 rounded-lg border transition-all bg-green-50 text-green-700 border-green-200 hover:bg-green-100 hover:border-green-300 disabled:opacity-60 disabled:cursor-wait">
                  {backupBusy === "excel" ? "Reading items…" : excelOk ? "✅ Downloaded" : <><LeadIcon e="⬇" />Export Excel</>}
                </button>
              </div>
              {backupProgress && (
                <div data-backup-progress role="status" className="text-[12px] text-slate-600 px-1">{backupProgress}</div>
              )}
              {backupError && (
                <div data-backup-error role="alert" className="text-[12px] px-3 py-2 rounded-lg"
                     style={{ color: "#b91c1c", background: "rgba(220,38,38,0.08)" }}>{backupError}</div>
              )}
            </div>
            {(isSuperAdmin || canDo("machines", "configDept")) && (
              <AdminCleanupPanel machineLog={machineLog} currentUser={currentUser} onDone={onAdminCleanup} />
            )}
          </Section>
        )}

      </div>
    </div>
  );
}

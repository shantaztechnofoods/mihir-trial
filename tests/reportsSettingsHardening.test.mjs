// Reports + Settings hardening (bug hunt 2026-12-07, findings in the PR body).
// Each fixed bug has a test here that failed before the fix; the rest lock today's
// behaviour so a later change cannot quietly break it. Behaviour for valid input
// is unchanged: every "same as before" test compares against the old code path.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

import { reportExportFileName } from "../src/modules/reports/reportCenterLogic.js";
import { hrCsvText, hrExcelHtml, CSV_BOM } from "../src/modules/reports/historyExport.js";
import { resolveReportMaster, canOpenReport, serializeReportMaster, reportShows, REPORT_SECTIONS } from "../src/modules/reports/reportMaster.js";
import { mergeFormOntoLive, parseBase } from "../src/modules/settings/settingsMerge.js";
import { imageFileProblem } from "../src/modules/settings/imageUpload.js";
import { shouldStopPolling, backupRunning } from "../src/modules/settings/driveBackupPoll.js";
import { effectiveEnabledModules, normaliseModuleSelection, isModuleOn, envLockedModules } from "../src/utils/modules.js";
import { addWorkingMinutes, workingMinutesBetween, normalizeCalendar } from "../src/utils/handoverLogic.js";
import { upcomingOffDays } from "../src/utils/workDays.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
const require = createRequire(path.join(ROOT, "package.json"));

// ── 1. Report Center CSV download ───────────────────────────────────────────
test("bug: Report Center CSV was saved as an Excel zip with no extension; now a real .csv", () => {
  const XLSX = require("xlsx");
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ Metric: "Total", Value: 3 }]), "Report");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rc-export-"));
  // The old name rule: "shantaz-owner-summary".replace(/\.xlsx$/i, ".csv") → unchanged, no extension.
  const oldName = "shantaz-owner-summary".replace(/\.xlsx$/i, ".csv");
  XLSX.writeFile(wb, path.join(dir, oldName));
  assert.equal(fs.readFileSync(path.join(dir, oldName)).subarray(0, 2).toString("latin1"), "PK", "old: a zip (xlsx) without extension");
  const name = reportExportFileName("shantaz-owner-summary", "csv");
  assert.equal(name, "shantaz-owner-summary.csv");
  XLSX.writeFile(wb, path.join(dir, name));
  assert.match(fs.readFileSync(path.join(dir, name), "utf8"), /Metric,Value\r?\nTotal,3/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("Report Center Excel file names are unchanged; CSV via right-click and Shift-click", () => {
  for (const f of ["shantaz-owner-summary", "shantaz-hold-report", "shantaz-report"]) assert.equal(reportExportFileName(f, "xlsx"), `${f}.xlsx`);
  assert.equal(reportExportFileName("a.xlsx", "xlsx"), "a.xlsx");
  assert.equal(reportExportFileName("a.xlsx", "csv"), "a.csv");
  assert.equal(reportExportFileName("", "csv"), "shantaz-report.csv");
  const src = read("src/modules/reports/ReportCenterPage.jsx");
  assert.match(src, /reportExportFileName\(filename, "csv"\)/);
  assert.match(src, /onClick=\{\(e\) => \(e && e\.shiftKey \? exportCSV : exportExcel\)\(activeExport\.rows, activeExport\.file\)\}/);
  assert.match(src, /onContextMenu=\{\(e\) => \{ e\.preventDefault\(\); exportCSV\(activeExport\.rows, activeExport\.file\); \}\}/);
});

// ── 2. History & Reports CSV / Excel ────────────────────────────────────────
const COLS = [{ key: "code", label: "Item Code" }, { key: "name", label: "Item" }, { key: "amt", label: "Amount" }];
// The pre-fix builders, verbatim, to prove plain rows come out byte-identical.
const oldExcel = (rows, cols) => {
  const thStyle = `style="background:#0f172a;color:#fff;padding:8px 12px;border:1px solid #1e293b;font-size:12px;text-align:left"`;
  const tdStyle = `style="padding:7px 12px;border:1px solid #e2e8f0;font-size:12px"`;
  const hdr  = `<tr>${cols.map((c) => `<th ${thStyle}>${c.label}</th>`).join("")}</tr>`;
  const body = rows.map((r) => `<tr>${cols.map((c) => `<td ${tdStyle}>${r[c.key] ?? ""}</td>`).join("")}</tr>`).join("");
  return `<html><head><meta charset="utf-8"/></head><body><table border="1">${hdr}${body}</table></body></html>`;
};
const oldCsv = (rows, cols) => cols.map((c) => `"${c.label}"`).join(",") + "\n" + rows.map((r) => cols.map((c) => `"${String(r[c.key] ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");

test("bug: History Excel export lost text with < or & and could split / drop rows", () => {
  const rows = [{ code: "B1", name: "Bolt <M8>", amt: 1 }, { code: "B2", name: "Nut & washer", amt: 2 }, { code: "B3", name: "x</td></tr><tr><td>y", amt: 3 }];
  const before = oldExcel(rows, COLS);
  assert.equal((before.match(/<tr>/g) || []).length, 5, "old: the pasted text made an extra row");
  const html = hrExcelHtml(rows, COLS);
  assert.equal((html.match(/<tr>/g) || []).length, 4, "header + exactly one row per record");
  assert.ok(html.includes("Bolt &lt;M8&gt;") && html.includes("Nut &amp; washer") && html.includes("x&lt;/td&gt;&lt;/tr&gt;"));
  const order = ["B1", "B2", "B3"].map((c) => html.indexOf(`>${c}<`));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "rows keep their order");
});

test("History Excel: plain rows are byte-identical to before", () => {
  const rows = [{ code: "A1", name: "Motor 2 HP", amt: 1500 }, { code: "A2", name: "Belt", amt: null }, { code: "A3" }];
  assert.equal(hrExcelHtml(rows, COLS), oldExcel(rows, COLS));
});

test("bug: History CSV had no UTF-8 mark, so Excel showed ₹ / — as garbage; rows unchanged", () => {
  const rows = [{ code: "A1", name: 'Say "hi"', amt: "₹1,500" }, { code: "A2", name: "—", amt: "" }];
  const csv = hrCsvText(rows, COLS);
  assert.ok(csv.startsWith(CSV_BOM));
  assert.equal(csv.slice(CSV_BOM.length), oldCsv(rows, COLS));
  assert.equal(Buffer.from(csv, "utf8").subarray(0, 3).toString("hex"), "efbbbf");
  const src = read("src/modules/reports/HistoryPage.jsx");
  assert.match(src, /new Blob\(\[hrCsvText\(rows, cols\)\]/);
  assert.match(src, /new Blob\(\[hrExcelHtml\(rows, cols\)\]/);
  assert.match(src, /a\.download = filename \+ "\.csv"/);
  assert.match(src, /a\.download = filename \+ "\.xls"/);
});

// ── 3. Report Master role filter ────────────────────────────────────────────
test("Report Master: a damaged access value falls back to the defaults (no substring match on a string)", () => {
  for (const bad of ["Admin", "Production Head,Admin", { Admin: true }, 5, true]) {
    const m = resolveReportMaster({ master: { access: { company: bad, customer: bad, hold: bad, pending: bad } } });
    assert.deepEqual(m.access.company, ["Admin"]);
    assert.deepEqual(m.access.customer, ["Admin"]);
    assert.equal(m.access.hold, null);
    assert.equal(canOpenReport(m, "company", "Ad"), false, "a role key that is part of 'Admin' never matches");
    assert.equal(canOpenReport(m, "company", "Production Head"), false);
  }
  const m = resolveReportMaster({});
  assert.equal(canOpenReport(m, "company", "super_admin"), true);
  assert.equal(canOpenReport(m, "company", "no_access"), false);
  assert.equal(canOpenReport(m, "hold", "no_access"), false);
  assert.equal(canOpenReport(m, "hold", null), false);
  assert.equal(canOpenReport(m, "hold", "Store Manager"), true);
  assert.equal(canOpenReport(resolveReportMaster({ master: { access: { company: [] } } }), "company", "Admin"), false, "empty list = nobody but Super Admin");
  assert.equal(canOpenReport(resolveReportMaster({ master: { access: { company: [] } } }), "company", "super_admin"), true);
});

test("Report Master: saving strips Super Admin from lists and can never switch on a customer-locked section", () => {
  const m = resolveReportMaster({});
  const all = {}; for (const s of REPORT_SECTIONS) all[s.key] = true;
  const saved = serializeReportMaster({ ...m, sections: { company: all, customer: all }, access: { ...m.access, company: ["super_admin", "Admin", "Admin"] } });
  assert.deepEqual(saved.access.company, ["Admin"]);
  const back = resolveReportMaster({ master: saved });
  for (const s of REPORT_SECTIONS.filter((x) => x.customerLock)) {
    assert.equal(s.key in saved.sections.customer, false, `${s.key} not stored for customer`);
    assert.equal(reportShows(back, "customer", s.key), false, `${s.key} never prints for a customer`);
  }
});

// ── 4. Settings saves ───────────────────────────────────────────────────────
test("bug: saving a dirty Settings form put back a key another admin had saved meanwhile", () => {
  const base = { companyName: "A", gst: "", report: { language: "en", master: { access: { company: ["Admin"] } } }, departmentHeads: { Assembly: "x" } };
  const live = { ...base, report: { language: "en", master: { access: { company: ["Admin", "Production Head"] } } } };  // saved elsewhere
  const form = { ...base, gst: "24ABC" };                                                                                // edited here
  const oldSent = form;                                     // before: the whole stale form
  assert.deepEqual(oldSent.report.master.access.company, ["Admin"], "old: the other admin's change was reverted");
  const sent = mergeFormOntoLive(form, base, live);
  assert.equal(sent.gst, "24ABC");
  assert.deepEqual(sent.report.master.access.company, ["Admin", "Production Head"]);
  assert.deepEqual(sent.departmentHeads, base.departmentHeads);
});

test("Settings save: nobody else saved → exactly the form (same as before); removed / new keys follow the form", () => {
  const base = { a: 1, b: { c: 2 }, po: { companies: [{ name: "X" }] } };
  const form = { a: 2, b: { c: 2 }, po: { companies: [{ name: "Y" }] }, __newHolidayDate: "2026-12-25" };
  assert.deepEqual(mergeFormOntoLive(form, base, base), form);
  const dropped = { b: { c: 2 }, po: base.po };            // form removed `a`
  assert.equal("a" in mergeFormOntoLive(dropped, base, { ...base, z: 9 }), false);
  assert.equal(mergeFormOntoLive(dropped, base, { ...base, z: 9 }).z, 9, "a key added elsewhere is kept");
  assert.equal(parseBase("not json"), null);
  assert.deepEqual(parseBase(JSON.stringify(base)), base);
  const src = read("src/modules/settings/SettingsPage.jsx");
  assert.match(src, /const next = onTopOfLive\(form\);/);
  assert.match(src, /const next = onTopOfLive\(\{ \.\.\.settings, \[key\]: value \}\);/);
  assert.match(src, /if \(JSON\.stringify\(live\) === formBaseRef\.current\) return form;/);
});

test("bug: a clear / change back after a save in the same visit was dropped once the holiday box was used", () => {
  // The save drops the form-only holiday keys, so the form never equalled the saved settings
  // and its starting copy stayed at page-open. A clear back to that value then looked untouched.
  const pageOpen = { footer: "" };                    // starting copy, never refreshed (old)
  const savedEarlier = { footer: "TEMP NOTE" };       // this form's own earlier save = live
  const form = { footer: "", __newHolidayDate: "" };  // user clears it again
  assert.equal(mergeFormOntoLive(form, pageOpen, savedEarlier).footer, "TEMP NOTE", "old: the stale starting copy loses the clear");
  // Fix: after a successful save the starting copy becomes what was saved.
  const refreshed = { ...savedEarlier, __newHolidayDate: "" };
  assert.equal(mergeFormOntoLive(form, refreshed, savedEarlier).footer, "", "the clear is saved");
  const src = read("src/modules/settings/SettingsPage.jsx");
  const fnBody = (name) => { const i = src.indexOf(`const ${name} = async`); assert.ok(i > 0, name); return src.slice(i, src.indexOf("\n  };", i)); };
  for (const name of ["handleSave", "persistPatch"]) {
    const body = fnBody(name);
    assert.match(body, /formBaseRef\.current = JSON\.stringify\(next\);/, `${name} refreshes the form's starting copy after a successful save`);
    assert.ok(body.indexOf("formBaseRef.current = JSON.stringify(next)") > body.indexOf("res.success === false"), `${name}: only after the failure check`);
  }
});

// ── 5. Logo / signature upload checks ───────────────────────────────────────
test("bug: Report signature / stamp upload took any file (a PDF printed as a broken image); images unchanged", () => {
  const f = (name, type, size = 1000) => ({ name, type, size });
  assert.equal(imageFileProblem(f("sig.png", "image/png"), 300 * 1024), "");
  assert.equal(imageFileProblem(f("sig.jpg", "image/jpeg", 300 * 1024), 300 * 1024), "", "exactly at the limit is fine (as before)");
  assert.equal(imageFileProblem(f("stamp.png", ""), 300 * 1024), "", "phone picker with no type: the name decides");
  assert.equal(imageFileProblem(f("stamp.svg", "image/svg+xml"), 300 * 1024), "");
  assert.match(imageFileProblem(f("terms.pdf", "application/pdf"), 300 * 1024), /pick an image/);
  assert.match(imageFileProblem(f("terms.pdf", ""), 300 * 1024), /pick an image/);
  assert.equal(imageFileProblem(f("big.png", "image/png", 300 * 1024 + 1), 300 * 1024), "Please use an image under 300 KB.", "same message as before");
  assert.match(imageFileProblem(null, 1), /Pick an image/);
  const src = read("src/modules/settings/SettingsPage.jsx");
  assert.match(src, /const bad = imageFileProblem\(f, 300 \* 1024\);/);
  assert.match(src, /const problem = imageFileProblem\(file, 600 \* 1024\);/);
});

// ── 6. Drive backup panel ───────────────────────────────────────────────────
test("bug: a failed status read during a backup stopped polling and left 'Backing up…' stuck", () => {
  const now = 1_000_000;
  const failed = { success: false, error: "network" };
  // The old rule: no runs in the reply → "not running" → stop.
  const oldStop = (r) => !(r?.runs || []).some((x) => x.status === "queued" || x.status === "running") && now > 0;
  assert.equal(oldStop(failed), true, "old: stopped on a failed read");
  assert.equal(shouldStopPolling(failed, now, 0), false);
  assert.equal(shouldStopPolling(null, now, 0), false);
  assert.equal(shouldStopPolling({ success: true, runs: [{ status: "running" }] }, now, 0), false);
  assert.equal(shouldStopPolling({ success: true, runs: [{ status: "ok" }] }, now, 0), true);
  assert.equal(shouldStopPolling({ success: true, runs: [] }, now, now + 1), false, "keeps watching after Connect");
  assert.equal(backupRunning([{ status: "queued" }]), true);
  assert.equal(backupRunning(null), false);
  const panel = read("src/modules/settings/DriveBackupPanel.jsx");
  assert.match(panel, /if \(shouldStopPolling\(r, Date\.now\(\), watchUntil\.current\)\) clearInterval\(t\);/);
  assert.doesNotMatch(panel, /text: r\.error \}/, "an error box is never empty");
});

// ── 7. Module switches never hide Settings ──────────────────────────────────
test("Modules: Settings, Users and Roles stay ON whatever is saved or set in the deployment", () => {
  for (const saved of [[], ["dashboard"], "machines", null, ["nope"]]) {
    for (const env of [null, "machines", "dashboard,inventory"]) {
      const eff = effectiveEnabledModules(saved, env);
      for (const id of ["settings", "users", "roles"]) assert.equal(isModuleOn(id, eff), true, `${id} with ${JSON.stringify(saved)} / ${env}`);
    }
  }
  assert.deepEqual(normaliseModuleSelection([]), ["settings", "users", "roles"]);
  assert.equal(envLockedModules("machines").includes("settings"), false);
});

// ── 8. Working calendar edge cases ──────────────────────────────────────────
test("Calendar: every day off, or a year of holidays, never hangs a timer", () => {
  const allOff = normalizeCalendar({ weekly_off_days: [0, 1, 2, 3, 4, 5, 6, 7, -1, "2"] });
  assert.deepEqual(allOff.weekly_off_days, [0, 1, 2, 3, 4, 5, 6]);
  const start = Date.parse("2026-12-07T04:30:00Z");
  const t0 = Date.now();
  assert.equal(workingMinutesBetween(start, start + 30 * 86400000, allOff), 0);
  assert.ok(Number.isFinite(addWorkingMinutes(start, 60, allOff)));
  assert.equal(upcomingOffDays(start, allOff).length, 60);
  assert.ok(Date.now() - t0 < 2000, "bounded loops");
  // Tuesday off + a holiday on a Tuesday: counted once; an override wins.
  const cal = normalizeCalendar({ weekly_off_days: [2], holidays: [{ date: "2026-12-08", name: "X" }, "2026-12-08"], working_days: ["2026-12-08"] });
  assert.equal(workingMinutesBetween(Date.parse("2026-12-07T18:30:00Z"), Date.parse("2026-12-08T18:30:00Z"), cal), 1440);
  assert.equal(normalizeCalendar({ holidays: [{ date: "25-12-2026" }, { date: "" }, null] }).holidays.length, 0, "bad holiday dates are ignored");
});

// ── 9. Reports and Settings render with missing data ────────────────────────
// Bundles the real components (esbuild, already a dev dependency through Vite) and
// renders them on the server: no BOM, no signatures, no certificate, archived
// items, empty / null lists, partial settings.
test("Reports and Settings render without crashing on missing data", async () => {
  const { build } = require("esbuild");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rs-render-"));
  const entry = path.join(dir, "entry.jsx");
  const imp = (p) => JSON.stringify(path.join(ROOT, p));
  fs.writeFileSync(entry, `
    import React from "react";
    import { renderToString } from "react-dom/server";
    import { CustomerMachineReport, OnHoldReport, PendingJobsReport, AtoZMachineReport, ReportCenterPage, HistoryPage } from ${imp("src/modules/reports/index.js")};
    import { SettingsPage } from ${imp("src/modules/settings/index.js")};
    export function run() {
      const out = [];
      const r = (name, el) => { try { const html = renderToString(el); out.push([name, "ok", html]); } catch (e) { out.push([name, String(e && e.message || e)]); } };
      const noBom  = { id: 1, bomKey: "GONE", serialNo: "", stage: "Assembly", status: "active", createdDate: "", trialCertificate: null };
      const ready  = { id: 2, bomKey: "X1", serialNo: "S1", stage: "Ready", currentDepartment: "Ready", status: "completed", createdDate: "5 Dec 2026", completedDate: "6 Dec 2026", isArchived: true, trialCertificate: {} };
      const blank  = { id: 3, bomKey: null, serialNo: null, stage: null, status: null };
      const hos = [
        { id: 1, machineId: 2, fromDepartment: "BOM Issued", toDepartment: "Assembly", status: "accepted", sentAt: "2026-12-05T09:00:00Z", acceptedAt: "2026-12-05T10:00:00Z", acceptedSignatureSvg: null, workedBy: null },
        { id: 2, machineId: 2, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "accepted", sentAt: "bad", acceptedAt: null, acceptedSignatureSvg: "" },
        { id: 3, machineId: 2, fromDepartment: "Trial", toDepartment: "Ready", status: "accepted", sentAt: "2026-12-06T09:00:00Z", acceptedAt: "2026-12-06T10:00:00Z", acceptedBy: "gone-user" },
        { id: 4, machineId: 1, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: "2026-12-06T09:00:00Z" },
      ];
      const full = { machineLog: [noBom, ready, blank], bomDefs: { X1: { label: "X", archived: true, items: null } }, handovers: hos,
        checklistResponses: [{ machineId: 2, department: "Assembly", answers: null }, { machineId: 2 }],
        pendingHandoverItems: [{ id: 1, machineId: 2, status: "open", description: null }, { id: 2, machineId: 2, status: "resolved", resolvedAt: "bad" }],
        items: { Cat: [{ code: "A1", name: "Bolt", isArchived: true, critical: true }] }, outwardLog: [{ serialNo: "S1", items: null }],
        auditLog: [{ type: "pending_fulfill", details: null }], attachments: [{ machineId: 2, kind: null }], allUsers: [],
        settings: { report: { master: { sections: null, access: "Admin" } } } };
      for (const id of [1, 2, 3, 99]) {
        r("customer " + id, <CustomerMachineReport machineId={id} {...full} />);
        r("company " + id, <AtoZMachineReport machineId={id} {...full} />);
      }
      r("customer, no bomDefs", <CustomerMachineReport machineId={2} machineLog={[ready]} bomDefs={null} />);
      r("on hold", <OnHoldReport {...full} />);
      r("pending jobs", <PendingJobsReport {...full} />);
      r("on hold, empty", <OnHoldReport />);
      r("pending jobs, empty", <PendingJobsReport />);
      for (const role of ["Admin", "super_admin", "Production Head"]) r("report center " + role, <ReportCenterPage {...full} currentUser={{ role }} />);
      r("report center, department login, no settings", <ReportCenterPage {...full} settings={null} currentUser={{ role: "Operator", departments: ["Assembly"] }} />);
      r("report center, nothing", <ReportCenterPage />);
      r("history", <HistoryPage auditLog={[{ ts: null, type: "x", details: null }]} pos={[{ id: 1, items: null, date: null }]} inwardLog={[{ date: "bad" }]} outwardLog={[{}]} pendingLog={[{}]} machineLog={[blank]} items={{ Cat: [{ code: "A", stock: null, min: null }] }} vendorList={[]} bomDefs={{}} settings={null} />);
      r("settings, null", <SettingsPage settings={null} />);
      r("settings, partial", <SettingsPage settings={{ report: null, department_workflow: null, po: null }} />);
      r("settings, all days off", <SettingsPage initialTab="department" settings={{ department_workflow: { weekly_off_days: [0,1,2,3,4,5,6] } }} />);
      r("settings, no tab left to show", <SettingsPage restrictTabs={["po"]} moduleOn={() => false} initialTab="po" />);
      r("settings, hidden tab picked", <SettingsPage initialTab="notifications" moduleOn={(m) => m !== "whatsapp"} />);
      for (const t of ["company", "po", "inventory", "department", "checklists", "employees", "reports", "notifications", "data", "modules"])
        r("settings tab " + t, <SettingsPage initialTab={t} isSuperAdmin onSaveModules={() => ({ success: true })} settings={{ report: null }} currentUser={{ role: "super_admin" }} />);
      return out;
    }`);
  const outfile = path.join(dir, "out.mjs");
  await build({
    entryPoints: [entry], bundle: true, platform: "node", format: "esm", outfile, jsx: "automatic", logLevel: "error",
    nodePaths: [path.join(ROOT, "node_modules")], absWorkingDir: ROOT,
    loader: { ".css": "empty", ".png": "dataurl", ".jpg": "dataurl", ".svg": "dataurl", ".glb": "empty", ".woff2": "empty" },
    define: { "import.meta.env": "{}" },
    banner: { js: `import { createRequire as __cr } from "module"; const require = __cr(${JSON.stringify(path.join(ROOT, "package.json"))});` },
  });
  const origErr = console.error, origInfo = console.info, origLog = console.log, origWarn = console.warn;
  console.error = console.info = console.log = console.warn = () => {};   // SSR useLayoutEffect warnings, env banner
  let results;
  try { results = (await import(pathToFileURL(outfile).href)).run(); }
  finally { console.error = origErr; console.info = origInfo; console.log = origLog; console.warn = origWarn; fs.rmSync(dir, { recursive: true, force: true }); }
  const crashed = results.filter((x) => x[1] !== "ok").map((x) => `${x[0]}: ${x[1]}`);
  assert.deepEqual(crashed, [], crashed.join("\n"));
  const html = Object.fromEntries(results.map((x) => [x[0], x[2] || ""]));
  // A tab of a switched-OFF module never shows its content (WhatsApp keys here).
  assert.doesNotMatch(html["settings, hidden tab picked"], /WhatsApp Integration/);
  assert.match(html["settings tab notifications"], /WhatsApp Integration/);
});

// Role visibility snapshot (2026-12-07). LOCAL TEST DATA ONLY (VITE_USE_SUPABASE=false build).
// Why: on 6 Dec "audit" agents silently HID buttons and alerts from some roles (Outward ⋮ Edit BOM /
// Duplicate / Archive for Store Manager and Production, Dashboard PO tiles, low-stock bell alerts), and
// on 30 Oct an agent collapsed the item media section. The other tests only checked that names exist
// in the code, not that a person in that role can SEE them.
//
// For each default role (Super Admin, Admin, Purchase Manager, Store Manager, Production, Department
// Staff), at 1366 and 390 wide, this suite signs in, opens every page the role's menu lists, and records
// which of ~100 key UI elements (taken from FEATURE-MAP §22) are VISIBLE: not display:none / hidden /
// inert / aria-hidden, not inside a closed <details> or a collapsed (zero-height / clipped) section, not
// transparent, and inside the viewport after scrolling it into view. Some elements live in a pop-up
// (bell, + Add Item, Edit item, ⋮ BOM menu, + New BOM, Settings → Data & Backup): the suite opens it first.
//
// The result is compared with tests/snapshots/role-visibility.json:
//   * a page or element that was VISIBLE for a role at a width and is now hidden or missing → FAIL;
//   * a new visible page / element → a NOTE only (refresh the snapshot in a PR the owner approved).
// Changing tests/snapshots/role-visibility.json needs the owner's yes, quoted in the PR body (CLAUDE.md).
//
// Env: ROLE_VIS_UPDATE=1   write the snapshot from this run (still prints every difference)
//      RV_WIDTHS="1366"    RV_ROLES="Store Manager,Production"   (dev only: CI checks everything)
//      RV_OUT=/path.json   also write this run's raw result
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, track, settle, waitSignedIn } from "./lib/helpers.mjs";

const SNAP = new URL("../snapshots/role-visibility.json", import.meta.url);
const UPDATE = process.env.ROLE_VIS_UPDATE === "1";
const { ok, done } = makeOk();

// ── Local test data: every role, low + critical stock, POs, a follow-up, pending stock, machines in every
// department, a hand-over waiting for Mechanical, a Ready machine, a rack BOM, a vendor link. ─────────────
const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_office", username: "office", password: pw("office123"), fullName: "Office Admin", role: "Admin", status: "active" },
    { id: "u_buyer", username: "buyer", password: pw("buyer123"), fullName: "Purchase Buyer", role: "Purchase Manager", status: "active" },
    { id: "u_store", username: "store", password: pw("store123"), fullName: "Store Keeper", role: "Store Manager", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
    { id: "u_staff", username: "staff", password: pw("staff123"), fullName: "Sonu (Assembly)", role: "dept_staff", status: "active", departments: ["Assembly"] },
  ]));
  localStorage.removeItem("erp_roles");   // the built-in DEFAULT_ROLES
  const it = (code, name, unit, stock, min, status, extra = {}) => ({ id: code, code, name, unit, stock, min, max: 0, status, trend: [stock, stock, stock, stock, stock], history: [{ date: "01 Nov 2026", event: "Opening", change: 0, qty: stock }], location: "R1", lastPurchaseRate: 10, vendor: "Acme Tools", vendorLinks: [], ...extra });
  localStorage.setItem("erp_items", JSON.stringify({
    Mechanical: [it("BOLT-M8", "Bolt M8", "Nos", 100, 10, "safe", { vendorId: "v-acme", vendorLinks: [{ vendorId: "v-acme", vendorName: "Acme Tools", role: "Preferred" }] }), it("GBX", "Gearbox", "Nos", 1, 10, "critical")],
    Electrical: [it("WIRE-2", "Wire 2mm", "Meter", 6, 8, "warning")],
    Hardware: [it("GREASE", "Grease", "Kg", 5, 1, "safe")],
  }));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: "v-acme", name: "Acme Tools", status: "preferred", priority: "Preferred", contact: "Raj", phone: "9800000000", email: "", gst: "", address: "", city: "Pune", notes: "", archived: false }]));
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "BOLT-M8", qty: 8 }, { code: "WIRE-2", qty: 2 }] } }));
  const m = (id, serialNo, stage, enteredH, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo, stage, status: "active", currentDepartment: stage, departmentEnteredAt: h(enteredH), createdDate: "29 Oct 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "SN-101", "Mechanical", 30), m(2, "SN-102", "Assembly", 5, { pendingHandoverId: 21 }), m(3, "SN-103", "Electrical", 3),
    m(4, "SN-104", "Assembly", 8, { rackSlot: "M-10-1#1" }), m(6, "SN-106", "Trial", 2),
    { id: 5, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-105", stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "31 Oct 2026", createdDate: "25 Oct 2026", history: [] },
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([{ id: 21, machineId: 2, bomKey: "M-10", serialNo: "SN-102", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120, releaseRequired: false }]));
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 1, machineId: 1, description: "Belt guard rattles", assignedDepartment: "Mechanical", raisedInDepartment: "Trial", kind: "fault", status: "open", raisedAt: h(4) },
    { id: 2, machineId: 4, description: "Wire the panel lamp", assignedDepartment: "Assembly", raisedInDepartment: "Assembly", kind: "owed", status: "open", raisedAt: h(2), reason: "lamp not available", receivedQty: 0, receipts: [] },
  ]));
  localStorage.setItem("erp_pending", JSON.stringify([{ code: "WIRE-2", name: "Wire 2mm", unit: "Meter", category: "Electrical", pendingQty: 4, issueQty: 0, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", date: "01 Nov 2026", issueId: 9001, serialNo: "SN-104" }]));
  const line = (code, name, unit, category, qty, rate) => ({ code, name, unit, category, qty, rate, amount: qty * rate });
  localStorage.setItem("erp_pos", JSON.stringify([
    { id: "PO-1", vendor: "Acme Tools", status: "pending", date: "01 Dec 2026", priority: "normal", amount: 500, lineItems: [line("GBX", "Gearbox", "Nos", "Mechanical", 10, 50)] },
    { id: "PO-2", vendor: "Acme Tools", status: "ordered", date: "02 Dec 2026", orderedDate: "02 Dec 2026", eta: "10 Dec 2026", priority: "normal", amount: 100, lineItems: [line("BOLT-M8", "Bolt M8", "Nos", "Mechanical", 20, 5)] },
  ]));
  localStorage.setItem("erp_followups", JSON.stringify([{ id: "FU-1", poId: "PO-2", vendor: "Acme Tools", nextFollowUp: new Date().toISOString().slice(0, 10), notes: [], status: "active" }]));
  localStorage.setItem("erp_inward", JSON.stringify([{ id: "IN-1", date: "01 Dec 2026", code: "BOLT-M8", item: "Bolt M8", qty: 10, unit: "Nos", vendor: "Acme Tools", notes: "" }]));
  localStorage.setItem("erp_outward", JSON.stringify([{ id: "OUT-1", date: "02 Dec 2026", code: "BOLT-M8", item: "Bolt M8", qty: 2, unit: "Nos", type: "manual" }]));
  for (const k of ["erp_checklist_responses", "erp_dept_ratings", "erp_attachments"]) localStorage.setItem(k, "[]");
};

const ROLES = [
  ["Super Admin", "admin", "admin123"], ["Admin", "office", "office123"], ["Purchase Manager", "buyer", "buyer123"],
  ["Store Manager", "store", "store123"], ["Production", "mech", "mech123"], ["Department Staff", "staff", "staff123"],
].filter(([r]) => !process.env.RV_ROLES || process.env.RV_ROLES.split(",").map((s) => s.trim()).includes(r));
const WIDTHS = (process.env.RV_WIDTHS || "1366 390").split(/\s+/).filter(Boolean).map(Number);

// ── The curated key elements (FEATURE-MAP §22 numbers in brackets). [id, page, name regex, css?, group?]
// page: the sidebar label, or "*" = the app shell on whatever page is open. name = aria-label, else the
// visible text, placeholder, title or value. group: a pop-up the suite opens first (GROUPS below).
const CTL = "button, [role=button], [role=menuitem], [role=tab], a, input, select, textarea";
const HEAD = "h1, h2, h3, h4, th, [role=columnheader]";
const E = [
  // shell
  ["shell.bell", "*", /^Notifications/, "button"],
  ["shell.search", "*", /^Search( ⌘K)?$/, "button"],                                                       // [75]
  ["shell.theme-switch", "*", /^(Light|Dark)( mode)?$/, "button"],                                   // [76]
  // bell alert types (opened from the bell)
  ["bell.critical-stock", "*", /^Critical: /, "button", "bell"],                                    // [1]
  ["bell.low-stock", "*", /^Low Stock: /, "button", "bell"],                                        // [1]
  ["bell.po-approval", "*", /^PO Approval Needed: /, "button", "bell"],
  ["bell.follow-up", "*", /^Follow-Up Due: /, "button", "bell"],
  ["bell.pending-materials", "*", /Pending Materials? Awaiting/, "button", "bell"],
  ["bell.machine-ready", "*", /Machine Ready: /, "button", "bell"],
  ["bell.machine-waiting", "*", /(Waiting for you to accept|On the rack for you): /, "button", "bell"],
  // Dashboard [4, 4a, 57, 58, 59]
  ["dash.new-po", "Dashboard", /^\+ New PO$/],
  ["dash.production-line", "Dashboard", /^Production line today/, "h2"],
  ["dash.line-3d-toggle", "Dashboard", /^3D view$/, "button"],
  ["dash.data-health", "Dashboard", /^Data health/, "button"],
  ["dash.tile-total-skus", "Dashboard", /Total SKUs/, "button"],
  ["dash.tile-critical-stock", "Dashboard", /Critical Stock\s+\d+ warning/, "button"],
  ["dash.tile-pending-pos", "Dashboard", /Pending POs/, "button"],
  ["dash.tile-open-po-value", "Dashboard", /Open PO Value/, "button"],
  ["dash.tile-in-production", "Dashboard", /In Production/, "button"],
  ["dash.tile-machines-ready", "Dashboard", /Machines Ready/, "button"],
  ["dash.tile-pending-materials", "Dashboard", /Pending Materials/, "button"],
  ["dash.tile-pending-approvals", "Dashboard", /Pending Approvals/, "button"],
  ["dash.tile-follow-up", "Dashboard", /In Follow Up/, "button"],
  ["dash.delayed-machines", "Dashboard", /Delayed machines/, "button"],
  ["dash.on-hold", "Dashboard", /On Hold\s+Acceptance overdue/, "button"],
  ["dash.awaiting-acceptance", "Dashboard", /Awaiting acceptance/, "button"],
  ["dash.open-pending-jobs", "Dashboard", /Open pending jobs/, "button"],
  ["dash.critical-stock-card", "Dashboard", /^View All →$/, "button"],
  ["dash.po-approvals-card", "Dashboard", /^Open Pipeline →$/, "button"],
  ["dash.materials-blocking-card", "Dashboard", /^View Pending →$/, "button"],
  ["dash.active-machines-card", "Dashboard", /^View Tracker →$/, "button"],
  ["dash.recent-movements", "Dashboard", /^Full Ledger →$/, "button"],
  // Item Master [3, 14, 17, 18, 82]
  ["items.price-changes", "Item Master", /^Price changes$/],
  ["items.export", "Item Master", /^Export$/],
  ["items.import", "Item Master", /^Import$/],   // owner 2027-01-01 18:11: ONE Import (was "Import Items")
  ["items.clear-demo-data", "Item Master", /Clear Demo Data$/],
  ["items.add-item", "Item Master", /^\+ Add Item$/],
  ["items.idle-stock", "Item Master", /^Idle stock/],
  ["items.attention", "Item Master", /^ATTENTION/i],
  ["items.filter-critical", "Item Master", /^Critical \(\d+\)$/],
  ["items.filter-low", "Item Master", /^Low \(\d+\)$/],
  ["items.add-stock", "Item Master", /^Add Stock: /],
  ["items.remove-stock", "Item Master", /^Remove Stock: /],
  ["items.edit-item", "Item Master", /^Edit item: /],
  ["items.status-column", "Item Master", /^STATUS/i, HEAD],
  ["items.location-column", "Item Master", /^LOCATION/i, HEAD],                                      // [12]
  // Item form (+ Add Item / Edit item) [2, 12, 15]
  ["itemform.min-stock", "Item Master", /.+/, "input[aria-labelledby=item-min-stock]", "addItem"],
  ["itemform.storage-location", "Item Master", /.*/, "input[aria-labelledby=item-storage-location]", "addItem"],
  ["itemform.more-details-toggle", "Item Master", /^Purchase \/ Vendor \/ Media details/, "button", "addItem"],
  ["itemform.vendor-picker", "Item Master", /select vendors|Add more vendors/i, "input", "addItem"],
  ["itemform.photo-upload", "Item Master", /^Upload$/, "@Item Photo button", "addItem"],          // item media (collapsed 2026-10-30)
  ["itemform.drawing-upload", "Item Master", /^Upload$/, "@Design / Drawing button", "addItem"],
  ["itemform.expanded-vendor-picker", "Item Master", /select vendors|Add more vendors/i, "input", "addItemMore"],
  ["itemform.expanded-photo-upload", "Item Master", /^Upload$/, "@Item Photo button", "addItemMore"],
  ["itemform.expanded-drawing-upload", "Item Master", /^Upload$/, "@Design / Drawing button", "addItemMore"],
  ["itemform.vendor-role", "Item Master", /^Preference for Acme Tools$/, "select", "editItemMore"],   // vendor preference (select aria-label)
  // Inward [21]
  ["inward.submit", "Inward", /^Submit Inward$/],
  ["inward.export-log", "Inward", /^Export Log$/],
  ["inward.log", "Inward", /^Inward Log$/, "h2"],
  // Outward [25]
  ["outward.new-bom", "Outward", /^\+ New BOM$/],
  ["outward.bom-kebab", "Outward", /^BOM actions$/, "button"],
  ["outward.manual-issue", "Outward", /^Issue Stock$/],
  ["outward.history", "Outward", /^Outward History$/, "h2"],
  ["outward.menu-open-bom", "Outward", /Open BOM \(Issue\)$/, "[role=menu] button", "bomMenu"],
  ["outward.menu-edit-bom", "Outward", /Edit BOM$/, "[role=menu] button", "bomMenu"],
  ["outward.menu-duplicate", "Outward", /Duplicate BOM$/, "[role=menu] button", "bomMenu"],
  ["outward.menu-archive", "Outward", /Archive BOM$/, "[role=menu] button", "bomMenu"],
  ["bomform.trial-cert-choice", "Outward", /.*/, "select#bom-trial-cert-form", "editBom"],           // [51] Standard / SRM
  // Pending Stock [24]
  ["pending.issue-all", "Pending Stock", /Issue All Available/],
  ["pending.clear-all", "Pending Stock", /^Clear All$/],
  ["pending.give-all", "Pending Stock", /^Give All/],
  ["pending.view-bom", "Pending Stock", /^View BOM$/],
  ["pending.give-material", "Pending Stock", /Give Material$/],
  // Order Pipeline [5, 8, 60, 62]
  ["po.low-stock-column", "Order Pipeline", /^(🔴\s*)?Low Stock$/, "span"],
  ["po.low-stock-create-po", "Order Pipeline", /^\+ Create PO$/],
  ["po.search-center", "Order Pipeline", /^Search$/],
  ["po.create-vendor-po", "Order Pipeline", /^Create Vendor PO$/],
  ["po.new-po", "Order Pipeline", /^\+ New PO$/],
  ["po.approve", "Order Pipeline", /^Approve$/],
  ["po.reject", "Order Pipeline", /^Reject$/],
  ["po.view-po", "Order Pipeline", /^View PO$/],
  ["po.follow-up-done", "Order Pipeline", /Mark Follow-Up Done$/],
  ["po.mark-received", "Order Pipeline", /^Mark Received$/],
  // Machine Tracker — office view [11, 28, 30, 31, 34, 37, 44, 48, 52]
  ["mt.reports", "Machine Tracker", /^Reports$/],
  ["mt.departments-called", "Machine Tracker", /^Departments called/],
  ["mt.search", "Machine Tracker", /^Search machine/, "input"],
  ["mt.issue-bom-section", "Machine Tracker", /^BOM Outward$/, "h2"],
  ["mt.open-bom", "Machine Tracker", /^Open BOM →$/],
  ["mt.bom-kebab", "Machine Tracker", /^BOM actions$/, "button"],
  ["mt.menu-edit-bom", "Machine Tracker", /Edit BOM$/, "[role=menu] button", "bomMenu"],
  ["mt.menu-duplicate", "Machine Tracker", /Duplicate BOM$/, "[role=menu] button", "bomMenu"],
  ["mt.menu-archive", "Machine Tracker", /Archive BOM$/, "[role=menu] button", "bomMenu"],
  ["mt.tile-pending-acceptance", "Machine Tracker", /^Pending Acceptance/],
  ["mt.tile-on-hold", "Machine Tracker", /^On HOLD/],
  ["mt.tile-active-builds", "Machine Tracker", /^Active Builds\s+\d/],
  ["mt.tile-pending-jobs", "Machine Tracker", /^Pending Jobs\s+\d/],
  ["mt.delay-reasons", "Machine Tracker", /^Why machines got delayed/],
  ["mt.rack-slot", "Machine Tracker", /^M-10 \(1\): /],
  ["mt.fill-rack", "Machine Tracker", /Fill Rack$/],
  ["mt.report-issue", "Machine Tracker", /^Report Issue$/],
  ["mt.hold", "Machine Tracker", /^(ON HOLD|Put on hold)$/],
  ["mt.finish-transfer", "Machine Tracker", /^(Finish (& Transfer|→)|Done — put back on rack )/],   // 2026-12-31 (owner 14:16 / 16:53): an Assembly rack machine's finish reads "Done — put back on rack <slot>" (same button, same modal)
  ["mt.accept", "Machine Tracker", /^(✓ Accept Machine|Accept into )/],
  ["mt.delete-machine", "Machine Tracker", /^Delete$/],
  ["mt.customer-report", "Machine Tracker", /^Customer report$/],
  ["mt.history", "Machine Tracker", /^History$/],
  ["mt.work-completed", "Machine Tracker", /Work completed$/],
  ["mt.my-dashboard", "Machine Tracker", /^My Dashboard$/],                                          // [47]
  ["mt.arrival-alert", "Machine Tracker", /^Arrival alert/],                                         // [49]
  // Vendors [17, 19, 61]
  ["vendors.add", "Vendors", /^\+ Add Vendor$/],
  ["vendors.import", "Vendors", /^Import$/],
  ["vendors.search", "Vendors", /^Search vendors$/, "input"],
  ["vendors.whatsapp", "Vendors", /^WA$/],
  // Analytics / AI [74]
  ["analytics.po-value-chart", "Analytics", /^PO Value by Month/, "h2"],
  ["analytics.stock-status", "Analytics", /^Stock Status$/, "h2"],
  ["ai.ask", "AI Assistant", /^Ask the AI assistant$/, "input"],
  ["ai.quick-critical", "AI Assistant", /Show critical stock$/],
  // History & Reports [9, 18, 52, 55]
  ["history.low-stock-tab", "History & Reports", /^Low Stock$/],
  ["history.reports-dashboard", "History & Reports", /^Reports Dashboard$/],
  ["history.export-csv", "History & Reports", /^CSV$/],
  ["history.export-excel", "History & Reports", /^Excel$/],
  ["history.export-pdf", "History & Reports", /^PDF$/],
  // Audit Trail [56]
  ["audit.export-csv", "Audit Trail", /^CSV$/],
  ["audit.export-excel", "Audit Trail", /^Excel$/],
  ["audit.search", "Audit Trail", /^Search the audit trail$/, "input"],
  // Settings [54, 69, 70, 71, 72]
  ["settings.save", "Settings", /^Save Changes$/],
  ["settings.dept-checklists-tab", "Settings", /^Department Checklists$/],
  ["settings.employees-tab", "Settings", /^Employees$/],
  ["settings.report-master-tab", "Settings", /^Report Master$/],
  ["settings.modules-tab", "Settings", /^Modules$/],
  ["settings.backup-now", "Settings", /Back ?up now$/i, "button", "settingsBackup"],
  // Users & Roles [66, 68]
  ["users.add", "User Management", /^(\+ )?Add User$/],
  ["users.reset-pw", "User Management", /^Reset (PW|password)$/],
  ["users.disable", "User Management", /^Disable$/],
  ["roles.reset-defaults", "Role Management", /^Reset to Defaults$/],
  ["roles.new-role", "Role Management", /^\+ New Role$/],
];

// Pop-ups: how to open one (a button name inside the page), and the elements' search root.
// A fold toggle (4th field "toggle"): tapped only while the section is folded. Since #523 the
// Purchase / Vendor / Media section opens by default, and a blind tap would fold it again.
const SHOW_MORE = [/^Purchase \/ Vendor \/ Media details/, "button", "[role=dialog]", "toggle"];
const GROUPS = {
  bell:           { open: [[/^Notifications/, "button"]], root: "[role=dialog][aria-label=Notifications]", inNav: true },
  addItem:        { open: [[/^\+ Add Item$/, CTL]], root: "[role=dialog]" },
  addItemMore:    { open: [[/^\+ Add Item$/, CTL], SHOW_MORE], root: "[role=dialog]" },
  editItemMore:   { open: [[/^Edit item: Bolt M8$/, CTL], SHOW_MORE], root: "[role=dialog]" },
  bomMenu:        { open: [[/^BOM actions$/, "button"]], root: "main" },
  // 2026-12-14 17:47: BOM edit has real tabs; the Standard / SRM choice lives in the "Trial report" tab.
  editBom:        { open: [[/^BOM actions$/, "button"], [/Edit BOM$/, "[role=menu] button"], [/Edit BOM$/, "button"], [/Trial report$/, "button[data-bom-edit-tab]"]], root: "body", reload: true },
  settingsBackup: { open: [[/^Data & Backup$/, CTL]], root: "main", reload: true },
};

// ── In-page: for each spec find the candidates and say why each is or is not visible ─────────────────
// Runs in the page, one call per batch. spec = { css, rx: [source, flags], root }. Returns, per spec, ""
// (a candidate is visible: it gets data-rv-hit=<spec index>) or the reason the first candidate is not.
const rvCheck = async (specs) => {
  const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const name = (e) => ((e.getAttribute("aria-label") || e.innerText || e.getAttribute("placeholder") || e.getAttribute("title") || (e.tagName === "SELECT" || e.tagName === "INPUT" ? e.value : "") || "") + "").trim().replace(/\s+/g, " ");
  const find = ({ css, rx, root }) => {
    const re = new RegExp(rx[0], rx[1]);
    const roots = root ? [...document.querySelectorAll(root)] : [document.body];
    let list = [], sel = css;
    for (const r of roots) {
      let scopes = [r];
      const at = /^@(.+?) (\S+)$/.exec(css || "");   // "@Label text css": inside the box that holds that label
      if (at) {
        sel = at[2];
        scopes = [...r.querySelectorAll("div, span, label")].filter((e) => e.children.length === 0 && (e.textContent || "").trim() === at[1]).map((e) => e.parentElement);
      }
      for (const s of scopes) list.push(...s.querySelectorAll(sel));
    }
    return [...new Set(list)].filter((e) => !e.closest("#erp-build-badge") && re.test(name(e))).slice(0, 12);
  };
  const why = (el) => {
    if (!el.isConnected) return "gone";
    let op = 1;
    for (let a = el; a && a.nodeType === 1; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.display === "none") return "display:none";
      if (s.visibility === "hidden" || s.visibility === "collapse") return "visibility:hidden";
      if (s.contentVisibility === "hidden") return "content-visibility:hidden";
      if (a.hasAttribute("inert")) return "inert";
      if (a.getAttribute("aria-hidden") === "true") return "aria-hidden";
      if (a !== el && a.tagName === "DETAILS" && !a.open && !el.closest("summary")) return "inside a closed section";
      if (a.hidden) return "hidden attribute";
      op *= +s.opacity;
    }
    if (op < 0.1) return `transparent (opacity ${op.toFixed(2)})`;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return `zero size (${Math.round(r.width)}x${Math.round(r.height)})`;
    // clipped by an overflow box (a collapsed section is usually height 0 + overflow hidden) or off screen
    let L = Math.max(r.left, 0), T = Math.max(r.top, 0), R = Math.min(r.right, innerWidth), B = Math.min(r.bottom, innerHeight);
    for (let a = el.parentElement; a && a !== document.documentElement; a = a.parentElement) {
      const s = getComputedStyle(a);
      if (s.overflowX !== "visible" || s.overflowY !== "visible" || s.clipPath !== "none") {
        const q = a.getBoundingClientRect();
        if (s.overflowX !== "visible") { L = Math.max(L, q.left); R = Math.min(R, q.right); }
        if (s.overflowY !== "visible") { T = Math.max(T, q.top); B = Math.min(B, q.bottom); }
      }
      if (s.position === "fixed") break;
    }
    if (R - L < 2 || B - T < 2) return `clipped / collapsed / off screen (${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)})`;
    return "";
  };
  // Let every finite animation / transition that is still running finish first (capped at 1.5 s), so
  // nothing is measured mid-slide. The phone nav drawer's slide is a `.app-sidebar { transition: … !important }`
  // rule that beats the `*` reset in calm(): the bell inside it was caught at x=-171 (CI 2026-12-11,
  // Production @390). Endless loops (spinners, pulses) are ignored.
  const finite = (a) => { try { return a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming?.().endTime); } catch { return false; } };
  await Promise.race([Promise.all((document.getAnimations?.() || []).filter(finite).map((a) => a.finished.catch(() => {}))), wait(1500)]);
  await frame();
  document.querySelectorAll("[data-rv-hit]").forEach((e) => e.removeAttribute("data-rv-hit"));
  const out = [];
  for (let k = 0; k < specs.length; k++) {
    const cands = find(specs[k]);
    let res = cands.length ? null : "missing";
    for (const el of cands) {
      el.scrollIntoView({ block: "center", inline: "nearest" });
      await frame();
      let w = why(el);
      // a card below the fold rises in once scrolled to (worldMotion .wu-reveal): give it a moment
      for (let t = 0; t < 4 && w.startsWith("transparent"); t++) { await wait(150); w = why(el); }
      // 2027-01-02 (owner 14:42, department phone): an action folded behind its card's "More" row, or a job row in the
      // "Pending jobs" drawer of the left menu, counts as visible only if ONE tap shows it — that tap is made here and the
      // element is measured again (still visible, on screen, not covered). Nothing else is relaxed.
      const more = w && el.closest(".wu-card[data-dpx-compact]")?.querySelector('.dpx-more[aria-expanded="false"]');
      if (more) { more.click(); await frame(); await frame(); el.scrollIntoView({ block: "center", inline: "nearest" }); await frame(); w = why(el); }
      const drawer = w && el.closest('[data-dpx-jobs=""]') && document.querySelector("[data-dept-jobs-entry]");
      if (drawer) {
        drawer.click(); await wait(400); await frame(); el.scrollIntoView({ block: "center", inline: "nearest" }); await frame(); w = why(el);
        document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); await wait(250);
        if (!w) { res = ""; break; }   // measured inside the open drawer; it closes again so the page behind is measured as before
      }
      if (!w) { el.setAttribute("data-rv-hit", String(k)); res = ""; break; }
      if (res === null) res = w;
    }
    out.push(res);
  }
  scrollTo(0, 0);
  return out;
};

const all = {};   // role -> width -> { pages, visible, hidden: {id: why} }
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
// One role at one width, in its own fresh browser context (fresh local data, fresh session).
const runOne = async (role, user, pass, W) => {
  const mobile = W < 600;
  const ctx = await b.newContext({ viewport: { width: W, height: mobile ? 844 : 900 }, isMobile: mobile, hasTouch: mobile });
  const p = await ctx.newPage(); const errs = []; p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
  await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
  await p.locator("#login-username").waitFor({ timeout: 15000 });
  await p.locator("#login-username").fill(user); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await waitSignedIn(p);
  ok(`${role} @${W}: signed in`, !(await p.locator("#login-username").count()));
  // the local-only "Live database not connected" strip; motion off so what we measure is at rest (the phone
  // nav drawer has its own `!important` transition in world-ui.css, so it is switched off by name too)
  const calm = () => p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important} *,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;transition-duration:0s!important;transition-delay:0s!important} html body .app-sidebar,html body .app-sidebar.is-open{transition:none!important}" });
  await calm();
  const anyDialog = () => p.evaluate(() => [...document.querySelectorAll(".modal-backdrop, [role=dialog], [aria-modal=true]")].some((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== "hidden" && !e.closest("aside, .nav-backdrop"); }));
  const closeAll = async () => {
    for (let k = 0; k < 4 && await anyDialog(); k++) {
      if (k < 2) await p.keyboard.press("Escape");
      else await p.locator(".modal-x:visible, [aria-label='Close']:visible, button:visible:text-is('Cancel'), button:visible:text-is('✕'), button:visible:text-is('×')").last().click({ timeout: 2000 }).catch(() => {});
      await settle(p, 500, 120);
    }
    if (await p.locator("[role=menu]:visible").count()) { await p.mouse.click(2, mobile ? 300 : 450); await settle(p, 300, 100); }
  };
  await closeAll();   // e.g. the Ready popup an admin gets on sign-in
  const navOpen = async () => (await p.locator(".nav-backdrop:visible").count()) > 0;
  // the tab bar's "More", or the ☰ "Open navigation" of a one-page login (no tab bar)
  const openNav = async () => { if (mobile && await navOpen()) return; const m = p.locator('[data-nav-more]:visible, [aria-label="Open navigation"]:visible'); if (await m.count()) { await m.first().click(); await settle(p, 500, 120); } };
  const closeNav = async () => {
    for (let k = 0; k < 3 && mobile && await navOpen(); k++) {
      if (k === 0) await p.keyboard.press("Escape"); else await p.locator(".nav-backdrop:visible").first().click({ position: { x: W - 10, y: 400 }, force: true, timeout: 2000 }).catch(() => {});
      await settle(p, 300, 100);
    }
  };
  await openNav();
  const pages = [...new Set((await p.locator("aside button.sb-item").allInnerTexts()).map((l) => l.split("\n")[0].trim()).filter(Boolean))];
  await closeNav();
  // open a page from the menu and wait until it is really there: its menu entry is the current page and
  // the lazy page chunk has replaced the "Loading page" skeleton (a busy CI box can take seconds)
  const goto = async (label) => {
    for (let k = 0; k < 3; k++) {
      await closeAll();
      if (mobile) await openNav();   // the phone menu is a drawer: its items exist off screen while it is closed
      const item = p.locator("aside button.sb-item").filter({ hasText: label }).first();
      await item.click({ timeout: 5000 }).catch(() => {});
      const ok1 = await p.waitForFunction((label) => [...document.querySelectorAll("aside button.sb-item[aria-current=page]")].some((b) => (b.innerText || "").split("\n")[0].trim() === label)
        && !document.querySelector("[data-page-loading]"), label, { timeout: 15000 }).then(() => true).catch(() => false);
      await settle(p, 1500);
      await closeNav();
      await p.evaluate(() => window.scrollTo(0, 0));
      if (ok1) return;
    }
    throw new Error(`could not open the page "${label}"`);   // → the one retry of this role / width
  };
  // specs: [[css, rx, root]] → per spec "" (visible) or why not
  const checkAll = (specs) => p.evaluate(rvCheck, specs.map(([css, rx, root]) => ({ css, rx: [rx.source, rx.flags], root: root || null })));
  const check = async (css, rx, root) => (await checkAll([[css, rx, root]]))[0];
  const res = { pages, visible: [], hidden: {} };
  const record = (id, why) => { if (!why) res.visible.push(id); else res.hidden[id] = why; };
  const byPage = new Map();
  for (const e of E) { const k = e[1]; if (!byPage.has(k)) byPage.set(k, []); byPage.get(k).push(e); }
  const shell = byPage.get("*") || [];
  const firstPage = pages[0];
  for (const label of pages) {
    await goto(label);
    const here = [...(label === firstPage ? shell : []), ...(byPage.get(label) || [])];
    const plain = here.filter((e) => !e[4]);
    // on a phone the bell / search / theme switch live in the "More" drawer: open it for the shell items
    const shellPlain = mobile && label === firstPage ? shell.filter((e) => !e[4]) : [];
    if (shellPlain.length) { await openNav(); (await checkAll(shellPlain.map(([, , rx, css]) => [css || CTL, rx]))).forEach((w, k) => record(shellPlain[k][0], w)); await closeNav(); }
    const rest = plain.filter((e) => !shellPlain.includes(e));
    (await checkAll(rest.map(([, , rx, css]) => [css || CTL, rx]))).forEach((w, k) => record(rest[k][0], w));
    // pop-ups
    for (const g of [...new Set(here.filter((e) => e[4]).map((e) => e[4]))]) {
      const G = GROUPS[g]; const members = here.filter((e) => e[4] === g);
      await closeAll(); await p.evaluate(() => window.scrollTo(0, 0));
      if (mobile && G.inNav) await openNav();
      // the opener: one or more taps (each must be visible), e.g. ⋮ → Edit BOM → ✏️ Edit BOM
      let blocked = "";
      for (const [rx, css, root, kind] of G.open) {
        const w = await check(css, rx, root || null);
        if (w) { blocked = w; break; }
        // a fold toggle that is already open (aria-expanded="true", or its "▲ Hide" label) is left open
        if (kind === "toggle" && await p.locator('[data-rv-hit="0"]').first().evaluate((el) =>
          el.getAttribute("aria-expanded") === "true" || /▲\s*Hide/.test(el.innerText || "")).catch(() => false)) continue;
        await p.locator('[data-rv-hit="0"]').first().click({ timeout: 4000 }).catch(() => {});
        await settle(p, 1000, 150);
      }
      if (blocked) { for (const [id] of members) record(id, `opener not visible (${blocked})`); await closeAll(); await closeNav(); continue; }
      await settle(p, 1000, 150);
      (await checkAll(members.map(([, , rx, css]) => [css || CTL, rx, G.root]))).forEach((w, k) => record(members[k][0], w));
      await closeAll(); await closeNav();
      if (G.reload) {   // a drawer / tab that Escape does not close: reload the page (the session survives)
        await p.reload({ waitUntil: "networkidle" }); await settle(p, 1500); await calm(); await closeAll(); await goto(label);
      }
    }
  }
  // elements of pages this role cannot open: recorded as hidden (page not in the menu)
  for (const [id, page] of E) if (page !== "*" && !pages.includes(page)) res.hidden[id] = "page not in this role's menu";
  res.visible.sort();
  (all[role] ||= {})[W] = res;
  ok(`${role} @${W}: no page errors`, errs.length === 0, errs.join(" | "));
  console.log(`  ${role} @${W}: ${pages.length} pages, ${res.visible.length}/${E.length} key elements visible`);
  await ctx.close();
};
// RV_PAR role/width runs at a time (default 2: each is one browser tab in its own context)
const jobs = ROLES.flatMap(([role, user, pass]) => WIDTHS.map((W) => [role, user, pass, W]));
const PAR = Math.max(1, Number(process.env.RV_PAR || 2));
await Promise.all(Array.from({ length: PAR }, async () => {
  for (let job; (job = jobs.shift());) {
    const [role, user, pass, W] = job;
    // a renderer crash / navigation error on a busy box is not a visibility finding: one retry, then fail
    for (let attempt = 1; attempt <= 2; attempt++) {
      try { await runOne(role, user, pass, W); break; }
      catch (e) { console.log(`  ${role} @${W}: attempt ${attempt} broke: ${String(e).split("\n")[0].slice(0, 160)}`); if (attempt === 2) ok(`${role} @${W}: could be checked`, false, String(e).slice(0, 200)); }
    }
  }
}));

if (process.env.RV_OUT) fs.writeFileSync(process.env.RV_OUT, JSON.stringify(all, null, 1));

// ── Compare with the snapshot ───────────────────────────────────────────────────────────────────────
let snap = null;
try { snap = JSON.parse(fs.readFileSync(SNAP, "utf8")); } catch { snap = null; }
ok("snapshot tests/snapshots/role-visibility.json exists", !!snap || UPDATE, "run once with ROLE_VIS_UPDATE=1 (owner's yes needed)");
const notes = [];
for (const [role, byW] of Object.entries(all)) for (const [W, now] of Object.entries(byW)) {
  const was = snap?.roles?.[role]?.[W];
  if (!was) { if (snap) notes.push(`${role} @${W}: not in the snapshot yet`); continue; }
  const lostPages = was.pages.filter((x) => !now.pages.includes(x));
  const newPages = now.pages.filter((x) => !was.pages.includes(x));
  ok(`${role} @${W}: every page in the snapshot is still in the menu`, lostPages.length === 0, `gone: ${lostPages.join(", ")}`);
  const lost = was.visible.filter((id) => !now.visible.includes(id));
  ok(`${role} @${W}: all ${was.visible.length} snapshot elements still visible`, lost.length === 0,
    lost.map((id) => `${id} (${now.hidden[id] || "not checked"})`).join(" ; "));
  const gained = now.visible.filter((id) => !was.visible.includes(id));
  if (newPages.length) notes.push(`${role} @${W}: new pages ${newPages.join(", ")}`);
  if (gained.length) notes.push(`${role} @${W}: newly visible ${gained.join(", ")}`);
}
if (notes.length) console.log("\nNOTE (not a failure — refresh the snapshot only with the owner's yes):\n  " + notes.join("\n  "));
if (UPDATE) {
  const out = { _readme: "Role visibility snapshot written by tests/e2e/role-visibility.mjs (ROLE_VIS_UPDATE=1). Changing this file needs the owner's yes, quoted in the PR body (CLAUDE.md). 'visible' is the guarded list; 'hidden' is information only.",
    elements: E.length, widths: WIDTHS, roles: {} };
  for (const [role] of ROLES) { if (!all[role]) continue; out.roles[role] = {}; for (const W of WIDTHS) { const r = all[role][W]; if (r) out.roles[role][W] = { pages: r.pages, visible: r.visible, hidden: Object.fromEntries(Object.entries(r.hidden).sort()) }; } }
  fs.mkdirSync(new URL("../snapshots/", import.meta.url), { recursive: true });
  fs.writeFileSync(SNAP, JSON.stringify(out, null, 1) + "\n");
  console.log(`\nwrote ${SNAP.pathname}`);
}
await done(b);

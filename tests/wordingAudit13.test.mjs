// fix/wording-audit-13 (2026-12-11) — UI wording audit 13, confirmed findings
// outside the locked folders. Clear English for factory staff: one name per
// thing, verb-first buttons, sentence-case buttons, real plurals, and errors
// that say what to do next. Each check fails on the old wording.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { countOf } from "../src/shared/format.js";
import { failMessage } from "../src/utils/failMessage.js";

const src = (p) => readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const gone = (file, text) => assert.ok(!src(file).includes(text), `${file} still has: ${text}`);
const has = (file, text) => assert.ok(src(file).includes(text), `${file} is missing: ${text}`);

test("#1 Item Master is called Item Master, never 'Inventory' / 'Items master'", () => {
  gone("modules/bom/BOMDrawer.jsx", "Inventory → Edit Item");
  gone("modules/bom/BOMDrawer.jsx", "Items master");
  gone("modules/bom/BOMDrawer.jsx", "Open Inventory to edit");
  has("modules/bom/BOMDrawer.jsx", "→ Open Item Master to edit");
  gone("modules/bom/BomCostPanel.jsx", "Inventory → Edit permission");
  gone("modules/order-pipeline/POModal.jsx", "Inventory → Edit Item");
  has("modules/order-pipeline/POModal.jsx", "Item Master → Edit item → Item Media");
  gone("modules/pending-stock/PendingPage.jsx", "linked with Machine Tracker and Inventory");
});

test("#2 Vendors is called Vendors, never Vendor Management / Vendor Master / suppliers", () => {
  gone("modules/vendors/VendorsPage.jsx", 'title="Vendor Management"');
  gone("modules/vendors/VendorsPage.jsx", "suppliers");
  has("modules/vendors/VendorsPage.jsx", '<Topbar title="Vendors" subtitle={`${countOf(activeVendors.length, "vendor")}');
  gone("modules/item-master/AddItemModal.jsx", "Vendor Master");
  gone("modules/order-pipeline/OrderPipelinePage.jsx", "Vendor Master");
  gone("modules/vendors/VendorModal.jsx", "Supplier details");
  has("modules/vendors/VendorModal.jsx", "Vendor details &amp; terms");
});

test("#4 serial labels use one spelling: 'Serial no.' (Title Case table headers: 'Serial No.')", () => {
  gone("modules/bom/BOMDrawer.jsx", "Serial #");
  gone("modules/pending-stock/PendingPage.jsx", "Serial #");
  gone("modules/reports/HistoryPage.jsx", 'label: "Serial No" }');
  gone("modules/reports/HistoryPage.jsx", "<div>Serial No</div>");
  gone("modules/reports/HistoryPage.jsx", "Serial No…");
  gone("modules/outward/OutwardPage.jsx", 'mb-2">Serial Number <span');
  gone("modules/reports/MachineReports.jsx", "<th>Serial number</th>");
  gone("modules/reports/ReportCenterPage.jsx", 'mb-1">Serial number</div>');
  gone("modules/item-master/ItemDetailModal.jsx", "By Machine Serial No.");
  gone("modules/item-master/ItemDetailModal.jsx", '"Serial No","Qty Used"');
});

test("#7 'Last login' is written the same way in the profile menu and User Management", () => {
  gone("shared/components/UserProfileMenu.jsx", ">Last Login<");
  has("shared/components/UserProfileMenu.jsx", ">Last login<");
  has("modules/users-roles/UserManagementPage.jsx", "<th>Last login</th>");
});

test("#8 #9 #11 counts use real plurals: never '1 entries', '1 items', '1 POs', '1 files'", () => {
  assert.equal(countOf(1, "item"), "1 item");
  assert.equal(countOf(1, "PO"), "1 PO");
  assert.equal(countOf(2, "vendor"), "2 vendors");
  gone("modules/audit-trail/AuditHistoryPage.jsx", '{logs.length.toLocaleString("en-IN")} entries');
  has("modules/audit-trail/AuditHistoryPage.jsx", '{logs.length === 1 ? "entry" : "entries"}');
  gone("modules/order-pipeline/OrderPipelinePage.jsx", "{po.lineItems?.length||0} items");
  gone("modules/order-pipeline/OrderPipelinePage.jsx", "{viewPO.lineItems?.length||0} line items");
  gone("modules/vendors/VendorsPage.jsx", "|| 0} POs");
  gone("modules/reports/HistoryPage.jsx", "{vendorRows.length} vendors");
  gone("modules/item-master/InventoryPage.jsx", "{result.boms} BOMs and {result.items} items");
  gone("modules/bom/BomLineCheckPointsModal.jsx", "({tmpl.length} points)");
  gone("modules/analytics/AnalyticsPage.jsx", "${activePOs.length} POs");
  has("modules/analytics/AnalyticsPage.jsx", '"No POs or items yet"');
  gone("modules/settings/DriveBackupPanel.jsx", "files || 0} files");
});

test("#12 buttons say what they do: no bare No / OK / Confirm / Continue / 'Yes, Delete'", () => {
  gone("modules/bom/BOMDrawer.jsx", 'transition-all">No</button>');
  has("modules/bom/BOMDrawer.jsx", 'transition-all">Keep editing</button>');
  gone("modules/bom/BOMDrawer.jsx", 'border-slate-200">OK</button>');
  has("modules/item-master/ItemDetailModal.jsx", '{adjustMode === "add" ? "Add stock" : "Remove stock"}');
  assert.doesNotMatch(src("modules/item-master/ItemDetailModal.jsx"), /color: "#ffffff" \}\}>\s*Confirm\s*<\/button>/);
  gone("modules/users-roles/UserManagementPage.jsx", 'um-btn-pri">Continue</button>');
  has("modules/users-roles/UserManagementPage.jsx", 'um-btn-pri">Next: confirm</button>');
  gone("modules/order-pipeline/PODetailModal.jsx", ">Yes, Delete<");
  has("modules/order-pipeline/PODetailModal.jsx", ">Delete PO</button>");
});

test("#13 #14 errors say what did not happen and what to do, not a raw server dump", () => {
  assert.match(failMessage("delete this login", "network"), /^Could not delete this login\. Reason: network\. Please try again\.$/);
  gone("modules/settings/SettingsPage.jsx", '"❌ Failed: "');
  gone("modules/settings/SettingsPage.jsx", '"❌ Error: "');
  has("modules/settings/SettingsPage.jsx", "Test message not sent. Check the WhatsApp details above.");
  gone("modules/users-roles/UserManagementPage.jsx", "`Delete failed: ${");
  gone("modules/users-roles/UserManagementPage.jsx", "`Status change failed: ${");
  gone("modules/users-roles/UserManagementPage.jsx", "`Reset failed: ${");
  gone("modules/settings/ModulesPanel.jsx", "Save failed:");
  gone("modules/bom/BomFields.jsx", '"Photo upload failed: "');
  gone("shared/components/UserProfileMenu.jsx", "Password update failed:");
  gone("shared/components/UserProfileMenu.jsx", "Supabase client not available");
  has("shared/components/UserProfileMenu.jsx", "Can't reach the server. Reload the page and try again.");
});

test("#18 the same action is written the same way, in sentence case", () => {
  gone("modules/bom/BOMDrawer.jsx", ">Discard Changes<");
  gone("modules/order-pipeline/POModal.jsx", "Save Draft\n");
  gone("modules/order-pipeline/POSettings.jsx", "Save Company\n");
  assert.doesNotMatch(src("modules/order-pipeline/POSettings.jsx"), /^\s+Set as Active$/m);
  gone("modules/order-pipeline/OrderPipelinePage.jsx", "/>Delete Record");
  assert.doesNotMatch(src("modules/users-roles/RoleManagementPage.jsx"), /^\s+Delete Role$/m);
  gone("modules/reports/HistoryPage.jsx", "/>Download Report");
  gone("shared/components/PageErrorBoundary.jsx", "🔄 Reload app\n");
  assert.doesNotMatch(src("shared/components/AppErrorBoundary.jsx"), /^\s+Reload$/m);
  assert.doesNotMatch(src("app/App.jsx"), /↻ Retry$/m);
  gone("app/LoginPage.jsx", 'className="lg-retry">Retry<');
});

// Hardening H3 (2026-12-09) — id comparisons ratchet.
//
// `a.machineId === m.id` misses a match when one side is a number (bigint
// machine_log ids) and the other a string (a <select> value, a local-mode id).
// New code compares record ids with sameId(a, b) from src/utils/sameId.js.
//
// This is a RATCHET: the count of raw `.<x>Id ===` / `!==` comparisons per file
// (comment lines skipped) may go down but never up. When you convert some, lower
// the file's number below in the same PR (a lower count only prints a diagnostic).
// A file not listed may have none. Frozen modules are counted too; their numbers
// only drop when the owner opens the module.
import test from "node:test";
import assert from "node:assert/strict";
import { srcFiles, readSrc } from "./helpers/source.mjs";

const RAW_ID_COMPARE = /\.\w*[iI]d\s*[!=]==/g;

// Baseline frozen on 2026-12-09 (after Reports moved to sameId).
const BASELINE = {
  "src/app/App.jsx": 6,
  "src/app/layout/Sidebar.jsx": 3,
  "src/auth/auditStore.js": 2,
  "src/auth/AuthContext.jsx": 3,
  "src/auth/sessionDecisions.js": 1,
  "src/auth/userEditLogic.js": 1,
  "src/devtools/testDataset.js": 3,
  "src/modules/bom/BomChecklistSlots.jsx": 1,
  "src/modules/bom/handlers.js": 1,
  "src/modules/dashboard/productionLine.js": 1,
  "src/modules/inward/handlers.js": 1,
  "src/modules/item-master/AddItemModal.jsx": 6,
  "src/modules/item-master/ItemDetailModal.jsx": 1,
  "src/modules/item-master/itemVendor.js": 1,
  "src/modules/machine-tracker/handlers.js": 29,
  "src/modules/machine-tracker/machine3dScene.js": 2,
  "src/modules/machine-tracker/MachinePage.jsx": 26,   // 2026-12-17: 27 → 26, one moved verbatim to StartProductionModals.jsx (pure move)
  "src/modules/machine-tracker/StartProductionModals.jsx": 1,   // moved from MachinePage.jsx (fill-rack candidate filter), not new
  "src/modules/machine-tracker/mtMotion.js": 1,
  "src/modules/order-pipeline/handlers.js": 24,
  "src/modules/order-pipeline/OrderPipelinePage.jsx": 6,
  "src/modules/order-pipeline/POModal.jsx": 4,
  "src/modules/order-pipeline/POSettings.jsx": 7,
  "src/modules/order-pipeline/poStatus.js": 1,
  "src/modules/order-pipeline/receiveMath.js": 1,
  "src/modules/pending-jobs/handlers.js": 8,
  "src/modules/pending-jobs/JobHistory.jsx": 1,
  "src/modules/pending-stock/handlers.js": 6,
  "src/modules/pending-stock/pendingAllocation.js": 1,
  "src/modules/reports/AtoZMachineReport.jsx": 1,
  "src/modules/reports/ReportCenterPage.jsx": 8,
  "src/modules/reports/reportFormat.js": 2,
  "src/modules/settings/EmployeeMembersPanel.jsx": 6,
  "src/modules/settings/handlers.js": 4,
  "src/modules/settings/ModulesPanel.jsx": 1,
  "src/modules/settings/SettingsPage.jsx": 3,
  "src/modules/users-roles/UserManagementPage.jsx": 19,
  "src/modules/vendors/handlers.js": 7,
  "src/modules/vendors/vendorMatch.js": 1,
  "src/modules/vendors/VendorsPage.jsx": 10,
  "src/modules/whatsapp/WhatsAppPage.jsx": 3,
  "src/shared/components/PageErrorBoundary.jsx": 1,
  "src/shared/components/UserProfileMenu.jsx": 2,
  "src/stores/attachmentsStore.js": 5,
  "src/stores/checklistsStore.js": 1,
  "src/stores/followupsStore.js": 2,
  "src/stores/handoverStore.js": 7,
  "src/stores/itemsStore.js": 1,
  "src/stores/machinesStore.js": 6,
  "src/stores/pendingItemsStore.js": 5,
  "src/stores/pendingStore.js": 2,
  "src/stores/posStore.js": 3,
  "src/stores/ratingsStore.js": 1,
  "src/stores/vendorsStore.js": 7,
  "src/utils/poTemplate.js": 1,
  "src/utils/preferredVendor.js": 2,
  "src/utils/priceHistory.js": 1,
  "src/utils/rackSlots.js": 1,
};

test("ratchet: raw === id comparisons per file never grow (use sameId)", (t) => {
  const grew = [];
  for (const f of srcFiles("src")) {
    let n = 0;
    for (const line of readSrc(f).split("\n")) {
      if (/^\s*(\/\/|\*|\/\*)/.test(line)) continue;
      n += (line.match(RAW_ID_COMPARE) || []).length;
    }
    const max = BASELINE[f] || 0;
    if (n > max) grew.push(`${f}: ${n} raw id comparisons (allowed ${max}) — use sameId() from src/utils/sameId.js`);
    else if (n < max) t.diagnostic(`${f}: ${n} < baseline ${max} — lower BASELINE in tests/idCompareRatchet.test.mjs`);
  }
  assert.deepEqual(grew, [], grew.join("\n"));
});

test("Reports matches machines with sameId", () => {
  const src = readSrc("src/modules/reports/ReportCenterPage.jsx");
  assert.match(src, /import \{ sameId \} from "\.\.\/\.\.\/utils\/sameId\.js";/);
  assert.doesNotMatch(src, /\.machineId\s*===|===\s*\w+\.machineId\b/);
  assert.match(src, /find\(\(x\) => sameId\(x\.id, atozMachineId \|\| ""\)\)/);
});

// Owner 2027-01-01 17:43: the new sheet Import / Export must not appear on ERP LIVE until the owner approves it.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const src = readFileSync(new URL("../src/modules/item-master/InventoryPage.jsx", import.meta.url), "utf8");
test("sheet Import / Export is held off on the ERP LIVE build (Live Supabase ref)", () => {
  assert.match(src, /const isLiveSheetHold = \(\) => \{ try \{ return String\(import\.meta\.env\.VITE_SUPABASE_URL \|\| ""\)\.includes\("nwjlbrwqwdmrijnqeojy"\)/);
  assert.match(src, /const itemSheetAllowed = itemSheetRoleAllowed && !isLiveSheetHold\(\);/);
});

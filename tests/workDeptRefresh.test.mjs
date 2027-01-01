// review-council #769: in Supabase mode authUser is null on the first render; the remembered department must be read
// once the user is known (not frozen to "erp_work_dept:undefined"), and a pick must never carry over to another login.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
test("remembered department is read after the user is known, keyed by user id", () => {
  assert.doesNotMatch(app, /useState\(\(\) => workDeptMemory\(authUser\?\.id\)\)/, "must not freeze the pick at first render");
  assert.match(app, /workDeptPick && sameWorkUser\(workDeptPick\.uid, authUser\?\.id\) \? workDeptPick\.dept : \(authUser\?\.id \? workDeptMemory\(authUser\.id\) : null\)/);
  assert.match(app, /setWorkDeptPick\(\{ uid: authUser\?\.id, dept: workDeptMemory\(authUser\?\.id, d\) \}\)/);
});

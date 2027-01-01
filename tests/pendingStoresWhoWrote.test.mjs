// 2026-12-31 (owner 17:04 / 17:21 / 17:23) — Stores as an assignee, who put a pending job (from / name / time /
// machine), the store sees Stores rows (with or without an item code), the bell audience and the Work to complete
// split. "मैकेनिकल से मैंने करवाई थी कंप्लेंट रेज, के पतरा नहीं है। तो असेंबली वालों को क्यों आई नोटिफिकेशन".
process.env.TZ = "UTC";
import test from "node:test";
import assert from "node:assert/strict";
import { readSrc } from "./helpers/source.mjs";
import { jobByLine, looksLikePartMissing, dedupeJobs, bellSeesJob, istStamp, STORES, STORES_LABEL } from "../src/modules/pending-jobs/jobByLine.js";
import { assigneeChoices, workToComplete } from "../src/modules/pending-jobs/jobWork.js";
import { isStoresOwedPart, isIssuableOwedJob, isStoresFreeTextJob } from "../src/modules/pending-stock/partsArrivedIssue.js";
import { storeToGiveList } from "../src/modules/pending-stock/storeToGive.js";
import { cleanPendingJobs } from "../src/modules/pending-jobs/pendingJobs.js";

const users = [{ id: "u-ravi", fullName: "Ravi" }, { id: "u-sonu", username: "sonu" }];
const machines = [{ id: 7, bomKey: "M-10", serialNo: "SN-7", currentDepartment: "Mechanical" }, { id: 8, bomKey: "M-11", serialNo: "", currentDepartment: "BOM Issued" }];
const job = (o = {}) => ({ id: 1, machineId: 7, status: "open", kind: "fault", description: "Sheet missing", assignedDepartment: "Stores", raisedInDepartment: "Mechanical", raisedBy: "u-ravi", raisedAt: "2026-12-31T11:10:00Z", ...o });

test("jobByLine: From <dept> · <name> · <IST time> · <machine S/N>; unknown parts are left out", () => {
  assert.equal(istStamp("2026-12-31T11:10:00Z"), "31 Dec 16:40", "IST whatever the phone time zone");
  assert.equal(jobByLine(job(), { users, machines }), "From Mechanical · Ravi · 31 Dec 16:40 · S/N SN-7");
  assert.equal(jobByLine(job({ machineId: 8, raisedBy: "u-sonu" }), { users, machines }), "From Mechanical · sonu · 31 Dec 16:40 · M-11");
  assert.equal(jobByLine(job({ raisedBy: "x", raisedAt: null, raisedInDepartment: "" }), { users, machines, withMachine: false }), "");
  assert.equal(jobByLine(job(), { users, withMachine: false }), "From Mechanical · Ravi · 31 Dec 16:40");
});

test("assignee list: production departments except the reporting one, then Stores (part needed)", () => {
  assert.deepEqual(assigneeChoices("Mechanical").map((d) => d.value), ["Assembly", "Electrical", "Trial", STORES]);
  assert.equal(assigneeChoices("Mechanical").at(-1).label, STORES_LABEL);
  assert.deepEqual(assigneeChoices("BOM Issued").map((d) => d.value), ["Mechanical", "Electrical", "Trial", STORES], "BOM Issued is Assembly's");
});

test("'part missing' wording picks Stores", () => {
  for (const t of ["Part missing", "Part missing — gearbox", "missing part for cover", "not in store", "patra nahi hai", "Sheet is not available"]) assert.ok(looksLikePartMissing(t), t);
  for (const t of ["Noise or vibration", "Wiring fault", ""]) assert.ok(!looksLikePartMissing(t), t);
});

test("store sees Stores rows: a Report Issue call (fault) to Stores with a code is To give; without a code it is free text", () => {
  const coded = job({ itemCode: "GBX", itemName: "Gearbox", qty: 1, receivedQty: 0 });
  assert.ok(isStoresOwedPart(coded) && isIssuableOwedJob(coded));
  assert.ok(!isStoresOwedPart(job({ itemCode: "GBX", assignedDepartment: "Assembly" })), "another department's part is not the store's");
  const rows = storeToGiveList({ jobs: [coded], machines, items: { M: [{ code: "GBX", name: "Gearbox", stock: 3 }] } });
  assert.equal(rows.length, 1); assert.equal(rows[0].ready, true);
  assert.ok(isStoresFreeTextJob(job()), "free text to Stores");
  assert.ok(!isStoresFreeTextJob(coded), "a coded row is in To give, not the free-text block");
  assert.ok(!isStoresFreeTextJob(job({ status: "resolved" })));
  assert.ok(!isStoresFreeTextJob(job({ itemName: "Sheet", receivedAt: "2026-12-31T12:00:00Z" })), "given = gone");
});

test("bell audience: assigned department + raiser + Stores (Stores job or part missing) + admins; self-owed points and BOM parts are not called", () => {
  const ctx = (o) => ({ user: { id: "u-x" }, departments: [], isAdmin: false, isStore: false, ...o });
  const toStores = job();
  assert.ok(bellSeesJob(toStores, ctx({ isStore: true })), "store login");
  assert.ok(bellSeesJob(toStores, ctx({ user: { id: "u-ravi" } })), "the raiser");
  assert.ok(bellSeesJob(toStores, ctx({ isAdmin: true })), "admin");
  assert.ok(!bellSeesJob(toStores, ctx({ departments: ["Assembly"] })), "Assembly is NOT called for a Stores job (owner 17:21)");
  assert.ok(bellSeesJob(job({ assignedDepartment: "Assembly" }), ctx({ departments: ["Assembly"] })));
  assert.ok(bellSeesJob(job({ assignedDepartment: "Assembly", description: "Part missing" }), ctx({ isStore: true })), "part missing reaches Stores");
  assert.ok(bellSeesJob(job({ kind: "owed", assignedDepartment: "Electrical", raisedInDepartment: "Trial" }), ctx({ departments: ["Electrical"] })), "owed items included");
  assert.ok(!bellSeesJob(job({ kind: "owed", assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical" }), ctx({ isAdmin: true })), "own checklist point");
  assert.ok(!bellSeesJob(job({ kind: "owed", source: "not_issued", raisedInDepartment: "Assembly" }), ctx({ isStore: true })), "BOM part: already in To give");
});

test("Work to complete: for me / I raised / on my machines, owed included, duplicates shown once", () => {
  const items = [
    job({ id: 1 }),
    job({ id: 2, kind: "owed", assignedDepartment: "Electrical", raisedInDepartment: "Mechanical", raisedBy: "u-m" }),
    job({ id: 3, assignedDepartment: "Mechanical", raisedInDepartment: "Trial", raisedBy: "u-t", machineId: 8 }),
    job({ id: 4, raisedAt: "2026-12-31T11:15:00Z" }),   // same complaint 5 min later (checklist + Report Issue)
    job({ id: 5, status: "resolved" }),
  ];
  const mech = workToComplete({ items, user: { id: "u-ravi" }, machines, departments: ["Mechanical"] });
  assert.deepEqual(mech.forMe.map((p) => p.id), [3]);
  assert.deepEqual(mech.iRaised.map((p) => p.id), [4], "the 2nd copy of the same complaint is shown once");
  assert.deepEqual(mech.onMine.map((p) => p.id).sort(), [2, 4], "machine 7 is in Mechanical");
  const store = workToComplete({ items, user: { id: "u-s" }, machines, departments: [], isStore: true });
  assert.deepEqual(store.forMe.map((p) => p.id), [4]);
  assert.equal(dedupeJobs([job({ id: 1 }), job({ id: 2, raisedAt: "2026-12-31T13:00:00Z" })]).length, 2, "outside the window = a new complaint");
});

test("Add pending: the chosen assignee survives cleanPendingJobs; empty keeps the old shape", () => {
  const [a, b] = cleanPendingJobs([{ itemName: "Sheet", qty: 2, saved: true, assignedDepartment: "Stores" }, { pendingType: "comment", description: "cover", saved: true }]);
  assert.equal(a.assignedDepartment, "Stores");
  assert.ok(!("assignedDepartment" in b));
});

test("wiring: Report Issue offers Stores and is lazy; Finish & Transfer honours the row's assignee; store desk + Pending Stock can Give / Close", () => {
  const ri = readSrc("src/modules/machine-tracker/RaiseIssueModal.jsx");
  assert.match(ri, /<AssigneeOptions here=\{from\} \/>/);
  assert.match(ri, /setRaiseDept\(STORES\)/);
  assert.match(ri, /Stores called · the part is on the store's To give list/);
  assert.match(readSrc("src/modules/machine-tracker/MachinePage.jsx"), /import \{ RaiseIssueModal \} from "\.\/raiseIssueLazy\.jsx";/);
  const h = readSrc("src/modules/machine-tracker/handlers.js");
  assert.match(h, /owedBy = job\.assignedDepartment \|\| fromDepartment;/);
  assert.match(h, /assignedDepartment: owedBy,\n\s+raisedBy: currentUser\.id,/);
  assert.match(readSrc("src/modules/pending-stock/StoreFreeParts.jsx"), /onReceive\(p\.id, \{ qty: Number\(p\.qty\) > 0 \? Number\(p\.qty\) : 1, notes: "Given by Stores" \}\)/);
  assert.match(readSrc("src/app/App.jsx"), /onIssuePendingPart=\{handleIssuePendingPart\} onReceivePendingItem=\{handleReceivePendingItem\} allUsers=\{allUsers\}/);
});

// 2026-12-31 (owner 17:04 "बीओएम आउट ... अगर आइटम नहीं है ... रीजन मांग सकता है"): BOM Outward asks a real reason.
import { BOM_WHY, bomWhyDone, bomWhyText, bomWhyMissing } from "../src/modules/bom/bomWhy.js";
test("BOM reason: short + unticked lines need Not in stock / Ordered / Wrong part / Other (+ words); old text stays first", () => {
  assert.deepEqual(BOM_WHY, ["Not in stock", "Ordered", "Wrong part", "Other"]);
  assert.equal(bomWhyDone(null), false);
  assert.equal(bomWhyDone({ reason: "Ordered" }), true);
  assert.equal(bomWhyDone({ reason: "Other", text: "ok" }), false, "Other needs a few words");
  assert.equal(bomWhyDone({ reason: "Other", text: "cut wrong size" }), true);
  assert.equal(bomWhyDone({ reason: "Because" }), false);
  assert.equal(bomWhyText({ reason: "Ordered", text: " PO 12 " }), " — Ordered: PO 12");
  assert.equal(bomWhyText({ reason: "Not in stock" }), " — Not in stock");
  assert.equal(bomWhyText({}), "");
  const checkedE = [{ code: "A", name: "Bolt", pendingQty: 0 }, { code: "B", name: "Frame", pendingQty: 2 }, { code: "C", name: "Crit", pendingQty: 1 }];
  const enriched = [...checkedE, { code: "D", name: "Cover", required: 3 }, { code: "E", name: "Zero", required: 0 }];
  const ticked = new Set(["A", "B", "C"]);
  const args = { serialNo: "SN-1", checkedE, enriched, isChecked: (c) => ticked.has(c), skip: new Set(["C"]) };
  assert.deepEqual(bomWhyMissing(args).map((l) => [l.code, l.kind, l.qty]), [["B", "short", 2], ["D", "unticked", 3]]);
  assert.deepEqual(bomWhyMissing({ ...args, have: { B: " — Ordered" } }).map((l) => l.code), ["D"]);
  assert.deepEqual(bomWhyMissing({ ...args, serialNo: "" }), [], "no machine (manual outward): no question");
  const d = readSrc("src/modules/bom/BOMDrawer.jsx");
  assert.match(d, /"Not selected at BOM Outward" \+ \(whyRef\.current\[item\.code\] \|\| ""\)/);
  assert.match(d, /`Short in store at BOM Outward \(issued \$\{item\.issueQty\} of \$\{item\.required\}\)`[^\n]*\+ \(whyRef\.current\[item\.code\] \|\| ""\)/);
  assert.match(d, /if \(serialNo && enriched\.some\([^\n]*!whyRef\.current\[i\.code\]\)\) \{ setWhyAsk\(/);
  assert.ok(d.indexOf("{ setWhyAsk(") < d.indexOf("if (rackZeroGate("), "the reason is asked before any stock moves");
  assert.match(readSrc("src/modules/pending-jobs/JobDetailLines.jsx"), /data-job-by/);
});

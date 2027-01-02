// 2027-01-02 (owner 14:35 IST): "वो थोड़ा सॉर्ट करके एक ही बॉक्स के अंदर ये सब चीज़ हम पिक कर पाए ... एक ही मशीन पे दबा के वो सब
// ऑपरेट कर सकते हैं, या फिर नीचे उसका डिटेल बटन वो सब अच्छे से ऑर्गेनाइज्ड हो". On a phone a joined card shows ONE row per member
// (photo, model + S/N, status chip); tapping a row opens that member's full card, one at a time. Laptop keeps all open.
// Also the review lows on #778: the split-department wait text, and "Join machine" lost when the first member is on hold.
// Run: node --test tests/mtJoinedCompact.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { joinedMemberChip, joinedWaitText } from "../src/modules/machine-tracker/machineJoinView.js";

const read = (f) => readFileSync(new URL(`../src/modules/machine-tracker/${f}`, import.meta.url), "utf8");

test("joinedMemberChip: hold, Ready, dispatched, late / near limit, department", () => {
  assert.deepEqual(joinedMemberChip({ holdActive: true, stage: "Trial", currentDepartment: "Trial" }), { tone: "hold", text: "On hold" });
  assert.deepEqual(joinedMemberChip({ status: "completed", stage: "Ready", currentDepartment: "Ready" }), { tone: "done", text: "Ready" });
  assert.equal(joinedMemberChip({ status: "completed", stage: "Ready", dispatchedAt: "2027-01-02", dispatch: { at: "x" } }).tone, "done");
  assert.deepEqual(joinedMemberChip({ stage: "Trial", currentDepartment: "Trial" }, { level: 100 }), { tone: "late", text: "Late · Trial" });
  assert.deepEqual(joinedMemberChip({ stage: "Trial", currentDepartment: "Trial" }, { level: 80 }), { tone: "near", text: "Near limit · Trial" });
  assert.deepEqual(joinedMemberChip({ stage: "Electrical", currentDepartment: "Electrical" }, { level: 0 }), { tone: "plain", text: "Electrical" });
  assert.deepEqual(joinedMemberChip({ stage: "Electrical", currentDepartment: "Electrical" }), { tone: "plain", text: "Electrical" });
  assert.deepEqual(joinedMemberChip(null), { tone: "plain", text: "" });
});

test("joinedWaitText: each member says what it really waits for (review low on #778)", () => {
  const t = joinedWaitText([
    { bomKey: "M-10", stage: "Mechanical", currentDepartment: "Mechanical" },
    { bomKey: "R-10", stage: "Trial", currentDepartment: "Trial", holdActive: true },
    { bomKey: "X-1", stage: "Trial", currentDepartment: "Trial" },
  ]);
  assert.match(t, /^One Trial Certificate for all\. Waits for /);
  assert.match(t, /M-10 \(now in Mechanical — must reach Trial\)/);
  assert.match(t, /R-10 \(on hold — take it off hold\)/);
  assert.match(t, /X-1 \(to be accepted in Trial\)/);
  assert.doesNotMatch(t, /on hold\) to be accepted/, "a held member is not told to be accepted");
  assert.equal(joinedWaitText([]), "");
});

test("card wiring: phone member rows (collapsed by default, one open at a time), laptop all open, every member element kept", () => {
  const c = read("JoinedGroupCard.jsx");
  assert.match(c, /const \[openId, setOpenId\] = useState\(null\)/, "no member open by default");
  assert.match(c, /const open = wide \|\| sameId\(openId, m\.id\)/, "laptop keeps all open; phone opens one");
  assert.match(c, /setOpenId\(\(prev\) => \(sameId\(prev, m\.id\) \? null : m\.id\)\)/, "functional toggle, one at a time");
  assert.match(c, /data-mt-group-row=\{m\.id\} aria-expanded=\{open\} aria-controls=\{pid\}/);
  assert.match(c, /<div className="mjg-panel" id=\{pid\} data-mt-group-panel=\{m\.id\}>\{memberEls\[k\]\}<\/div>/, "the member's own card element is rendered (every button stays)");
  assert.match(c, /\.mjg-member:not\(\[data-open\]\) > \.mjg-panel\{display:none\}/);
  assert.match(c, /\.mjg-row\{width:100%;min-height:56px/, "row tap target >= 44 px");
  assert.match(c, /\{joinedWaitText\(waitFor\)\}/);
  // Join shows once, on the first member that has it (no longer lost when member 1 is on hold)
  assert.match(c, /\.mjg-member:has\(\[data-trial-join\]\) ~ \.mjg-member \[data-trial-join\]\{display:none!important\}/);
  assert.doesNotMatch(c, /\.mjg-member \+ \.mjg-member \[data-trial-join\]\{display:none/);
});

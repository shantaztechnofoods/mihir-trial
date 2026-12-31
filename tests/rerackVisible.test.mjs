// 2026-12-31 (owner 16:53 / 17:58): a machine put back on its rack after an earlier
// rack trip (old rack hand-over already released) must show on the rack again.
import { test } from "node:test";
import assert from "node:assert/strict";
import { rackViewLog } from "../src/utils/rackSlots.js";

const machine = { id: 31, bomKey: "M-20", serialNo: "SZKM201226092", stage: "Assembly", status: "active", rackSlot: "M-20-1#2" };

test("re-racked machine stays on the rack when only an OLD rack trip was released", () => {
  const hos = [
    { id: 88, machineId: 31, releaseRequired: true, releasedAt: "2026-12-28T08:39:00Z", status: "accepted" },
    { id: 96, machineId: 31, releaseRequired: true, releasedAt: null, status: "pending" },
  ];
  assert.equal(rackViewLog([machine], hos)[0].rackSlot, "M-20-1#2");
});

test("re-racked machine with its new rack hand-over cancelled still shows on the rack", () => {
  const hos = [
    { id: 88, machineId: 31, releaseRequired: true, releasedAt: "2026-12-28T08:39:00Z", status: "accepted" },
    { id: 96, machineId: 31, releaseRequired: true, releasedAt: null, status: "cancelled" },
  ];
  assert.equal(rackViewLog([machine], hos)[0].rackSlot, "M-20-1#2");
});

test("the LATEST rack hand-over released → machine leaves the rack (unchanged rule)", () => {
  const hos = [
    { id: 88, machineId: 31, releaseRequired: true, releasedAt: "2026-12-28T08:39:00Z", status: "accepted" },
    { id: 97, machineId: 31, releaseRequired: true, releasedAt: "2026-12-31T13:00:00Z", status: "pending" },
  ];
  assert.equal(rackViewLog([machine], hos)[0].rackSlot, null);
});

test("single released rack trip still frees the slot (unchanged rule)", () => {
  const hos = [{ id: 5, machineId: 31, releaseRequired: true, releasedAt: "2026-12-28T08:39:00Z", status: "pending" }];
  assert.equal(rackViewLog([machine], hos)[0].rackSlot, null);
});

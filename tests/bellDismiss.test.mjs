// Bell dismissals (2026-12-07, regression hunt 08 items 1, 2, 5).
// Pending Materials and Follow-Up Due ids follow their content, and expired
// low-stock dismissals never push out approval / Machine Ready dismissals.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as na from "../src/app/layout/notifAccess.js";

const memStore = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
const app = readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");

test("Pending Materials alert id changes when the pending set changes", () => {
  assert.equal(typeof na.pendingAlertId, "function");
  const a = [{ id: "P1", bomKey: "B1", pendingQty: 2 }, { id: "P2", bomKey: "B2", pendingQty: 1 }];
  assert.equal(na.pendingAlertId(a), na.pendingAlertId([...a].reverse()), "order does not matter");
  assert.notEqual(na.pendingAlertId(a), na.pendingAlertId([...a, { id: "P3", bomKey: "B1", pendingQty: 4 }]));
  assert.notEqual(na.pendingAlertId(a), na.pendingAlertId([a[0], { ...a[1], pendingQty: 5 }]));
  assert.notEqual(na.pendingAlertId(a), na.pendingAlertId([a[0], { ...a[1], id: "P9" }]));
  assert.match(na.pendingAlertId(a), /^pending_alert-2-/);
  assert.doesNotMatch(app, /"pending_alert-all"/, "App.jsx must not use the fixed id");
  assert.match(app, /id: pendingAlertId\(safePending\)/);
});

test("Follow-Up Due id includes the due date", () => {
  assert.equal(typeof na.followUpAlertId, "function");
  const f = { id: "F1", nextFollowUp: "2026-12-07" };
  assert.notEqual(na.followUpAlertId(f), na.followUpAlertId({ ...f, nextFollowUp: "2026-12-10" }));
  assert.ok(na.followUpAlertId(f).startsWith("followup-F1"));
  assert.ok(na.followUpAlertId(f).includes("2026-12-07"));
  assert.match(app, /id: followUpAlertId\(f\)/);
});

test("expired low-stock dismissals are pruned first; approval / Machine Ready dismissals survive", () => {
  const now = Date.parse("2026-12-07T06:00:00Z");
  const st = memStore();
  const keep = ["approval-PO1", "machine_ready-7", "followup-F1@2026-12-07"];
  const old = Array.from({ length: na.DISMISSED_MAX }, (_, i) => `critical-I${i}@3@2026-12-0${1 + (i % 6)}`);
  saveDismissedAt(st, [...keep, ...old], now);
  const got = na.loadDismissed("u1", st);
  for (const id of keep) assert.ok(got.has(id), `${id} kept`);
  assert.equal([...got].filter((x) => x.startsWith("critical-")).length, 0, "past-day low-stock ids dropped");

  // Even today's low-stock ids give way before other dismissals when the list is full.
  const today = Array.from({ length: na.DISMISSED_MAX + 10 }, (_, i) => `warning-T${i}@1@2026-12-07`);
  saveDismissedAt(st, [...keep, ...today], now);
  const got2 = na.loadDismissed("u1", st);
  assert.equal(got2.size, na.DISMISSED_MAX);
  for (const id of keep) assert.ok(got2.has(id), `${id} kept when full`);
  assert.ok(got2.has(`warning-T${na.DISMISSED_MAX + 9}@1@2026-12-07`), "newest low-stock id kept");
  assert.ok(!got2.has("warning-T0@1@2026-12-07"), "oldest low-stock id dropped first");
});

function saveDismissedAt(st, ids, now) { na.saveDismissed("u1", new Set(ids), st, now); }

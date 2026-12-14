// 2026-12-14 — owner 17:56 / 17:58 IST (approved new logic in Machine Tracker / Pending Jobs):
//   1. "Part arrived" bell: a part owed to a machine (pending job / Stores owed / BOM short) that is
//      now in stock alerts the department holding the machine + Admin / Super Admin:
//      "Part arrived for <BOM> <serial>: <item> × qty — collect from Store". Dismissible per alert.
//   2. Rack: an empty unit showing "Fill Rack" for more than 2 days (48 h) turns red,
//      "Not filled for N days". 48 h of clock time; the since-text is IST on any phone.
import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readSrc } from "./helpers/source.mjs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k), clear: () => mem.clear() };
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => false, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub",
    USE_SUPABASE: false, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test", ENABLED_MODULES_ENV: "", ERP_INSTANCE: "trial",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, { namedExports: { getSupabase: () => null, probeSupabase: async () => ({ ok: true }) } });

const P = await import("../src/modules/pending-jobs/partArrived.js");
const R = await import("../src/modules/machine-tracker/rackEmptyAge.js");
const { visibleNotifications, notifPage } = await import("../src/app/layout/notifAccess.js");

// ── 1. Part arrived ─────────────────────────────────────────────────────────
const M7 = { id: 7, bomKey: "M-10", serialNo: "SZKM101026007", stage: "Mechanical", currentDepartment: "Mechanical", status: "active" };
const M8 = { id: 8, bomKey: "R-10", serialNo: "SZKR101126008", stage: "BOM Issued", currentDepartment: null, status: "active" };
const M9 = { id: 9, bomKey: "M-15", serialNo: "SZKM151026009", stage: "Ready", status: "completed" };
const MACHINES = [M7, M8, M9];
const job = (o = {}) => ({ id: 1, machineId: 7, status: "open", kind: "owed", assignedDepartment: "Stores", itemCode: "BRG-6204", itemName: "Bearing 6204", qty: 2, receivedQty: 0, receivedAt: null, raisedAt: "2026-12-10T05:00:00Z", ...o });
const stock = (code, n, o = {}) => ({ code, name: code === "BRG-6204" ? "Bearing 6204" : code, stock: n, unit: "pcs", ...o });
const SA = { id: "u-sa", role: "super_admin" };
const ADMIN = { id: "u-ad", role: "Admin" };
const MECH = { id: "u-m", role: "dept_staff", departments: ["Mechanical"] };
const ASM = { id: "u-a", role: "dept_staff", departments: ["Assembly"] };
const ELEC = { id: "u-e", role: "dept_staff", departments: ["Electrical"] };
const STORE = { id: "u-s", role: "Store Manager", departments: [] };
const bell = (o = {}) => P.partArrivedBellNotifications({ items: [job()], pendingLog: [], machines: MACHINES, stockItems: [stock("BRG-6204", 2)], user: MECH, settings: {}, ...o });

test("part arrived: owed part now fully in stock → alert with the owner's exact wording", () => {
  const rows = bell();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].type, "part_arrived");
  assert.equal(rows[0].title, "Part arrived for M-10 SZKM101026007: Bearing 6204 × 2 — collect from Store");
  assert.match(rows[0].desc, /Mechanical · 2 pcs in store · BRG-6204/);
});

test("part arrived: no alert while stock is below the owed qty, or the item is unknown", () => {
  assert.equal(bell({ stockItems: [stock("BRG-6204", 1)] }).length, 0);
  assert.equal(bell({ stockItems: [] }).length, 0);
  assert.equal(bell({ stockItems: [stock("BRG-6204", 0)] }).length, 0);
});

test("part arrived: partly received job alerts on what is still owed (qty − received)", () => {
  const rows = bell({ items: [job({ qty: 5, receivedQty: 3 })], stockItems: [stock("BRG-6204", 2)] });
  assert.equal(rows.length, 1);
  assert.match(rows[0].title, /× 2 — collect from Store$/);
});

test("part arrived: closed / fully received / no-part jobs and finished machines never alert", () => {
  assert.equal(bell({ items: [job({ status: "resolved" })] }).length, 0);
  assert.equal(bell({ items: [job({ receivedAt: "2026-12-12T05:00:00Z" })] }).length, 0);
  assert.equal(bell({ items: [job({ itemCode: "", itemName: "" })] }).length, 0);
  assert.equal(bell({ items: [job({ machineId: 9 })], user: SA }).length, 0);
  assert.equal(bell({ items: [job({ machineId: 404 })], user: SA }).length, 0);
});

test("part arrived: a job with no qty counts as one part", () => {
  assert.equal(bell({ items: [job({ qty: null })], stockItems: [stock("BRG-6204", 1)] }).length, 1);
});

test("part arrived: holding department + Admin / Super Admin see it; others do not", () => {
  assert.equal(bell({ user: MECH }).length, 1);
  assert.equal(bell({ user: SA }).length, 1);
  assert.equal(bell({ user: ADMIN }).length, 1);
  assert.equal(bell({ user: ELEC }).length, 0);
  assert.equal(bell({ user: STORE }).length, 0);
  assert.equal(bell({ user: null }).length, 0);
  // a department head (Settings → Department heads) sees his department's machines
  const head = { id: "u-h", role: "dept_staff", departments: [] };
  assert.equal(bell({ user: head, settings: { departmentHeads: { Mechanical: { userId: "u-h", name: "Mech head" } } } }).length, 1);
});

test("part arrived: a machine still on the rack (BOM Issued) belongs to Assembly", () => {
  assert.equal(P.holdingDepartment(M8), "Assembly");
  const rows = bell({ items: [job({ machineId: 8 })], user: ASM });
  assert.equal(rows.length, 1);
  assert.match(rows[0].desc, /^Assembly · /);
  assert.equal(bell({ items: [job({ machineId: 8 })], user: MECH }).length, 0);
});

test("part arrived: stock shared out oldest first — a younger machine never jumps the queue", () => {
  const items = [
    job({ id: 1, machineId: 7, qty: 2, raisedAt: "2026-12-10T05:00:00Z" }),
    job({ id: 2, machineId: 8, qty: 2, raisedAt: "2026-12-11T05:00:00Z" }),
  ];
  const ids = (n) => P.arrivedPartLines({ items, machines: MACHINES, stockItems: [stock("BRG-6204", n)] }).map((l) => l.key);
  assert.deepEqual(ids(1), []);
  assert.deepEqual(ids(2), ["job-1"]);
  assert.deepEqual(ids(3), ["job-1"]);
  assert.deepEqual(ids(4), ["job-1", "job-2"]);
  // the older one needs 5, only 3 in stock: the younger (2) is NOT served ahead of it
  assert.deepEqual(P.arrivedPartLines({ items: [job({ id: 1, qty: 5 }), items[1]], machines: MACHINES, stockItems: [stock("BRG-6204", 3)] }).map((l) => l.key), []);
});

test("part arrived: BOM-short Pending Materials line of a machine alerts; a job on the same part is not doubled", () => {
  const short = { id: 31, bomKey: "R-10", code: "GEAR-12", name: "Gear 12T", pendingQty: 3, serialNo: "szkr101126008", date: "2026-12-09" };
  const rows = bell({ items: [], pendingLog: [short], stockItems: [stock("GEAR-12", 3)], user: ASM });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].title, "Part arrived for R-10 SZKR101126008: Gear 12T × 3 — collect from Store");
  // the same machine + item is already a pending job → one alert only (the job)
  const both = bell({ items: [job({ id: 5, machineId: 8, itemCode: "GEAR-12", itemName: "Gear 12T", qty: 3 })], pendingLog: [short], stockItems: [stock("GEAR-12", 9)], user: SA });
  assert.deepEqual(both.map((n) => n.id), ["part_arrived-job-5@3"]);
  // a short line whose serial is not a machine in production is ignored
  assert.equal(bell({ items: [], pendingLog: [{ ...short, serialNo: "NOPE" }], stockItems: [stock("GEAR-12", 3)], user: SA }).length, 0);
});

test("part arrived: id is per job + qty (dismiss hides that alert only), item codes match case-insensitively", () => {
  assert.equal(bell()[0].id, "part_arrived-job-1@2");
  assert.equal(bell({ items: [job({ qty: 3, receivedQty: 1 })], stockItems: [stock("brg-6204 ", 4)] })[0].id, "part_arrived-job-1@2");
});

test("part arrived: bell type opens Machine Tracker and is hidden from logins that cannot open it", () => {
  assert.equal(notifPage("part_arrived"), "machines");
  const rows = bell({ user: SA });
  assert.equal(visibleNotifications(rows, (p) => p !== "machines").length, 0);
  assert.equal(visibleNotifications(rows, () => true).length, 1);
});

test("part arrived: wired into the main bell and the panel", () => {
  const app = readSrc("src/app/App.jsx");
  assert.match(app, /\.\.\.partArrivedBellNotifications\(\{ items: pendingHandoverItems, pendingLog: safePending, machines: safeMachines, stockItems: allItemsForNotif, user: currentUser, settings \}\)/);
  assert.match(readSrc("src/app/layout/NotificationPanel.jsx"), /part_arrived:\s+\{ label: "Part arrived"/);
});

// ── 2. Rack unit not filled for N days ─────────────────────────────────────
const H = 60 * 60 * 1000;
const NOW = Date.parse("2026-12-14T12:30:00Z");   // 18:00 IST
const left = (slot, at, o = {}) => ({ id: 50, bomKey: "M-10", stage: "Mechanical", status: "active", rackSlot: null, rackLeftSlot: slot, rackLeftAt: at, ...o });

test("rack red: exactly 48 h is not red; one minute more is red with N days", () => {
  assert.equal(R.RACK_EMPTY_RED_MS, 48 * H);
  assert.equal(R.rackEmptyAge(NOW - 48 * H, NOW).red, false);
  const a = R.rackEmptyAge(NOW - 48 * H - 60000, NOW);
  assert.equal(a.red, true);
  assert.equal(a.days, 2);
  assert.equal(R.rackEmptyAge(NOW - 47 * H, NOW).red, false);
  assert.equal(R.rackEmptyAge(NOW - (5 * 24 + 23) * H, NOW).days, 5);
  assert.equal(R.rackEmptyAge(null, NOW), null);
});

test("rack red: since = the newest stamp for that unit; other units and no evidence never count", () => {
  const log = [
    left("M-10-1#1", new Date(NOW - 100 * H).toISOString(), { id: 1 }),
    left("M-10-1#1", new Date(NOW - 10 * H).toISOString(), { id: 2 }),
    left("M-10-1#2", new Date(NOW - 300 * H).toISOString(), { id: 3 }),
  ];
  assert.equal(R.rackEmptySince("M-10-1#1", log, []), NOW - 10 * H);
  assert.equal(R.rackEmptySince("M-10-1#2", log, []), NOW - 300 * H);
  assert.equal(R.rackEmptySince("R-10-1#1", log, []), null);
  assert.equal(R.rackEmptySince("", log, []), null);
  assert.equal(R.rackEmptySince("M-10-1#1", null, null), null);
});

test("rack red: a released machine that still names the slot counts from its release", () => {
  const m = { id: "61", bomKey: "M-10", stage: "Assembly", status: "active", rackSlot: "M-10-1#1" };
  const ho = { id: 9, machineId: 61, releaseRequired: true, releasedAt: new Date(NOW - 72 * H).toISOString(), status: "pending" };
  assert.equal(R.rackEmptySince("M-10-1#1", [m], [ho]), NOW - 72 * H);
  assert.equal(R.rackEmptySince("M-10-1#1", [m], [{ ...ho, status: "cancelled" }]), null);
  // still on the rack (BOM Issued, nothing released) → no evidence
  assert.equal(R.rackEmptySince("M-10-1#1", [{ ...m, stage: "BOM Issued" }], []), null);
});

test("rack red: IST since-text and the same answer in every phone time zone", () => {
  assert.equal(R.istStamp(Date.parse("2026-12-14T12:28:00Z")), `${R.istStamp(Date.parse("2026-12-14T12:28:00Z")).split(",")[0]}, 05:58 pm`);
  const script = `
    const R = await import(${JSON.stringify(new URL("../src/modules/machine-tracker/rackEmptyAge.js", import.meta.url).href)});
    const a = R.rackEmptyAge(Date.parse("2026-12-11T20:00:00Z"), Date.parse("2026-12-14T12:30:00Z"));
    process.stdout.write(JSON.stringify([a.red, a.days, a.sinceText]));`;
  const outs = ["Asia/Kolkata", "UTC", "America/Los_Angeles", "Pacific/Kiritimati"].map((TZ) =>
    execFileSync(process.execPath, ["--input-type=module", "-e", script], { env: { ...process.env, TZ } }).toString());
  assert.equal(new Set(outs).size, 1, outs.join("\n"));
  const [red, days, text] = JSON.parse(outs[0]);
  assert.equal(red, true);
  assert.equal(days, 2);
  assert.match(text, /, 01:30 am$/);   // 2026-12-11 20:00 UTC = 12 Dec 01:30 IST
});

test("rack red: rendered on the empty unit's face, crate turns red via CSS", () => {
  const page = readSrc("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(page, /import \{ RackEmptyAge \} from "\.\/RackEmptyAge\.jsx";/);
  assert.match(page, /<RackEmptyAge slotId=\{sl\.id\} machineLog=\{machineLog\} handovers=\{handovers\} nowMs=\{nowTick\} \/>/);
  const comp = readSrc("src/modules/machine-tracker/RackEmptyAge.jsx");
  assert.match(comp, /Not filled for \{a\.days\} days/);
  assert.match(comp, /data-rack-empty-overdue=\{slotId\}/);
  assert.match(readSrc("src/modules/machine-tracker/rackEmptyAge.css"), /\.rack-crate:has\(\[data-rack-empty-overdue\]\)/);
  assert.match(readSrc("src/stores/machinesStore.js"), /rackLeftSlot:\s+r\.rack_left_slot \|\| null/);
});

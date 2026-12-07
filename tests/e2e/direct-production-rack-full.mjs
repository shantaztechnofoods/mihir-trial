// 2026-12-07 — owner: an EXISTING BOM whose rack is full must still start a new
// serial DIRECTLY into production (Rack vs Direct Production popup), also when
// parts are short — the short parts go to Stores Pending Stock.
// LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, login, makeOk, ls } from "./lib/helpers.mjs";
const seed = (short) => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const it = (id, code, name, stock) => ({ id, code, name, unit: "Nos", stock, min: 0, status: "safe", trend: [stock], history: [], isCritical: false, outwardInputType: "checkbox", checkPoints: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it(1, "BLT-1", "Bolt set", 20), it(2, "FRM-10", "Frame 10kg", short ? 0 : 5)] }));
  const dur = { Assembly: { minutes: 480 }, Mechanical: { minutes: 480 }, Electrical: { minutes: 480 }, Trial: { minutes: 240 } };
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, deptDurations: dur, items: [{ code: "BLT-1", qty: 2 }, { code: "FRM-10", qty: 1 }] } }));
  const m = (id, sn, slot) => ({ id, serialNo: sn, bomKey: "M-10", label: "Kneading Machine 10kg", stage: "BOM Issued", status: "active", rackSlot: slot, createdDate: "2026-12-01", history: [] });
  localStorage.setItem("erp_machines", JSON.stringify([m(9001, "SN-R1", "M-10-1#1"), m(9002, "SN-R2", "M-10-1#2")]));
  for (const k of ["erp_handovers", "erp_pending_handover_items"]) localStorage.setItem(k, "[]");
};
const { ok, done } = makeOk();
let last;
for (const SHORT of [false, true]) {
  const tag = SHORT ? "[one part short] " : "[all in stock] ";
  const { b, p, errs } = await launch(`(${seed.toString()})(${SHORT})`, { width: 1440, height: 900 });
  await login(p, "admin", "admin123");
  await p.locator("button, a").filter({ hasText: /^Outward/ }).first().click(); await p.waitForTimeout(900);
  await p.getByText("Open BOM →").first().click(); await p.waitForTimeout(600);
  await p.locator("input[placeholder^='e.g. SHT']").fill("SN-DIRECT-1"); await p.getByRole("button", { name: /Proceed to Issue/ }).click(); await p.waitForTimeout(900);
  await p.getByRole("button", { name: /Issue Stock/ }).first().click(); await p.waitForTimeout(1200);
  const confirm = p.getByRole("button", { name: /Confirm Issue/ });
  if (await confirm.count()) { await confirm.click(); await p.waitForTimeout(1200); }
  const direct = p.locator('button[data-dest="direct"]');
  ok(tag + "the Rack vs Direct Production popup is shown (rack full)", await direct.count() === 1, await p.evaluate(() => document.body.innerText.match(/Materials short[^\n]*|Rack is full[^\n]*/)?.[0] || ""));
  ok(tag + "Direct Production is clickable", (await direct.count()) === 1 && await direct.isEnabled());
  if (await direct.count() && await direct.isEnabled()) { await direct.click(); await p.waitForTimeout(1800); }
  const ms = (await ls(p, "erp_machines")) || [];
  const mm = ms.find((x) => x.serialNo === "SN-DIRECT-1");
  ok(tag + "machine SN-DIRECT-1 is created in production (no rack slot)", !!mm && !mm.rackSlot && mm.stage !== "BOM Issued", JSON.stringify(mm && [mm.stage, mm.rackSlot, mm.destination]));
  ok(tag + "the two rack machines are untouched", ms.filter((x) => x.rackSlot).length === 2);
  if (SHORT) {
    const pend = JSON.stringify([await ls(p, "erp_pending"), await ls(p, "erp_pending_stock"), await ls(p, "erp_pending_handover_items")]);
    ok(tag + "the short part (Frame 10kg) goes to Stores pending", /FRM-10|Frame 10kg/.test(pend), pend.slice(0, 300));
  }
  ok(tag + "no page errors", errs.length === 0, errs.join(" | "));

  if (SHORT) last = b; else await b.close();
}
await done(last);

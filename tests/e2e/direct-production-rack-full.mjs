// 2026-12-07 — owner: an EXISTING BOM whose rack is full must still start a new
// serial DIRECTLY into production (Rack vs Direct Production popup), also when
// parts are short. Unified with Fill Rack (fix/bom-shortage-unified): the short
// part becomes the SAME "Part not issued at BOM Outward" pending job (Stores,
// owed) that a rack fill uses — never a Pending Stock row (no double counting) —
// shows "Missing" on the production card and is received later via Part received.
// LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, login, gotoMachineTracker, makeOk, ls, signReceipt } from "./lib/helpers.mjs";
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
  // 2026-12-31 (owner 17:04): the short part needs a real reason before anything is issued.
  if (SHORT) {
    ok(tag + "the short part asks for a real reason first", await p.locator("[data-bom-why-line]").count() === 1);
    await p.locator('[data-bom-why-pick="Ordered"]').click(); await p.locator("[data-bom-why-text]").fill("PO 77");
    await p.locator("[data-bom-why-save]").click(); await p.waitForTimeout(1800);
  }
  const ms = (await ls(p, "erp_machines")) || [];
  const mm = ms.find((x) => x.serialNo === "SN-DIRECT-1");
  ok(tag + "machine SN-DIRECT-1 is created in production (no rack slot)", !!mm && !mm.rackSlot && mm.stage !== "BOM Issued", JSON.stringify(mm && [mm.stage, mm.rackSlot, mm.destination]));
  ok(tag + "the two rack machines are untouched", ms.filter((x) => x.rackSlot).length === 2);
  if (SHORT) {
    const pend = JSON.stringify([await ls(p, "erp_pending"), await ls(p, "erp_pending_stock"), await ls(p, "erp_pending_handover_items")]);
    ok(tag + "the short part (Frame 10kg) goes to Stores pending", /FRM-10|Frame 10kg/.test(pend), pend.slice(0, 300));
    // unified path: one not-issued pending job on THIS machine, no Pending Stock row
    const jobs = ((await ls(p, "erp_pending_handover_items")) || []).filter((j) => j.itemCode === "FRM-10");
    const job = jobs[0];
    ok(tag + "short part is ONE not-issued pending job on the machine (Stores, owed, qty 1)", jobs.length === 1 && !!mm && String(job.machineId) === String(mm.id) && job.source === "not_issued" && job.assignedDepartment === "Stores" && job.kind === "owed" && Number(job.qty) === 1 && /^Part not issued at BOM Outward/.test(job.description || "") && /— Ordered: PO 77/.test(job.reason || ""), JSON.stringify(jobs));
    const ps = ((await ls(p, "erp_pending")) || []).filter((x) => x.code === "FRM-10" || x.item === "Frame 10kg" || x.name === "Frame 10kg");
    ok(tag + "no Pending Stock row for the short part (not counted twice)", ps.length === 0, JSON.stringify(ps));
    const items = (await ls(p, "erp_items")).Mechanical;
    ok(tag + "in-stock parts were issued (Bolt set 20 → 18), short part not moved (Frame 0)", items.find((i) => i.code === "BLT-1").stock === 18 && items.find((i) => i.code === "FRM-10").stock === 0, JSON.stringify(items.map((i) => [i.code, i.stock])));
    // production card shows Missing and opens the same Part received flow
    await p.keyboard.press("Escape").catch(() => {});
    await gotoMachineTracker(p);
    const card = p.locator(`[data-card-missing="${mm && mm.id}"]`);
    ok(tag + "production card shows 'Missing: Frame 10kg × 1'", (await card.count()) === 1 && /Missing: Frame 10kg × 1/.test(await card.innerText()), (await card.count()) ? await card.innerText() : "no card chip");
    if (await card.count()) {
      await card.first().click(); await p.waitForTimeout(700);
      const recv = p.locator("button", { hasText: /Part received/ }).first();
      ok(tag + "Missing chip opens the jobs drawer with Part received", (await recv.count()) === 1);
      if (await recv.count()) {
        await recv.click(); await p.waitForTimeout(500);
        await p.locator("[data-receive-qty]").fill("1");
        await p.locator("[data-receive-check]").check(); await signReceipt(p);
        await p.locator("[data-job-submit]").click(); await p.waitForTimeout(1200);
        const after = ((await ls(p, "erp_pending_handover_items")) || []).find((j) => j.itemCode === "FRM-10");
        ok(tag + "Part received records the receipt on the same job (received 1)", !!after && Number(after.receivedQty) === 1 && !!after.receivedAt, JSON.stringify(after && [after.status, after.receivedQty, after.receivedAt]));
      }
    }
  }
  ok(tag + "no page errors", errs.length === 0, errs.join(" | "));

  if (SHORT) last = b; else await b.close();
}
await done(last);

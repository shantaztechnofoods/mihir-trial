// Owner flow (2026-12-07): Super Admin "Reverse Receive" on a received PO. Receive PO-5 on the
// real screen (10 bolts, 3 of them filled into a pending shortfall; 2 kg grease), then open it
// from the Received column → ↩ Reverse Receive → a reason is required → confirm. Stock goes back
// by exactly what the receive added (10 − 3 = 7 bolts, 2 kg grease), the shortfall is open again
// with 3, the PO is "ordered" again with no received date, its inward rows are gone, the audit has
// po_receive_reversed, and the PO can be received again. An Admin (not Super Admin) never sees the
// button. LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, login, loginAdmin, ls, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_adm", username: "office", password: pw("office123"), fullName: "Office Admin", role: "Admin", status: "active" },
  ]));
  const it = (code, name, unit, stock, min) => ({ id: code, code, name, unit, stock, min, max: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 10, vendor: "", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it("BOLT-M8", "Bolt M8", "Nos", 100, 10)], Hardware: [it("GREASE", "Grease", "Kg", 5, 1)] }));
  localStorage.setItem("erp_pos", JSON.stringify([{
    id: "PO-5", vendor: "Acme Tools", status: "ordered", date: "01 Dec 2026", orderedDate: "01 Dec 2026", eta: "05 Dec 2026", priority: "normal", amount: 250,
    lineItems: [
      { code: "BOLT-M8", name: "Bolt M8", unit: "Nos", category: "Mechanical", qty: 10, rate: 5, amount: 50 },
      { code: "GREASE", name: "Grease", unit: "Kg", category: "Hardware", qty: 2, rate: 100, amount: 200 },
    ],
    activityLog: [{ action: "Created PO", date: "01 Dec 2026" }],
  }]));
  localStorage.setItem("erp_followups", JSON.stringify([{ id: 1, poId: "PO-5", vendor: "Acme Tools", itemNames: ["Bolt M8", "Grease"], eta: "05 Dec 2026", confirmedDate: "01 Dec 2026", nextFollowUp: "05 Dec 2026", lastFollowUp: null, frequency: 1 }]));
  localStorage.setItem("erp_pending", JSON.stringify([
    { id: 501, code: "BOLT-M8", name: "Bolt M8", unit: "Nos", category: "Mechanical", pendingQty: 3, issueQty: 5, bomKey: "M-10", bomLabel: "Kneader", date: "01 Dec 2026", issueId: 9001, serialNo: "SN-1" },
  ]));
  localStorage.setItem("erp_inward", "[]");
};

const { b, p, errs } = await launch(seed, { width: 1440, height: 900 });
await loginAdmin(p);
const stock = async (code) => { const all = await ls(p, "erp_items"); for (const arr of Object.values(all)) { const f = arr.find((i) => i.code === code); if (f) return f.stock; } return null; };
const po5 = async () => ((await ls(p, "erp_pos")) || []).find((x) => x.id === "PO-5");
const openPipeline = async () => { await p.locator("button, a").filter({ hasText: /^Order Pipeline/ }).first().click(); await settle(p, 1200); };
const receivedCol = () => p.locator("div.flex-1.flex.flex-col").filter({ has: p.getByText("Received", { exact: true }) }).last();

await openPipeline();
// ── 1. Receive (setup through the real screen) ──
await p.getByRole("button", { name: /Mark Received/ }).first().click(); await settle(p, 600);
await p.getByRole("button", { name: /^Receive \d+(\.\d+)? of \d+/ }).click(); await settle(p, 1500);
ok("setup: PO-5 received, bolts 100 + 10 − 3 = 107, grease 7", (await po5()).status === "received" && (await stock("BOLT-M8")) === 107 && (await stock("GREASE")) === 7, `${(await po5()).status} ${await stock("BOLT-M8")} ${await stock("GREASE")}`);
ok("setup: shortfall 501 closed, two inward rows", !((await ls(p, "erp_pending")) || []).some((r) => r.id === 501 && r.pendingQty > 0) && ((await ls(p, "erp_inward")) || []).filter((e) => e.fromPO === "PO-5").length === 2);

// ── 2. Open the received PO and reverse it ──
await receivedCol().getByRole("button", { name: /View PO/ }).first().click(); await settle(p, 600);
const revBtn = p.getByRole("button", { name: /↩ Reverse Receive/ });
ok("Super Admin sees ↩ Reverse Receive on the received PO", await revBtn.count() === 1 && await revBtn.isVisible());
await revBtn.click(); await settle(p, 400);
const box = p.locator("textarea[placeholder^='e.g. Received by mistake']");
ok("Reverse Receive asks for a reason", await box.isVisible());
const confirmRev = p.getByRole("button", { name: /^Reverse Receive$/ }).last();
await confirmRev.click(); await settle(p, 400);
ok("an empty reason is refused (Reason is required) and nothing changes", await p.getByText("Reason is required").count() > 0 && (await po5()).status === "received" && (await stock("BOLT-M8")) === 107);
await box.fill("Received by mistake — e2e");
await confirmRev.click(); await settle(p, 1500);

const po = await po5();
ok("PO-5 is back to ordered with no received date", po.status === "ordered" && !po.receivedDate, JSON.stringify({ s: po.status, d: po.receivedDate }));
ok("PO log has Receive Reversed with the reason", (po.activityLog || []).some((a) => a.action === "Receive Reversed" && /mistake/.test(a.note || "")));
ok("bolts: only what the receive added is taken back (107 − 7 = 100)", (await stock("BOLT-M8")) === 100, String(await stock("BOLT-M8")));
ok("grease: 7 − 2 = 5", (await stock("GREASE")) === 5, String(await stock("GREASE")));
const pend = ((await ls(p, "erp_pending")) || []).filter((r) => r.code === "BOLT-M8" && r.pendingQty > 0);
ok("the 3-bolt shortfall is open again for SN-1", pend.length === 1 && pend[0].pendingQty === 3 && pend[0].serialNo === "SN-1", JSON.stringify(pend));
ok("inward rows from PO-5 are removed", ((await ls(p, "erp_inward")) || []).filter((e) => e.fromPO === "PO-5").length === 0);
const audit = (await ls(p, "erp_audit")) || [];
ok("audit has one po_receive_reversed for PO-5", audit.filter((a) => a.type === "po_receive_reversed" && a.ref === "PO-5").length === 1, JSON.stringify(audit.map((a) => a.type)));
const bolt = Object.values(await ls(p, "erp_items")).flat().find((i) => i.code === "BOLT-M8");
ok("item history says PO Receive Reversed: PO-5 (−7)", (bolt.history || []).some((h) => /PO Receive Reversed: PO-5/.test(h.event) && h.change === -7), JSON.stringify(bolt.history));

// ── 3. It can be received again (Search → the PO → Mark Received) ──
// The reversed PO is "ordered" again; its follow-up was closed by the first receive, so it is opened
// from 🔍 Search (the board's Follow Up column lists follow-ups only).
await p.mouse.click(5, 5); await settle(p, 400);   // tap outside the PO popup to close it
ok("the PO popup closes", await p.getByRole("button", { name: /Reverse Receive/ }).count() === 0);
await p.getByRole("button", { name: /Search$/ }).first().click(); await settle(p, 600);
await p.locator("tr", { hasText: "PO-5" }).first().click(); await settle(p, 600);
const again = p.getByRole("button", { name: /Mark Received/ });
ok("the reversed PO offers Mark Received again", await again.count() === 1 && await again.isVisible());
await again.click(); await settle(p, 600);
await p.getByRole("button", { name: /^Receive \d+(\.\d+)? of \d+/ }).click(); await settle(p, 1500);
ok("received again: bolts 107 (3 refilled to SN-1), grease 7, PO received", (await stock("BOLT-M8")) === 107 && (await stock("GREASE")) === 7 && (await po5()).status === "received", `${await stock("BOLT-M8")} ${await stock("GREASE")} ${(await po5()).status}`);
ok("shortfall closed again and two inward rows again", !((await ls(p, "erp_pending")) || []).some((r) => r.code === "BOLT-M8" && r.pendingQty > 0) && ((await ls(p, "erp_inward")) || []).filter((e) => e.fromPO === "PO-5").length === 2);
ok("no page errors (Super Admin)", errs.length === 0, errs.join(" | "));
await b.close();

// ── 4. An Admin (not Super Admin) never sees Reverse Receive ──
{
  const r = await launch(seed, { width: 1440, height: 900 });
  const q = r.p;
  // seed this browser with an already received PO-5
  await q.evaluate(() => { const ps = JSON.parse(localStorage.getItem("erp_pos")); ps[0].status = "received"; ps[0].receivedDate = "02 Dec 2026"; localStorage.setItem("erp_pos", JSON.stringify(ps)); localStorage.setItem("erp_followups", "[]"); });
  await q.reload({ waitUntil: "networkidle" }); await settle(q, 600);
  await q.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
  await login(q, "office", "office123");
  await q.locator("button, a").filter({ hasText: /^Order Pipeline/ }).first().click(); await settle(q, 1200);
  await q.locator("div.flex-1.flex.flex-col").filter({ has: q.getByText("Received", { exact: true }) }).last().getByRole("button", { name: /View PO/ }).first().click(); await settle(q, 600);
  ok("Admin opens the received PO but has no Reverse Receive button", await q.getByText("PO-5").count() > 0 && await q.getByRole("button", { name: /Reverse Receive/ }).count() === 0);
  ok("no page errors (Admin)", r.errs.length === 0, r.errs.join(" | "));
  await done(r.b);
}

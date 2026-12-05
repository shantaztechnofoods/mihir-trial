// PO receive in LOCAL mode (migration 074 / PR db/074-dev-audit-safety):
// with Supabase the receive goes through receive_po(); the local path must
// behave exactly as before — stock in (net of auto-fulfilled pending), PO
// received, inward rows, pending reduced, follow-up gone, one audit row.
import { launch, loginAdmin, ls, makeOk } from "./lib/helpers.mjs";
const { ok, done } = makeOk();

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  const it = (code, name, unit, stock, min) => ({ id: code, code, name, unit, stock, min, max: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 10, vendor: "", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({
    Mechanical: [it("BOLT-M8", "Bolt M8", "Nos", 100, 10)],
    Hardware:   [it("GREASE", "Grease", "Kg", 5, 1)],
  }));
  localStorage.setItem("erp_pos", JSON.stringify([{
    id: "PO-5", vendor: "Acme Tools", status: "ordered", date: "01 Dec 2026", orderedDate: "01 Dec 2026", eta: "05 Dec 2026", priority: "normal", amount: 1000,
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
};

const { b, p, errs } = await launch(seed, { width: 1440, height: 900 });
await loginAdmin(p);
const stock = async (code) => { const all = await ls(p, "erp_items"); for (const arr of Object.values(all)) { const f = arr.find((i) => i.code === code); if (f) return f.stock; } return null; };

await p.locator("button, a").filter({ hasText: /^Order Pipeline/ }).first().click(); await p.waitForTimeout(1000);
const btn = p.getByRole("button", { name: /Mark Received/ }).first();
ok("Mark Received is offered for the ordered PO", await btn.isVisible());
await btn.click(); await p.waitForTimeout(600);
// 5 Dec — Mark Received opens the "Receive goods" sheet, pre-filled with the ordered qty (full receive here).
const rcv = p.getByRole("button", { name: /^Receive \d+(\.\d+)? of \d+/ });
ok("Receive goods sheet shows \"Receive 12 of 12\"", (await rcv.textContent())?.trim() === "Receive 12 of 12", await rcv.textContent());
await rcv.click(); await p.waitForTimeout(1200);

ok("BOLT-M8: +10 received, 3 auto-fulfilled to the pending shortfall → 107", (await stock("BOLT-M8")) === 107, String(await stock("BOLT-M8")));
ok("GREASE: +2 → 7", (await stock("GREASE")) === 7, String(await stock("GREASE")));
const po = ((await ls(p, "erp_pos")) || []).find((x) => x.id === "PO-5");
ok("PO-5 is received with a received date and a Received log line", po && po.status === "received" && !!po.receivedDate && (po.activityLog || []).some((a) => a.action === "Received"), JSON.stringify(po && { s: po.status, d: po.receivedDate }));
const inward = ((await ls(p, "erp_inward")) || []).filter((e) => e.fromPO === "PO-5");
ok("two inward rows from PO-5 with the full line quantities", inward.length === 2 && inward.some((e) => e.code === "BOLT-M8" && e.qty === 10) && inward.some((e) => e.code === "GREASE" && e.qty === 2), JSON.stringify(inward.map((e) => [e.code, e.qty])));
const pend = (await ls(p, "erp_pending")) || [];
ok("the 3-unit shortfall was fulfilled (row closed)", !pend.some((r) => r.id === 501 && r.pendingQty > 0), JSON.stringify(pend));
ok("follow-up for PO-5 removed", !((await ls(p, "erp_followups")) || []).some((f) => f.poId === "PO-5"));
const audit = (await ls(p, "erp_audit")) || [];
ok("exactly one po_received audit row", audit.filter((a) => a.type === "po_received" && a.ref === "PO-5").length === 1);
ok("auto-fulfil recorded in the audit", audit.some((a) => a.type === "pending_fulfilled" && a.itemCode === "BOLT-M8" && a.qty === 3));
ok("Mark Received is gone after receiving (cannot receive twice from the UI)", (await p.getByRole("button", { name: /Mark Received/ }).count()) === 0);
ok("no page errors", errs.length === 0, errs.join(" | "));

await done(b);

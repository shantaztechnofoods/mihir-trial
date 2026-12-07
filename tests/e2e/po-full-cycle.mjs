// Owner flow (2026-12-07): a PO from start to finish on the real Order Pipeline screen —
// + New PO (vendor, item, qty, rate) → Submit for Approval → Approve → Confirm Order + ETA →
// Mark Received → stock in, and the open Pending Stock shortfall for that item is filled first.
// po-receive-local.mjs starts from a seeded "ordered" PO; this suite covers the steps before it.
// LOCAL TEST DATA ONLY (localStorage-mode build).
import { launch, loginAdmin, ls, makeOk, settle } from "./lib/helpers.mjs";
const { ok, done } = makeOk();

const seed = () => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([{ id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }]));
  localStorage.setItem("erp_vendors", JSON.stringify([{ id: "v-acme", name: "Acme Tools", status: "preferred", priority: "Preferred", contact: "", phone: "", email: "", gst: "", address: "", city: "", notes: "", archived: false }]));
  const it = (code, name, unit, stock, min) => ({ id: code, code, name, unit, stock, min, max: 0, status: "safe", trend: [stock, stock, stock, stock, stock], history: [], location: "R1", lastPurchaseRate: 40, vendor: "Acme Tools", vendorLinks: [] });
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [it("BEARING-6204", "Bearing 6204", "Nos", 2, 1)] }));
  localStorage.setItem("erp_pos", "[]"); localStorage.setItem("erp_followups", "[]"); localStorage.setItem("erp_inward", "[]");
  // A machine is short of 4 bearings: receiving the PO must fill this first.
  localStorage.setItem("erp_pending", JSON.stringify([
    { id: 701, code: "BEARING-6204", name: "Bearing 6204", unit: "Nos", category: "Mechanical", pendingQty: 4, issueQty: 0, bomKey: "M-10", bomLabel: "Kneader", date: "01 Dec 2026", issueId: 9101, serialNo: "SN-PO-1" },
  ]));
};

const { b, p, errs } = await launch(seed, { width: 1440, height: 900 });
await loginAdmin(p);
const stock = async (code) => { const all = await ls(p, "erp_items"); for (const arr of Object.values(all)) { const f = arr.find((i) => i.code === code); if (f) return f.stock; } return null; };
const thePO = async () => ((await ls(p, "erp_pos")) || [])[0];
const audit = async () => (await ls(p, "erp_audit")) || [];

await p.locator("button, a").filter({ hasText: /^Order Pipeline/ }).first().click(); await settle(p, 1200);

// ── 1. Create ──
await p.getByRole("button", { name: /^\+ New PO$/ }).click(); await settle(p, 600);
const dlg = p.getByRole("dialog", { name: "Create purchase order" });
ok("+ New PO opens the Create purchase order form", await dlg.count() === 1);
await dlg.locator("select[aria-labelledby='po-vendor']").selectOption("Acme Tools"); await settle(p, 300);
const itemBox = dlg.locator("input[placeholder='Search items by name or code…']").first();
await itemBox.click(); await itemBox.fill("BEARING-6204"); await settle(p, 300); await itemBox.press("Enter"); await settle(p, 300);
await dlg.locator("input[aria-label='Quantity']").fill("10");
await dlg.locator("input[aria-label='Rate (₹)']").fill("45");
await dlg.getByRole("button", { name: /^\+ Add$/ }).click(); await settle(p, 400);
ok("the line is added (footer says 1 item)", /1 item ·/.test(await dlg.innerText()));
await dlg.getByRole("button", { name: /Submit for Approval/ }).click(); await settle(p, 1000);
let po = await thePO();
ok("PO saved as pending approval with the vendor and the line", po && po.status === "pending" && po.vendor === "Acme Tools" && po.lineItems?.length === 1 && po.lineItems[0].code === "BEARING-6204" && Number(po.lineItems[0].qty) === 10, JSON.stringify(po && { s: po.status, v: po.vendor, li: po.lineItems }));
ok("PO has a number and a Created PO log line", po && /^PO-\d+$/.test(po.id) && (po.activityLog || []).some((a) => a.action === "Created PO"));
const id = po?.id;
ok("creating a PO does not touch stock", (await stock("BEARING-6204")) === 2);

// ── 2. Approve ──
const approveBtn = p.getByRole("button", { name: /^Approve$/ }).first();
ok("the PO waits in PO Approval with an Approve button", await approveBtn.isVisible());
await approveBtn.click(); await settle(p, 1000);
po = await thePO();
ok("Approve → status approved", po.status === "approved", po.status);

// ── 3. Confirm order + ETA ──
const confirmOrder = p.getByRole("button", { name: /Confirm Order \+ ETA/ }).first();
ok("approved PO shows Confirm Order + ETA in Make Order", await confirmOrder.isVisible());
await confirmOrder.click(); await settle(p, 500);
const startFU = p.getByRole("button", { name: /Confirm & Start Follow-Up/ });
ok("Confirm needs an ETA first (button disabled)", await startFU.isDisabled());
await p.getByRole("button", { name: /^3d$/ }).click();
await startFU.click(); await settle(p, 1000);
po = await thePO();
ok("PO is ordered with an ETA", po.status === "ordered" && !!po.eta, JSON.stringify({ s: po.status, eta: po.eta }));
ok("a follow-up is created for the PO", ((await ls(p, "erp_followups")) || []).some((f) => f.poId === id));

// ── 4. Receive ──
const mark = p.getByRole("button", { name: /Mark Received/ }).first();
ok("Mark Received is offered for the ordered PO", await mark.isVisible());
await mark.click(); await settle(p, 600);
const rcv = p.getByRole("button", { name: /^Receive \d+(\.\d+)? of \d+/ });
ok("Receive goods sheet shows \"Receive 10 of 10\"", (await rcv.textContent())?.trim() === "Receive 10 of 10", await rcv.textContent());
await rcv.click(); await settle(p, 1500);
po = await thePO();
ok("PO is received with a received date", po.status === "received" && !!po.receivedDate, JSON.stringify({ s: po.status, d: po.receivedDate }));
ok("stock: 2 + 10 received − 4 given to the shortfall = 8", (await stock("BEARING-6204")) === 8, String(await stock("BEARING-6204")));
const pend = (await ls(p, "erp_pending")) || [];
ok("the 4-bearing shortfall is filled (row closed)", !pend.some((r) => r.id === 701 && r.pendingQty > 0), JSON.stringify(pend));
const inw = ((await ls(p, "erp_inward")) || []).filter((e) => e.fromPO === id);
ok("one inward row from the PO with 10 Nos", inw.length === 1 && inw[0].qty === 10, JSON.stringify(inw.map((e) => [e.code, e.qty])));
ok("follow-up removed after receiving", !((await ls(p, "erp_followups")) || []).some((f) => f.poId === id));
const a = await audit();
ok("audit: exactly one po_received for the PO", a.filter((x) => x.type === "po_received" && x.ref === id).length === 1, JSON.stringify(a.map((x) => x.type)));
ok("audit: the shortfall fill is recorded (4 Nos)", a.some((x) => x.type === "pending_fulfilled" && x.itemCode === "BEARING-6204" && x.qty === 4));
ok("Mark Received is gone (cannot receive twice)", (await p.getByRole("button", { name: /Mark Received/ }).count()) === 0);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);

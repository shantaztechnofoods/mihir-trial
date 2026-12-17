// "Use my saved signature" (owner 2026-12-17 14:04). LOCAL TEST DATA ONLY.
// Accept pad only (never the Trial Certificate pads). At 390, 1366 and 1920, as admin AND as department staff:
//   1. first Accept: no "Use my saved signature" yet; the "Save my signature" tick is OFF by default;
//      draw + tick → saved for THIS user only (erp_saved_sig_<userId>); the hand-over saves with a signature.
//   2. next Accept: "Use my saved signature" (≥ 44 px, small preview) shows; Confirm is disabled until
//      ONE tap on it, then enabled; the hand-over saves with the same signature SVG.
//   3. Sign Out clears it; another user never sees it (even with the first user's record planted on the device).
//   VITE_USE_SUPABASE=false npx vite build --outDir /tmp/dist-e2e
//   npx vite preview --outDir /tmp/dist-e2e --port 5183 --strictPort &
//   node tests/e2e/saved-signature.mjs
import fs from "node:fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle, stableBox, track, ls, login, waitSignedIn } from "./lib/helpers.mjs";
const SHOTS = process.env.E2E_SHOTS || "tests/screenshots";
const { ok, done } = makeOk();

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_mech", username: "mech", password: pw("mech123"), fullName: "Ramesh (Mechanical)", role: "Production", status: "active", departments: ["Mechanical"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "N-1", qty: 4 }] } }));
  const m = (id, sn) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: "Assembly", status: "active", currentDepartment: "Assembly", departmentEnteredAt: h(4), pendingHandoverId: 20 + id, createdDate: "30 Oct 2026", history: [] });
  localStorage.setItem("erp_machines", JSON.stringify([m(1, "SN-201"), m(2, "SN-202"), m(3, "SN-203")]));
  const ho = (id) => ({ id: 20 + id, machineId: id, bomKey: "M-10", serialNo: `SN-20${id}`, fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120, releaseRequired: true, releasedAt: h(1) });
  localStorage.setItem("erp_handovers", JSON.stringify([ho(1), ho(2), ho(3)]));
  localStorage.setItem("erp_pending_handover_items", "[]");
};

const USERS = { admin: { u: "admin", p: "admin123", id: "super_admin_001" }, staff: { u: "mech", p: "mech123", id: "u_mech" } };
const shot = async (p, name) => { try { fs.mkdirSync(SHOTS, { recursive: true }); await p.screenshot({ path: `${SHOTS}/${name}.png` }); } catch { /* ignore */ } };

const gotoMT = async (p) => {
  if (await p.locator("[data-staff-accept], [data-card-accept]").count()) return;
  const mt = p.locator("button:visible, a:visible").filter({ hasText: /^Machine Tracker/ });
  if (await mt.count()) { await mt.first().click(); await settle(p, 1200); }
};
const closeDrawer = async (p) => {
  if (await p.locator("[data-phone-drawer='open']").count()) { await p.keyboard.press("Escape").catch(() => {}); await settle(p, 400); }
  if (await p.locator("[data-phone-drawer='open']").count()) { await p.mouse.click(p.viewportSize().width - 10, 300).catch(() => {}); await settle(p, 400); }
};
const openAccept = async (p, hid) => {
  await closeDrawer(p);
  const btn = p.locator(`[data-staff-accept="${hid}"], [data-card-accept="${hid}"]`).first();
  await btn.waitFor({ timeout: 8000 }).catch(() => {});
  await btn.scrollIntoViewIfNeeded().catch(() => {});
  await btn.click(); await p.locator("[data-accept-signature]").waitFor({ timeout: 8000 }).catch(() => {}); await settle(p, 800);
};
const draw = async (p) => {
  const c = p.locator("[data-accept-signature] canvas").first();
  await c.scrollIntoViewIfNeeded();
  const bb = await stableBox(c);
  await p.mouse.move(bb.x + 30, bb.y + 40); await p.mouse.down();
  for (let i = 1; i <= 8; i++) await p.mouse.move(bb.x + 30 + i * (bb.width - 60) / 8, bb.y + bb.height / 2 + (i % 2 ? -20 : 20), { steps: 2 });
  await p.mouse.up(); await settle(p, 300);
};
const confirmEnabled = (p) => p.locator("[data-accept-confirm]").isEnabled();
const handover = async (p, id) => ((await ls(p, "erp_handovers")) || []).find((h) => h.id === id) || null;
const sigOf = (h) => (h && (h.acceptedSignatureSvg || h.accepted_signature_svg)) || "";
const signOut = async (p) => {
  // The real Sign Out (UserProfileMenu in the sidebar), pressed at laptop width where the sidebar is always shown.
  const vp = p.viewportSize();
  await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 500);
  await closeDrawer(p);
  const trig = p.locator("aside .sb-divider-top button").filter({ visible: true }).first();
  if (await trig.count()) { await trig.click().catch(() => {}); await settle(p, 400); }
  const so = p.getByText("Sign Out", { exact: true }).filter({ visible: true });
  const clicked = (await so.count()) > 0;
  if (clicked) await so.first().click();
  await p.locator("#login-username").waitFor({ timeout: 10000 }).catch(() => {}); await settle(p, 600);
  await p.setViewportSize(vp);
  return clicked && (await p.locator("#login-username").count()) > 0;
};

const VPS = [{ w: 390, h: 844, mobile: true }, { w: 1366, h: 768 }, { w: 1920, h: 1080 }];
const b = track(await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] }));
const errs = [];
for (const vp of VPS) {
  for (const role of ["admin", "staff"]) {
    const me = USERS[role], other = USERS[role === "admin" ? "staff" : "admin"];
    const T = `[${vp.w} ${role}] `;
    const ctx = await b.newContext({ viewport: { width: 1200, height: 1000 }, ...(vp.mobile ? { isMobile: true, hasTouch: true } : {}) });
    const p = await ctx.newPage(); p.on("pageerror", (e) => errs.push(T + String(e).slice(0, 200)));
    await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
    await p.locator("#login-username").waitFor({ timeout: 15000 });
    await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
    await login(p, me.u, me.p); await gotoMT(p);
    await p.setViewportSize({ width: vp.w, height: vp.h }); await settle(p, 800);

    // 1. first Accept
    await openAccept(p, 21);
    const box = p.locator("[data-accept-signature]");
    ok(T + "first Accept: no saved signature offered yet", await box.locator("[data-use-saved-signature]").count() === 0);
    const tick = box.locator("[data-save-my-signature]");
    ok(T + "\"Save my signature\" tick shows, OFF by default", await tick.count() === 1 && !(await tick.isChecked()));
    const tickRowH = await box.locator("label:has([data-save-my-signature])").evaluate((el) => el.getBoundingClientRect().height).catch(() => 0);
    ok(T + "tick row is a ≥ 44 px target", tickRowH >= 44, `${tickRowH}px`);
    await draw(p);
    ok(T + "a drawn pad without the tick saves nothing", (await p.evaluate((k) => localStorage.getItem(k), `erp_saved_sig_${me.id}`)) === null);
    await tick.scrollIntoViewIfNeeded(); await tick.click(); await settle(p, 300);
    const stored = await p.evaluate((k) => localStorage.getItem(k), `erp_saved_sig_${me.id}`);
    ok(T + "tick ON saves it for this user only", !!stored && /polyline/.test(stored) && (await p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("erp_saved_sig_")).length)) === 1);
    if (role === "admin" && vp.w === 1366) await shot(p, "saved-signature-first-1366-admin");
    ok(T + "Confirm enabled after drawing (as today)", await confirmEnabled(p));
    await p.locator("[data-accept-confirm]").click(); await p.waitForTimeout(1500); await settle(p, 800);
    const h1 = await handover(p, 21);
    ok(T + "first hand-over accepted with a signature", h1?.status === "accepted" && /<polyline/.test(sigOf(h1)), `${h1?.status} ${sigOf(h1).length}`);
    // Dismiss any appreciation overlay.
    await p.keyboard.press("Escape").catch(() => {}); await settle(p, 1400);

    // 2. next Accept: one tap
    await openAccept(p, 22);
    const use = p.locator("[data-accept-signature] [data-use-saved-signature]");
    ok(T + "next Accept shows \"Use my saved signature\"", await use.count() === 1 && /Use my saved signature/.test(await use.innerText()));
    const ub = await use.boundingBox();
    ok(T + "the button is ≥ 44 px tall and fits the screen", ub && ub.height >= 44 && ub.x >= 0 && ub.x + ub.width <= vp.w + 1, JSON.stringify(ub));
    ok(T + "it shows a small preview of the signature", await use.locator("img").count() === 1);
    ok(T + "Confirm disabled before signing", !(await confirmEnabled(p)));
    await use.scrollIntoViewIfNeeded(); await shot(p, `saved-signature-use-${vp.w}-${role}`);
    if (vp.mobile) await use.tap(); else await use.click();
    await settle(p, 400);
    ok(T + "one tap enables Confirm", await confirmEnabled(p));
    ok(T + "the pad shows the signature (ink on the canvas)", await p.locator("[data-accept-signature] canvas").first().evaluate((c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 3] > 200) k++; return k > 50; }).catch(() => false));
    ok(T + "\"Forget saved signature\" link shows", await p.locator("[data-accept-signature] [data-forget-saved-signature]").count() === 1);
    await shot(p, `saved-signature-filled-${vp.w}-${role}`);
    ok(T + "no sideways scroll", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
    await p.locator("[data-accept-confirm]").click(); await p.waitForTimeout(1500); await settle(p, 800);
    const h2 = await handover(p, 22);
    const savedSvg = JSON.parse(stored).svg;
    ok(T + "second hand-over saved with the saved signature", h2?.status === "accepted" && sigOf(h2) === savedSvg, `${h2?.status}`);
    const audit = (await ls(p, "erp_audit_log")) || (await ls(p, "erp_audit")) || [];
    const types = (Array.isArray(audit) ? audit : []).map((a) => a.type);
    ok(T + "audit: signature_saved + signature_used_saved", types.includes("signature_saved") && types.includes("signature_used_saved"), types.filter((t) => /sig/.test(t || "")).join(","));
    await p.keyboard.press("Escape").catch(() => {}); await settle(p, 1400);

    // 3. Sign Out clears it; the other user never sees it
    const out = await signOut(p);
    ok(T + "Sign Out works", out);
    ok(T + "Sign Out cleared this user's saved signature", (await p.evaluate((k) => localStorage.getItem(k), `erp_saved_sig_${me.id}`)) === null);
    // Plant the first user's record back on the device: the next user must still never be offered it.
    await p.evaluate(([k, v]) => localStorage.setItem(k, v), [`erp_saved_sig_${me.id}`, stored]);
    await p.setViewportSize({ width: 1200, height: 1000 });
    await login(p, other.u, other.p); await gotoMT(p);
    await p.setViewportSize({ width: vp.w, height: vp.h }); await settle(p, 800);
    await openAccept(p, 23);
    ok(T + "another user is not offered it", await p.locator("[data-accept-signature]").count() === 1 && await p.locator("[data-use-saved-signature]").count() === 0);
    ok(T + "signing in as another user drops the first user's record from the device", (await p.evaluate((k) => localStorage.getItem(k), `erp_saved_sig_${me.id}`)) === null);
    await ctx.close();
  }
}
ok("no page errors", errs.length === 0, errs.join(" | "));
void waitSignedIn;
await done(b);

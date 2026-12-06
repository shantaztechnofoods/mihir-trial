// Signature by finger on a phone (go-live phone audit, 2026-12-06). LOCAL TEST DATA ONLY.
// Real touch input (CDP Input.dispatchTouchEvent) on a 360x740 phone context
// (hasTouch + isMobile): the Accept popup's signature pad must save a
// non-empty signature 10 out of 10 times, the live ink must be dark, and the
// "Unable to preventDefault inside passive event listener" warning must not appear.
//
//   VITE_USE_SUPABASE=false npx vite build --outDir /tmp/dist-e2e
//   npx vite preview --outDir /tmp/dist-e2e --port 5183 --strictPort &
//   node tests/e2e/signature-touch.mjs
import fs from "fs";
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
import { BASE, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const m = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/); const seed = eval("(" + m[0].replace("const seed = ", "").replace(/;\s*$/, "") + ")");
const { ok, done } = makeOk();

const b = await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const ctx = await b.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true });
const p = await ctx.newPage(); const errs = []; const passiveWarn = [];
p.on("pageerror", (e) => errs.push(String(e).slice(0, 200)));
p.on("console", (msg) => { if (/preventDefault inside passive event listener/i.test(msg.text())) passiveWarn.push(msg.text()); });
// Voice 🎤 needs a microphone API: a stub, same as compact-checklist.mjs.
await ctx.addInitScript(() => { navigator.mediaDevices = navigator.mediaDevices || {}; navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] });
  window.MediaRecorder = class { constructor() { this.state = "inactive"; this.mimeType = "audio/webm"; } static isTypeSupported(m) { return m.startsWith("audio/webm"); } start() {} stop() {} }; });
await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed);
// A Before-Transfer checklist for Mechanical, so the Finish sheet shows ✕ "Not done" buttons.
await p.evaluate(() => { const items = ["Belt tension checked", "Guards fitted", "Earth strap fitted"].map((label, i) => ({ id: `p${i + 1}`, label, required: false }));
  localStorage.setItem("erp_checklist_templates", JSON.stringify([{ id: 902, department: "Mechanical", name: "Mechanical · Before Transfer", items, active: true, version: 1, bomKey: "M-10", stage: "before_dispatch" }])); }); await p.reload({ waitUntil: "networkidle" }).catch(() => p.goto(BASE, { waitUntil: "networkidle" }));
await p.waitForTimeout(500); await p.locator("#login-username").waitFor({ timeout: 15000 });
// The password box is read-only until focused (anti-autofill), so tap it before typing; submit with Enter.
await p.locator("#login-username").fill("mech"); await p.locator("#login-password").tap(); await p.locator("#login-password").fill("mech123"); await p.locator("#login-password").press("Enter");
await p.locator("#login-username").waitFor({ state: "detached", timeout: 15000 }); await settle(p, 1200);
await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
// Staff land straight on their Machine Tracker dashboard.
await p.locator("[data-staff-accept]").first().waitFor({ timeout: 15000 }).catch(() => {});
if (await p.locator("[data-staff-accept]").count() === 0) { const mt = p.locator("button:visible, a:visible").filter({ hasText: /^Machine Tracker/ }); if (await mt.count()) { await mt.first().tap(); await settle(p, 1200); } }
await p.locator("[data-staff-accept]").first().tap(); await p.waitForTimeout(700);
ok("Accept popup opens on a 360px phone", await p.locator("[data-accept-signature]").count() === 1);

const cdp = await ctx.newCDPSession(p);
const touch = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y]) => ({ x, y, id: 1 })) });
// One finger stroke: a zig-zag across the pad, like a real signature.
const drawTouch = async (box, n) => {
  const x0 = box.x + 20, y0 = box.y + box.height / 2;
  await touch("touchStart", [[x0, y0]]);
  for (let i = 1; i <= 12; i++) await touch("touchMove", [[x0 + i * ((box.width - 40) / 12), y0 + ((i + n) % 2 ? -30 : 30)]]);
  await touch("touchEnd", []);
};

const FINGER_GAP = Number(process.env.SIG_GAP || 500);
const canvas = () => p.locator("[data-accept-signature] canvas").first();
let saved = 0; const outs = [];
for (let n = 0; n < 10; n++) {
  await canvas().evaluate((el) => el.scrollIntoView({ block: "center" })); await p.waitForTimeout(120);
  const box = await canvas().boundingBox();
  await drawTouch(box, n);
  if (n === 0) {
    // Live ink straight on the canvas must be dark (same as the saved #111 ink), not the old near-white #e5e7eb.
    const dark = await canvas().evaluate((c) => { const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let k = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 60 && d[i + 1] < 60 && d[i + 2] < 60 && d[i + 3] > 200) k++; return k; });
    ok("finger stroke shows as dark ink while drawing", dark > 200, `${dark} dark px`);
  }
  // A person lifts the finger and then reaches for Save: Chrome swallows a tap fired
  // within a few ms of the stroke's touchEnd (gesture detector), so wait like a hand does.
  await p.waitForTimeout(FINGER_GAP);
  // The popup has a sticky footer: bring Save to the middle of the screen (as a worker scrolls) before tapping.
  await p.getByRole("button", { name: "Save Signature" }).evaluate((el) => el.scrollIntoView({ block: "center" })); await p.waitForTimeout(120);
  await p.getByRole("button", { name: "Save Signature" }).tap(); await p.waitForTimeout(250);
  const img = p.locator('[data-accept-signature] img[alt="Saved signature"]');
  await img.waitFor({ timeout: 4000 }).catch(() => {});
  if (await img.count() === 1) {
    const svg = decodeURIComponent((await img.getAttribute("src")).replace(/^data:image\/svg\+xml[^,]*,/, ""));
    const pts = (svg.match(/points="([^"]*)"/) || [])[1] || "";
    const nPts = pts.trim() ? pts.trim().split(/\s+/).length : 0;
    outs.push(nPts);
    if (/<polyline /.test(svg) && nPts >= 10 && /stroke="#111"/.test(svg)) saved++;
    await p.getByRole("button", { name: "Re-sign" }).tap();
    await canvas().waitFor({ timeout: 4000 }).catch(() => {}); await p.waitForTimeout(150);
  } else outs.push(0);
}
ok("touch signature saves non-empty output 10 out of 10 times", saved === 10, `${saved}/10 · points per save: ${outs.join(",")}`);
ok("no 'Unable to preventDefault inside passive event listener' warning", passiveWarn.length === 0, passiveWarn[0] || "");

// Final save leaves Confirm usable once a signature is saved (same flow as a worker).
await canvas().scrollIntoViewIfNeeded(); await drawTouch(await canvas().boundingBox(), 0); await p.waitForTimeout(FINGER_GAP);
await p.getByRole("button", { name: "Save Signature" }).evaluate((el) => el.scrollIntoView({ block: "center" })); await p.waitForTimeout(120);
await p.getByRole("button", { name: "Save Signature" }).tap(); await p.locator("text=Signature saved").waitFor({ timeout: 4000 }).catch(() => {});
ok("signature saved tick shows after a finger signature", await p.locator("text=Signature saved").count() > 0);

// Same 360px phone: the Finish sheet's confirm button fits the screen (text wraps, not cut off),
// and the checklist ✕ "Not done" and the voice 🎤 are at least 44x44.
await p.keyboard.press("Escape"); await p.waitForTimeout(400);
const cancel = p.locator(".modal-backdrop button").filter({ hasText: /^Cancel$/ });
if (await p.locator("[data-accept-signature]").count()) { await cancel.last().tap().catch(() => {}); await p.waitForTimeout(400); }
const fin = p.locator('[data-staff-finish="1"]');
if (await fin.count()) {
  await fin.first().evaluate((el) => el.scrollIntoView({ block: "center" })); await fin.first().tap(); await p.waitForTimeout(800);
  const fb = await p.locator("[data-finish-confirm]").evaluate((el) => { const r = el.getBoundingClientRect(); return { l: r.left, r: r.right, sw: el.scrollWidth, cw: el.clientWidth, text: el.innerText }; });
  ok("360px: Finish & Transfer button inside the screen, text not cut off", fb.l >= 0 && fb.r <= 360 && fb.sw <= fb.cw + 1, JSON.stringify(fb));
  const no = p.locator("[data-transfer-checklist] [data-check-no]").first();
  if (await no.count()) { await no.evaluate((el) => el.scrollIntoView({ block: "center" })); await no.tap(); await p.waitForTimeout(400); }
  const sizes = await p.evaluate(() => [...document.querySelectorAll(".ck-no, .vn-mic")].map((el) => { const r = el.getBoundingClientRect(); return [el.className.split(" ")[0], Math.round(r.width), Math.round(r.height)]; }).filter(([, w, h]) => w > 0 && h > 0));
  ok("360px: checklist ✕ and voice 🎤 are at least 44x44", sizes.some(([c]) => c === "ck-no") && sizes.some(([c]) => c === "vn-mic") && sizes.every(([, w, h]) => w >= 44 && h >= 44), JSON.stringify(sizes.slice(0, 6)));
} else ok("staff card has a Finish button for machine 1", false);
ok("no page errors", errs.length === 0, errs[0] || "");
await done(b);

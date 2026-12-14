// Trial video before the Trial Certificate (owner 2026-12-14 17:56, approved 17:58). LOCAL TEST DATA ONLY.
// Google Drive is MOCKED through the test seam window.__erpTrialVideo (same shape as supabase.functions.invoke
// + one PUT per piece) — no network. Checks, at 390 (phone) and 1366 (laptop):
//  - Finish Trial → Ready opens on "Upload trial video" (camera input accept="video/*" capture="environment"),
//    "Fill trial report" locked, no certificate fields yet;
//  - Drive not connected → "Ask Admin to connect Google Drive (mihir.shantaz@gmail.com) in Settings", nothing sent;
//  - upload: name "<BOM> <serial> <YYYY-MM-DD>.mp4", progress %, a dropped piece is retried from Drive's byte
//    count, link saved on the machine + audit trial_video_uploaded, "Fill trial report" unlocks;
//  - the preview shows the QR below the signatures with "Scan to watch the trial video";
//  - Confirm saves the certificate WITH trialVideo; Admin sees "Replace video"; no sideways scroll, no page errors.
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const addTrialMachines = () => {
  const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  for (const [id, sn] of [[6, "SN-106"], [7, "SN-107"]]) {
    ms.push({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: "Trial", status: "active", currentDepartment: "Trial",
      departmentEnteredAt: new Date(Date.now() - 20 * 60e3).toISOString(), createdDate: "27 Oct 2026", history: [] });
  }
  localStorage.setItem("erp_machines", JSON.stringify(ms));
};
// Fake Drive (runs in the page before the app loads).
const fakeDrive = () => {
  const URL1 = "https://drive.google.com/file/d/1TrialVideoFileId0123456789/view?usp=drivesdk";
  const st = { mode: "on", held: 0, total: 0, puts: 0, dropPut: 2, calls: [] };
  window.__tv = st;
  window.__erpTrialVideo = {
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 50))),
    invoke: async (name, { body }) => {
      st.calls.push({ name, ...body });
      await new Promise((r) => setTimeout(r, 60));
      if (st.mode === "off") return { data: null, error: { message: "Edge Function returned a non-2xx status code",
        context: { json: async () => ({ error: "Google Drive is not connected.", code: "not_connected" }) } } };
      if (body.action === "start") { st.held = 0; st.total = body.size; return { data: { sessionUrl: "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=FAKESESSION123" }, error: null }; }
      if (body.action === "status") return { data: st.held >= st.total ? { done: true, fileId: "FILE123" } : { received: st.held }, error: null };
      if (body.action === "finish") return { data: { fileId: body.fileId, url: URL1, name: st.calls.find((c) => c.action === "start").name }, error: null };
      return { data: null, error: { message: "unknown" } };
    },
    put: async (url, piece, headers, onProgress) => {
      st.puts++;
      const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(headers["Content-Range"]);
      const a = Number(m[1]), z = Number(m[2]) + 1;
      for (let i = 1; i <= 4; i++) { await new Promise((r) => setTimeout(r, 70)); onProgress(Math.floor(((z - a) * i) / 4)); if (st.puts === st.dropPut && i === 2) return { status: 0, range: "", text: "" }; }
      st.held = z;
      return z >= st.total ? { status: 200, range: "", text: JSON.stringify({ id: "FILE123" }) } : { status: 308, range: "", text: "" };
    },
  };
};

const { ok, done } = makeOk();
const { b, p, errs } = await launch(`(${seedSrc})(); (${addTrialMachines.toString()})();`, { width: 1366, height: 900 });
await p.context().addInitScript(fakeDrive);
await p.reload({ waitUntil: "networkidle" }); await settle(p, 600);
await p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
await loginAdmin(p); await gotoMachineTracker(p);
ok("test seam active", await p.evaluate(() => !!window.__erpTrialVideo));

const VIDEO = { name: "VID_20261214.mp4", mimeType: "video/mp4", buffer: Buffer.alloc(10 * 1024 * 1024, 7) };   // 2 pieces of 8 MB
const today = await p.evaluate(() => { const d = new Date(Date.now() + 330 * 60000); const z = (n) => String(n).padStart(2, "0"); return `${d.getUTCFullYear()}-${z(d.getUTCMonth() + 1)}-${z(d.getUTCDate())}`; });
const noSideScroll = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const openFinish = async (idx) => {
  const btn = p.locator('button[title="Finish Trial → Ready"]').nth(idx);
  try { await btn.scrollIntoViewIfNeeded({ timeout: 3000 }); await btn.click({ timeout: 4000 }); return true; }
  catch { return false; }
};

// ═══ 390 px phone ═══
await p.setViewportSize({ width: 390, height: 844 }); await settle(p, 800);
let opened = await openFinish(0);
if (!opened) { await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 400); opened = await openFinish(0); await p.setViewportSize({ width: 390, height: 844 }); }
await settle(p, 700);
const which = await p.locator(".tc-form header").innerText().catch(() => "");
const sn1 = /SN-107/.test(which) ? "SN-107" : "SN-106";
const id1 = sn1 === "SN-107" ? 7 : 6;
ok("phone: Finish Trial → Ready opens the certificate popup", opened && await p.getByText("Machine Trial Certificate").count() >= 1);
ok("phone: step 1 is the trial video (gate), not the form", await p.locator('[data-tv-gate="todo"]').count() === 1 && await p.locator("[data-tc-step-title]").count() === 0
  && await p.getByText("Machine & Trial Details").count() === 0);
const up = p.locator("[data-tv-upload]");
const upBox = await up.boundingBox();
ok("phone: big 'Upload trial video' button, fully on screen", !!upBox && upBox.height >= 48 && upBox.x >= 0 && upBox.x + upBox.width <= 391 && /Upload trial video/.test(await up.innerText()), JSON.stringify(upBox));
ok("phone: camera input accept=video/* capture=environment; gallery input too", await p.locator('[data-tv-input="camera"][accept="video/*"][capture="environment"]').count() === 1
  && await p.locator('[data-tv-input="gallery"][accept="video/*"]:not([capture])').count() === 1);
ok("phone: 'Fill trial report' locked before the upload", await p.locator("[data-tv-continue]").isDisabled() && await p.locator("[data-tv-locked]").isVisible());
ok("phone: no sideways scroll (gate)", await noSideScroll());
if (process.env.SHOTS_DIR) await p.screenshot({ path: `${process.env.SHOTS_DIR}/trial-video-gate-390.png` }).catch(() => {});

// Drive not connected
await p.evaluate(() => { window.__tv.mode = "off"; });
await p.locator('[data-tv-input="gallery"]').setInputFiles(VIDEO);
await p.locator('[data-tv-error="not_connected"]').waitFor({ timeout: 8000 }).catch(() => {});
ok("not connected: clear message to ask Admin (mihir.shantaz@gmail.com)", /Ask Admin to connect Google Drive \(mihir\.shantaz@gmail\.com\) in Settings/.test(await p.locator('[data-tv-error="not_connected"]').innerText().catch(() => "")));
ok("not connected: nothing uploaded, still locked", await p.evaluate(() => window.__tv.puts) === 0 && await p.locator("[data-tv-continue]").isDisabled());

// Upload (camera input), with one dropped piece on weak Wi-Fi
await p.evaluate(() => { window.__tv.mode = "on"; window.__tv.calls = []; });
await p.locator('[data-tv-input="camera"]').setInputFiles(VIDEO);
let sawPct = -1;
for (let i = 0; i < 40 && sawPct < 0; i++) { const v = await p.locator("[data-tv-progress]").getAttribute("data-tv-progress").catch(() => null); if (v != null && Number(v) > 0) sawPct = Number(v); else await p.waitForTimeout(50); }
ok("upload: progress % shows while sending", sawPct > 0 && sawPct < 100, String(sawPct));
await p.locator("[data-tv-done]").waitFor({ timeout: 15000 }).catch(() => {});
const tv = await p.evaluate(() => ({ calls: window.__tv.calls, puts: window.__tv.puts }));
const start = tv.calls.find((c) => c.action === "start");
ok("upload: Drive file name '<BOM> <serial> <YYYY-MM-DD>.mp4'", !!start && start.name === `M-10 ${sn1} ${today}.mp4` && start.mimeType === "video/mp4" && start.size === VIDEO.buffer.length, start && start.name);
ok("upload: dropped piece retried after asking Drive how much it holds (3 PUTs for 2 pieces)", tv.puts === 3 && tv.calls.some((c) => c.action === "status"), String(tv.puts));
ok("upload: shared + done → 'Trial video saved in Google Drive' with Open video", await p.locator("[data-tv-done]").isVisible() && await p.locator("[data-tv-open]").first().getAttribute("href") === "https://drive.google.com/file/d/1TrialVideoFileId0123456789/view?usp=drivesdk");
const saved = await p.evaluate((id) => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === id), id1);
ok("upload: link saved on the machine right away", !!(saved && saved.trialVideo && saved.trialVideo.fileId === "FILE123" && saved.trialVideo.name === `M-10 ${sn1} ${today}.mp4` && saved.trialVideo.uploadedAt));
const aud = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_audit") || "[]"));
ok("upload: audit trial_video_uploaded", aud.some((a) => a.type === "trial_video_uploaded" && a.serialNo === sn1));
ok("upload: 'Fill trial report' unlocked; Admin also sees Replace video", !(await p.locator("[data-tv-continue]").isDisabled()) && await p.getByRole("button", { name: /Replace video/ }).count() === 1);
ok("phone: no sideways scroll (after upload)", await noSideScroll());
if (process.env.SHOTS_DIR) await p.screenshot({ path: `${process.env.SHOTS_DIR}/trial-video-done-390.png` }).catch(() => {});

// Fill the report → preview shows the QR → confirm saves the certificate with the video
await p.locator("[data-tv-continue]").click(); await settle(p, 500);
ok("phone: the form opens after the video (step bar)", await p.locator("[data-tc-step-title]").count() === 1 && await p.locator("[data-tv-gate]").count() === 0);
await p.locator('[data-tc-step-dot="sign"]').click(); await settle(p, 300);
await p.locator('input[placeholder="Name (required)"]').fill("Video Worker");
await p.getByRole("button", { name: /Draw signature/ }).first().click(); await settle(p, 200);
const c = p.locator(".tc-form canvas").last(); await c.scrollIntoViewIfNeeded(); const bb = await c.boundingBox();
await p.mouse.move(bb.x + 20, bb.y + bb.height * 0.7); await p.mouse.down();
for (let i = 1; i <= 12; i++) await p.mouse.move(bb.x + 20 + i * (bb.width - 40) / 12, bb.y + bb.height * (i % 2 ? 0.3 : 0.7));
await p.mouse.up();
await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 300);
await p.locator("[data-tc-next]").click(); await settle(p, 600);
const qr = p.locator("[data-tc-video-qr]");
ok("preview: QR code with 'Scan to watch the trial video'", await qr.count() === 1 && /Scan to watch the trial video/.test(await qr.innerText()) && await qr.locator("svg path").count() === 1);
ok("preview: QR encodes the Drive link", await qr.getAttribute("data-tc-video-qr") === "https://drive.google.com/file/d/1TrialVideoFileId0123456789/view?usp=drivesdk");
const order = await p.evaluate(() => { const s = document.querySelector(".tc-sigs"), q = document.querySelector("[data-tc-video-qr]"); return !!(s && q && (s.compareDocumentPosition(q) & Node.DOCUMENT_POSITION_FOLLOWING)); });
ok("preview: QR sits below the signatures", order);
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 1200);
const after = await p.evaluate((id) => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === id), id1);
ok("confirm: certificate saved WITH trialVideo", !!(after && after.trialCertificate && after.trialCertificate.trialByName === "Video Worker" && after.trialCertificate.trialVideo && after.trialCertificate.trialVideo.fileId === "FILE123"));

// ═══ 1366 laptop ═══
await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 700);
ok("laptop: the other Trial machine's Finish Trial → Ready", await openFinish(0));
await settle(p, 700);
const sn2 = /SN-107/.test(await p.locator(".tc-form header").innerText().catch(() => "")) ? "SN-107" : "SN-106";
ok("laptop: opens on the video gate (a different machine)", sn2 !== sn1 && await p.locator('[data-tv-gate="todo"]').count() === 1 && await p.locator("[data-tv-continue]").isDisabled());
ok("laptop: no certificate tables before the video", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 0);
await p.evaluate(() => { window.__tv.calls = []; window.__tv.puts = 0; window.__tv.dropPut = -1; });
await p.locator('[data-tv-input="gallery"]').setInputFiles({ ...VIDEO, name: "clip.MOV", mimeType: "video/quicktime" });
await p.locator("[data-tv-done]").waitFor({ timeout: 15000 }).catch(() => {});
const s2 = await p.evaluate(() => window.__tv.calls.find((c) => c.action === "start"));
ok("laptop: real extension kept (.mov)", !!s2 && s2.name === `M-10 ${sn2} ${today}.mov`, s2 && s2.name);
await p.locator("[data-tv-continue]").click(); await settle(p, 500);
ok("laptop: the desktop form (tables) opens after the video", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 1);
if (process.env.SHOTS_DIR) await p.screenshot({ path: `${process.env.SHOTS_DIR}/trial-video-form-1366.png` }).catch(() => {});
await p.getByRole("button", { name: "Cancel" }).last().click(); await settle(p, 500);
ok("laptop: Cancel closes; the uploaded link stays on the machine", await p.locator(".tc-form").count() === 0
  && await p.evaluate((sn) => !!JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.serialNo === sn && m.trialVideo && m.trialVideo.fileId === "FILE123"), sn2));

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);

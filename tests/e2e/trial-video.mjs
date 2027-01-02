// Trial video of the Trial Certificate (owner 2026-12-14 17:56, approved 17:58). LOCAL TEST DATA ONLY.
// 2027-01-02 (owner 13:36 "पहले ट्रायल रिपोर्ट भरेगा उसके बाद वो वीडियो अपलोड करेगा, देन सर्टिफिकेट जनरेट होगा"): NEW ORDER —
// Finish Trial → Ready opens the REPORT; "Preview Certificate" goes to the video step (same rules below); after it, the
// certificate preview + Confirm. Every video rule is checked unchanged.
// Google Drive is MOCKED through the test seam window.__erpTrialVideo (same shape as supabase.functions.invoke
// + one PUT per piece) — no network. Checks, at 390 (phone) and 1366 (laptop):
//  - Finish Trial → Ready opens on "Upload trial video" (camera input accept="video/*" capture="environment"),
//    "Fill trial report" locked, no certificate fields yet;
//  - NEVER BLOCK THE FACTORY: Drive not connected (at open or at start) or the server down → amber
//    "Trial video skipped — …", "Fill trial report" enabled, certificate saved with trialVideo { skipped, reason },
//    audit trial_video_skipped; "Check again" after Drive is connected → the video is required again;
//  - upload: name "<BOM> <serial> <YYYY-MM-DD>.mp4", progress %, a dropped piece is retried from Drive's byte
//    count, link saved on the machine + audit trial_video_uploaded, "Fill trial report" unlocks;
//  - the preview shows the QR at the top-right of the details (owner 2026-12-21 18:18) with "Scan to watch the trial video";
//  - Confirm saves the certificate WITH trialVideo; Admin sees "Replace video"; no sideways scroll, no page errors.
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const addTrialMachines = () => {
  const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  for (const [id, sn] of [[6, "SN-106"], [7, "SN-107"], [8, "SN-108"]]) {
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
      if (st.mode === "down") throw new TypeError("Failed to fetch");
      if (body.action === "probe") return { data: { connected: st.mode !== "off" }, error: null };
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
const sn1 = (which.match(/SN-10[678]/) || ["SN-106"])[0];
const id1 = Number(sn1.slice(-1));
ok("phone: Finish Trial → Ready opens the certificate popup", opened && await p.getByText("Machine Trial Certificate").count() >= 1);
ok("phone: step 1 is the REPORT (owner 13:36), not the video", await p.locator("[data-tc-step-title]").count() === 1 && await p.locator("[data-tv-gate]").count() === 0);
const drawSig = async () => {
  await p.getByRole("button", { name: /Draw signature/ }).first().click(); await settle(p, 200);
  const cv = p.locator(".tc-form canvas").last(); await cv.scrollIntoViewIfNeeded(); const bx = await cv.boundingBox();
  await p.mouse.move(bx.x + 20, bx.y + bx.height * 0.7); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(bx.x + 20 + i * (bx.width - 40) / 12, bx.y + bx.height * (i % 2 ? 0.3 : 0.7));
  await p.mouse.up();
  await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 300);
};
await p.locator('[data-tc-step-dot="sign"]').click(); await settle(p, 300);
await p.locator('input[placeholder="Name (required)"]').fill("Video Worker");
await drawSig();
await p.locator("[data-tc-next]").click(); await settle(p, 600);
ok("phone: Preview Certificate → the video step comes next (step 2 of 3)", await p.locator('[data-tv-gate="todo"]').count() === 1 && /Step 2 of 3/i.test(await p.locator("[data-tv-gate]").innerText()) && await p.locator("[data-tc-step-title]").count() === 0);
ok("phone: ← Back to report is there", await p.locator("[data-tv-back]").count() === 1);
const up = p.locator("[data-tv-upload]");
const upBox = await up.boundingBox();
ok("phone: big 'Upload trial video' button, fully on screen", !!upBox && upBox.height >= 48 && upBox.x >= 0 && upBox.x + upBox.width <= 391 && /Upload trial video/.test(await up.innerText()), JSON.stringify(upBox));
ok("phone: camera input accept=video/* capture=environment; gallery input too", await p.locator('[data-tv-input="camera"][accept="video/*"][capture="environment"]').count() === 1
  && await p.locator('[data-tv-input="gallery"][accept="video/*"]:not([capture])').count() === 1);
ok("phone: 'Fill trial report' locked before the upload", await p.locator("[data-tv-continue]").isDisabled() && await p.locator("[data-tv-locked]").isVisible());
ok("phone: no sideways scroll (gate)", await noSideScroll());
if (process.env.SHOTS_DIR) await p.screenshot({ path: `${process.env.SHOTS_DIR}/trial-video-gate-390.png` }).catch(() => {});

ok("connected: Drive asked first (probe), video required", await p.evaluate(() => window.__tv.calls.some((c) => c.action === "probe")));

// Drive disconnected between the probe and the upload → skipped (amber), never blocked
await p.evaluate(() => { window.__tv.mode = "off"; });
await p.locator('[data-tv-input="gallery"]').setInputFiles(VIDEO);
await p.locator('[data-tv-skipped="not_connected"]').waitFor({ timeout: 8000 }).catch(() => {});
ok("not connected at start: amber 'Trial video skipped — Google Drive not connected (ask Admin to connect mihir.shantaz@gmail.com)'",
  (await p.locator('[data-tv-skipped="not_connected"]').innerText().catch(() => "")).includes("Trial video skipped — Google Drive not connected (ask Admin to connect mihir.shantaz@gmail.com)"));
ok("not connected: nothing uploaded, 'Fill trial report' NOT blocked", await p.evaluate(() => window.__tv.puts) === 0 && !(await p.locator("[data-tv-continue]").isDisabled()));
// Admin connects Drive → Check again → the video is required again
await p.evaluate(() => { window.__tv.mode = "on"; });
await p.locator("[data-tv-recheck]").click();
await p.locator('[data-tv-gate="todo"]').waitFor({ timeout: 8000 }).catch(() => {});
await settle(p, 300);
ok("Check again (Drive connected): upload required again, button locked", await p.locator('[data-tv-gate="todo"]').count() === 1 && await p.locator("[data-tv-continue]").isDisabled() && await p.locator("[data-tv-upload]").isEnabled());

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

// After the video → the certificate preview (QR) → confirm saves the certificate with the video
await p.locator("[data-tv-continue]").click(); await settle(p, 600);
ok("phone: after the video → the certificate preview (step 3)", await p.locator("[data-cert-confirm]").count() === 1 && await p.locator("[data-tv-gate]").count() === 0);
const qr = p.locator("[data-tc-video-qr]");
ok("preview: QR code with 'Scan to watch the trial video'", await qr.count() === 1 && /Scan to watch the trial video/.test(await qr.innerText()) && await qr.locator("svg path").count() === 1);
ok("preview: QR encodes the Drive link", await qr.getAttribute("data-tc-video-qr") === "https://drive.google.com/file/d/1TrialVideoFileId0123456789/view?usp=drivesdk");
const order = await p.evaluate(() => { const s = document.querySelector(".tc-sigs"), q = document.querySelector("[data-tc-video-qr]"), h = document.querySelector("[data-tc-headrow] .tc-head");
  if (!(s && q && h)) return { ok: false };
  const a = q.getBoundingClientRect(), b = h.getBoundingClientRect();
  const hit = [...h.querySelectorAll(".tc-field")].some((f) => { const r = f.getBoundingClientRect(); return !(r.right <= a.left || r.left >= a.right || r.bottom <= a.top || r.top >= a.bottom); });
  return { ok: !!(q.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING) && a.left >= b.right - 1 && a.top <= b.top + 40 && !hit, a: [a.left, a.top, a.width], b: [b.right, b.top] }; });
ok("preview: QR sits top-right beside the details, overlapping nothing", order.ok, JSON.stringify(order));
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 1200);
const after = await p.evaluate((id) => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === id), id1);
ok("confirm: certificate saved WITH trialVideo", !!(after && after.trialCertificate && after.trialCertificate.trialByName === "Video Worker" && after.trialCertificate.trialVideo && after.trialCertificate.trialVideo.fileId === "FILE123"));

// ═══ 1366 laptop ═══
const signDesktop = async (name) => {
  await p.locator('input[placeholder="Name (required)"]').fill(name);
  await p.getByRole("button", { name: /Draw signature/ }).first().click(); await settle(p, 200);
  const cv = p.locator(".tc-form canvas").last(); await cv.scrollIntoViewIfNeeded(); const bx = await cv.boundingBox();
  await p.mouse.move(bx.x + 20, bx.y + bx.height * 0.7); await p.mouse.down();
  for (let i = 1; i <= 12; i++) await p.mouse.move(bx.x + 20 + i * (bx.width - 40) / 12, bx.y + bx.height * (i % 2 ? 0.3 : 0.7));
  await p.mouse.up();
  await p.getByRole("button", { name: "Save Signature" }).last().click(); await settle(p, 300);
};
const snOf = async () => ((await p.locator(".tc-form header").innerText().catch(() => "")).match(/SN-10[678]/) || [""])[0];
await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 700);

// Drive NOT connected when the step opens → skipped at once, certificate filled and saved with the skip
await p.evaluate(() => { window.__tv.mode = "off"; window.__tv.calls = []; window.__tv.puts = 0; });
ok("laptop: Finish Trial → Ready (Drive not connected)", await openFinish(0));
await settle(p, 500);
ok("laptop: the report (tables) opens first", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 1 && await p.locator("[data-tv-gate]").count() === 0);
await signDesktop("Skip Worker");
await p.getByRole("button", { name: "Preview Certificate →" }).click(); await settle(p, 500);
await p.locator('[data-tv-skipped="not_connected"]').waitFor({ timeout: 8000 }).catch(() => {});
const snSkip = await snOf();
ok("laptop, not connected: amber skip shown at once, no upload button, Fill trial report enabled",
  await p.locator('[data-tv-gate="skipped"]').count() === 1 && await p.locator("[data-tv-upload]").count() === 0 && !(await p.locator("[data-tv-continue]").isDisabled()));
// review L1 of #788: the report (name typed) is not lost by Cancel / ✕ on the video step — Discard asks first
await p.locator("[data-tv-footer]").getByRole("button", { name: "Cancel" }).click(); await settle(p, 300);
ok("laptop, video step: Cancel with a typed report asks 'Discard trial report?' (report not lost)", await p.locator("[data-tc-discard-ask]").count() === 1);
await p.locator("[data-tc-keep-editing]").click(); await settle(p, 300);
await p.locator('.tc-form header button[aria-label="Close"]').click(); await settle(p, 300);
ok("laptop, video step: ✕ asks too; Keep editing stays on the video step", await p.locator("[data-tc-discard-ask]").count() === 1);
await p.locator("[data-tc-keep-editing]").click(); await settle(p, 300);
ok("laptop, video step: after Keep editing, still on the video step with the report kept", await p.locator('[data-tv-gate="skipped"]').count() === 1);
await p.locator("[data-tv-continue]").click(); await settle(p, 500);
ok("laptop, not connected: the preview opens with the amber skip banner", await p.locator("[data-cert-confirm]").count() === 1
  && /Trial video skipped — Google Drive not connected/.test(await p.locator("[data-tv-skip-banner]").innerText().catch(() => "")));
ok("laptop, not connected: no QR on the preview", await p.locator("[data-tc-video-qr]").count() === 0);
await p.locator("[data-cert-confirm]").check(); await p.locator("[data-cert-submit]").click(); await settle(p, 1200);
const mSkip = await p.evaluate((sn) => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.serialNo === sn), snSkip);
const tvs = mSkip && mSkip.trialCertificate && mSkip.trialCertificate.trialVideo;
ok("laptop, not connected: certificate saved with trialVideo { skipped: true, reason: not_connected }", !!(tvs && tvs.skipped === true && tvs.reason === "not_connected" && tvs.skippedAt && mSkip.trialCertificate.trialByName === "Skip Worker"), JSON.stringify(tvs));
ok("laptop, not connected: audit trial_video_skipped", (await p.evaluate(() => JSON.parse(localStorage.getItem("erp_audit") || "[]"))).some((a) => a.type === "trial_video_skipped" && a.serialNo === snSkip));
ok("laptop, not connected: nothing sent to Drive", await p.evaluate(() => window.__tv.puts) === 0);

// Server down / not deployed → skipped (unreachable); then Drive back → Check again → upload required + works
await p.evaluate(() => { window.__tv.mode = "down"; window.__tv.calls = []; window.__tv.puts = 0; window.__tv.dropPut = -1; });
ok("laptop: last Trial machine's Finish Trial → Ready (server down)", await openFinish(0));
await settle(p, 500);
await p.getByRole("button", { name: "Preview Certificate →" }).click(); await settle(p, 500);
await p.locator('[data-tv-skipped="unreachable"]').waitFor({ timeout: 8000 }).catch(() => {});
const sn2 = await snOf();
ok("laptop, server down: amber 'not reachable' skip, Fill trial report enabled", sn2 !== snSkip && sn2 !== sn1
  && /Trial video skipped — the video upload service is not reachable/.test(await p.locator('[data-tv-skipped="unreachable"]').innerText().catch(() => "")) && !(await p.locator("[data-tv-continue]").isDisabled()));
await p.evaluate(() => { window.__tv.mode = "on"; });
await p.locator("[data-tv-recheck]").click();
await p.locator('[data-tv-gate="todo"]').waitFor({ timeout: 8000 }).catch(() => {});
ok("laptop: server back → video required again", await p.locator("[data-tv-continue]").isDisabled() && await p.locator("[data-tv-upload]").isVisible());
ok("laptop: the video step shows no certificate tables", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 0);
await p.locator('[data-tv-input="gallery"]').setInputFiles({ ...VIDEO, name: "clip.MOV", mimeType: "video/quicktime" });
await p.locator("[data-tv-done]").waitFor({ timeout: 15000 }).catch(() => {});
const s2 = await p.evaluate(() => window.__tv.calls.find((c) => c.action === "start"));
ok("laptop: real extension kept (.mov)", !!s2 && s2.name === `M-10 ${sn2} ${today}.mov`, s2 && s2.name);
await p.locator("[data-tv-continue]").click(); await settle(p, 500);
ok("laptop: after the video → the preview, no skip banner", await p.locator("[data-cert-confirm]").count() === 1 && await p.locator("[data-tv-skip-banner]").count() === 0);
await p.getByRole("button", { name: /Back to Edit/ }).click(); await settle(p, 400);
ok("laptop: Back to Edit → the report; Preview again skips the video step (already saved)", await p.getByText("Parameter Set Value — Khakhra Mode").count() === 1);
await p.getByRole("button", { name: "Preview Certificate →" }).click(); await settle(p, 400);
ok("laptop: straight to the preview the second time", await p.locator("[data-cert-confirm]").count() === 1 && await p.locator("[data-tv-gate]").count() === 0);
if (process.env.SHOTS_DIR) await p.screenshot({ path: `${process.env.SHOTS_DIR}/trial-video-form-1366.png` }).catch(() => {});
await p.getByRole("button", { name: /Back to Edit/ }).click(); await settle(p, 400);
await p.getByRole("button", { name: "Cancel" }).last().click(); await settle(p, 500);
await p.locator("[data-tc-keep-editing], [data-tc-discard]").first().waitFor({ timeout: 1500 }).catch(() => {});
if (await p.locator("[data-tc-discard]").count()) { await p.locator("[data-tc-discard]").click(); await settle(p, 400); }
ok("laptop: Cancel closes; the uploaded link stays on the machine", await p.locator(".tc-form").count() === 0
  && await p.evaluate((sn) => !!JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.serialNo === sn && m.trialVideo && m.trialVideo.fileId === "FILE123"), sn2));

ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);

// Replace a wrong trial video (owner 2026-12-21 15:09). LOCAL TEST DATA ONLY; Google Drive MOCKED through the
// test seam window.__erpTrialVideo (no network). At 390 (phone) and 1366 (laptop):
//  - Trial user (Finish & Transfer): Finish Trial → Ready → upload video A → "Replace video" asks INSIDE the page
//    (no browser dialog) → "Keep this video" keeps A → "Yes, replace" → upload B → B shows, A gone from the UI,
//    machine record: current B + A under superseded (kept, not deleted); audit trial_video_replaced with both names;
//  - Ready machine: Trial user sees "Open video" but NO Replace; Admin: Replace needs a reason (box turns red),
//    then the certificate QR points to the NEW link and the old link is nowhere on the page;
//  - Production Head (no Finish & Transfer): no Replace anywhere;
//  - buttons ≥ 44 px, text ≥ 12 px, no sideways scroll, no browser dialog, no page errors.
import fs from "fs";
import { launch, login, gotoMachineTracker, makeOk, settle } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const seedSrc = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/)[0].replace("const seed = ", "").replace(/;\s*$/, "");
const URL_R0 = "https://drive.google.com/file/d/1ReadyOldVideo00000000000000/view?usp=drivesdk";
const addMachines = (URL_R0) => {
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  const us = JSON.parse(localStorage.getItem("erp_users") || "[]");
  us.push({ id: "u_trial", username: "trialop", password: pw("trial123"), fullName: "Tarun (Trial)", role: "Production", status: "active", departments: ["Trial"] });
  localStorage.setItem("erp_users", JSON.stringify(us));
  const ms = JSON.parse(localStorage.getItem("erp_machines") || "[]");
  const ago = (min) => new Date(Date.now() - min * 60e3).toISOString();
  for (const [id, sn] of [[6, "SN-206"], [7, "SN-207"]]) {
    ms.push({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: "Trial", status: "active", currentDepartment: "Trial",
      departmentEnteredAt: ago(20), createdDate: "27 Oct 2026", history: [] });
  }
  const old = { fileId: "READY_OLD", url: URL_R0, name: "M-10 SN-209 2026-12-20.mp4", uploadedBy: "Tarun (Trial)", uploadedAt: ago(1500) };
  ms.push({ id: 9, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: "SN-209", stage: "Ready", status: "completed", currentDepartment: "Ready",
    departmentEnteredAt: ago(1400), createdDate: "20 Dec 2026", history: [], trialVideo: old,
    trialCertificate: { trialByName: "Tarun", signedAt: ago(1450), trialVideo: old } });
  localStorage.setItem("erp_machines", JSON.stringify(ms));
};
// Fake Drive: every finished upload gets its own file id + link.
const fakeDrive = () => {
  // n survives page reloads (sign-in switches), so every upload of the run gets a new file id
  const st = { held: 0, total: 0, n: Number(localStorage.getItem("__tv_n") || 0), calls: [], dialogs: 0 };
  window.__tv = st;
  window.confirm = () => { st.dialogs++; return true; };
  window.__erpTrialVideo = {
    sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 30))),
    invoke: async (name, { body }) => {
      st.calls.push({ name, ...body });
      await new Promise((r) => setTimeout(r, 30));
      if (body.action === "probe") return { data: { connected: true }, error: null };
      if (body.action === "start") { st.held = 0; st.total = body.size; st.n++; localStorage.setItem("__tv_n", String(st.n)); return { data: { sessionUrl: `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&upload_id=S${st.n}` }, error: null }; }
      if (body.action === "status") return { data: st.held >= st.total ? { done: true, fileId: `FILE${st.n}` } : { received: st.held }, error: null };
      if (body.action === "finish") {
        const start = st.calls.filter((c) => c.action === "start").pop();
        return { data: { fileId: body.fileId, url: `https://drive.google.com/file/d/1Video${st.n}Abcdefghijklmnopqrstu/view?usp=drivesdk`, name: start.name.replace(/\.(\w+)$/, ` v${st.n}.$1`) }, error: null };
      }
      return { data: null, error: { message: "unknown" } };
    },
    put: async (url, piece, headers, onProgress) => {
      const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(headers["Content-Range"]);
      const z = Number(m[2]) + 1;
      onProgress(z - Number(m[1]));
      st.held = z;
      return z >= st.total ? { status: 200, range: "", text: JSON.stringify({ id: `FILE${st.n}` }) } : { status: 308, range: "", text: "" };
    },
  };
};
const urlOf = (n) => `https://drive.google.com/file/d/1Video${n}Abcdefghijklmnopqrstu/view?usp=drivesdk`;

const { ok, done } = makeOk();
const { b, p, errs } = await launch(`(${seedSrc})(); (${addMachines.toString()})(${JSON.stringify(URL_R0)});`, { width: 1366, height: 900 });
await p.context().addInitScript(fakeDrive);
await p.reload({ waitUntil: "networkidle" }); await settle(p, 600);
const hideBanner = () => p.addStyleTag({ content: ".fixed.bottom-0.inset-x-0.z-\\[200\\]{display:none!important}" });
await hideBanner();

const VIDEO = (name) => ({ name, mimeType: "video/mp4", buffer: Buffer.alloc(1024 * 1024, 7) });
const noSideScroll = () => p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
const machine = (id) => p.evaluate((id) => JSON.parse(localStorage.getItem("erp_machines")).find((m) => m.id === id), id);
const audits = () => p.evaluate(() => JSON.parse(localStorage.getItem("erp_audit") || "[]"));
const signOut = async () => {
  await p.evaluate(() => { localStorage.removeItem("erp_session"); sessionStorage.clear(); });
  await p.reload({ waitUntil: "networkidle" }); await settle(p, 600); await hideBanner();
  if (await p.locator("#login-username").count() === 0) {
    const btn = p.getByRole("button", { name: /Sign out|Logout|Log out/i }).first();
    if (await btn.count()) { await btn.click().catch(() => {}); await settle(p, 600); }
  }
};
const as = async (u, pass) => { await signOut(); await p.locator("#login-username").waitFor({ timeout: 8000 }); await login(p, u, pass); await gotoMachineTracker(p); };
const minSize = async (sel) => p.evaluate((sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetParent).map((e) => {
  const r = e.getBoundingClientRect(); return { h: r.height, fs: parseFloat(getComputedStyle(e).fontSize), right: r.right };
}), sel);
const openFinish = async (sn) => {
  // laptop board: title "Finish Trial → Ready"; staff "Your machines" cards: "Finish → Ready"
  const card = p.locator('button[title="Finish Trial → Ready"], button:has-text("Finish → Ready")');
  for (let i = 0; i < await card.count(); i++) {
    const btn = card.nth(i);
    try { await btn.scrollIntoViewIfNeeded({ timeout: 2000 }); await btn.click({ timeout: 3000 }); } catch { continue; }
    await settle(p, 600);
    const head = await p.locator(".tc-form header").innerText().catch(() => "");
    if (!sn || head.includes(sn)) return head;
    await p.keyboard.press("Escape"); await settle(p, 400);
  }
  return "";
};
const openReadyCert = async () => {
  const s = p.locator("[data-mt-search-input]");
  if (await s.count()) { await s.first().fill("SN-209"); await settle(p, 700); }
  const btn = p.locator('[data-act="records"]').first();
  try { await btn.scrollIntoViewIfNeeded({ timeout: 3000 }); await btn.click({ timeout: 3000 }); await settle(p, 700); return true; } catch { return false; }
};
const closeModal = async () => { await p.keyboard.press("Escape"); await settle(p, 500); };

for (const [W, H] of [[390, 844], [1366, 900]]) {
  const tag = `${W}: `;
  const sn = W === 390 ? "SN-206" : "SN-207";
  const id = W === 390 ? 6 : 7;
  await p.setViewportSize({ width: 1366, height: 900 });
  await as("trialop", "trial123");
  await p.setViewportSize({ width: W, height: H }); await settle(p, 700);

  // ── 1. upload video A ──
  let head = await openFinish(sn);
  if (!head) { await p.setViewportSize({ width: 1366, height: 900 }); await settle(p, 400); head = await openFinish(sn); await p.setViewportSize({ width: W, height: H }); await settle(p, 500); }
  // 2027-01-02 (owner 13:36): the report opens first; "Preview Certificate" goes to the video step.
  ok(tag + "Trial user: Finish Trial → Ready opens the REPORT first", head.includes(sn) && await p.locator("[data-tv-gate]").count() === 0, head.slice(0, 80));
  await p.getByRole("button", { name: /Preview Certificate/ }).first().click(); await settle(p, 600);
  ok(tag + "Preview Certificate → the video step", await p.locator('[data-tv-gate="todo"]').count() === 1);
  await p.locator('[data-tv-input="gallery"]').setInputFiles(VIDEO("wrong.mp4"));
  await p.locator("[data-tv-done]").waitFor({ timeout: 10000 }).catch(() => {});
  const nA = await p.evaluate(() => window.__tv.n);
  ok(tag + "video A saved and shown", await p.locator("[data-tv-done]").isVisible() && await p.locator("[data-tv-open]").first().getAttribute("href") === urlOf(nA));
  const nameA = (await machine(id)).trialVideo.name;

  // ── 2. Replace → confirm inside the page ──
  const rep = p.locator("[data-tv-replace]");
  ok(tag + "Trial user (upload gate) sees Replace video", await rep.count() === 1 && /Replace video/.test(await rep.innerText()));
  await rep.click(); await settle(p, 300);
  ok(tag + "confirm is inside the page, no browser dialog", await p.locator("[data-tv-replace-confirm]").isVisible() && await p.evaluate(() => window.__tv.dialogs) === 0
    && /old video will no longer be shown/.test(await p.locator("[data-tv-replace-confirm]").innerText()));
  ok(tag + "before Ready: no reason box", await p.locator("[data-tv-replace-reason]").count() === 0);
  const sizes = await minSize("[data-tv-replace-yes], [data-tv-replace-no]");
  ok(tag + "confirm buttons ≥44 px tall, text ≥12 px, on screen", sizes.length === 2 && sizes.every((s) => s.h >= 44 && s.fs >= 12 && s.right <= W + 1), JSON.stringify(sizes));
  if (process.env.SHOTS_DIR) await p.screenshot({ path: `${process.env.SHOTS_DIR}/tv-replace-confirm-${W}.png` }).catch(() => {});
  await p.locator("[data-tv-replace-no]").click(); await settle(p, 300);
  ok(tag + "Keep this video: nothing changes", await p.locator("[data-tv-replace-confirm]").count() === 0 && (await machine(id)).trialVideo.name === nameA && await p.evaluate(() => window.__tv.n) === nA);
  await p.locator("[data-tv-replace]").click(); await settle(p, 200);
  await p.locator("[data-tv-replace-yes]").click(); await settle(p, 300);
  ok(tag + "Yes, replace → record / choose the new video", await p.locator("[data-tv-replace-pick] [data-tv-upload]").isVisible() && await p.locator("[data-tv-replace-pick] [data-tv-gallery]").isVisible());
  const pickSizes = await minSize("[data-tv-replace-pick] button");
  ok(tag + "pick buttons ≥44 px", pickSizes.length >= 3 && pickSizes.every((s) => s.h >= 44 && s.fs >= 12), JSON.stringify(pickSizes));
  await p.locator("[data-tv-replace-pick] [data-tv-input=\"gallery\"]").setInputFiles(VIDEO("right.mp4"));
  await p.waitForFunction((n) => window.__tv.n > n, nA, { timeout: 10000 }).catch(() => {});
  await p.locator("[data-tv-done]").waitFor({ timeout: 10000 }).catch(() => {});
  await settle(p, 400);
  const nB = await p.evaluate(() => window.__tv.n);
  const m = await machine(id);
  const html = await p.locator(".tc-form").innerHTML();
  ok(tag + "the NEW video shows (name + Open video link)", nB === nA + 1 && await p.locator("[data-tv-open]").first().getAttribute("href") === urlOf(nB) && html.includes(m.trialVideo.name));
  ok(tag + "the old video is gone from the UI", !html.includes(urlOf(nA)) && !html.includes(nameA));
  ok(tag + "record: current = new, old kept under superseded (not deleted)", m.trialVideo.fileId === `FILE${nB}` && m.trialVideo.superseded?.[0]?.fileId === `FILE${nA}`
    && m.trialVideo.superseded[0].url === urlOf(nA) && !!m.trialVideo.superseded[0].supersededAt, JSON.stringify(m.trialVideo));
  const aud = (await audits()).find((a) => a.type === "trial_video_replaced" && a.serialNo === sn);
  ok(tag + "audit trial_video_replaced with old + new file names", !!aud && aud.details.previousName === nameA && aud.details.newName === m.trialVideo.name
    && aud.action.includes(nameA) && aud.action.includes(m.trialVideo.name), aud && aud.action);
  ok(tag + "Check certificate still open after the replace", !(await p.locator("[data-tv-continue]").isDisabled()));
  ok(tag + "no sideways scroll", await noSideScroll());
  if (process.env.SHOTS_DIR) await p.screenshot({ path: `${process.env.SHOTS_DIR}/tv-replace-done-${W}.png` }).catch(() => {});
  await p.getByRole("button", { name: "Cancel" }).last().click().catch(() => {}); await settle(p, 500);

  // ── 3. Ready machine: Trial user may open, not replace ──
  // A Trial login is department-scoped: a Ready machine is usually not on its board at all. Either way: no Replace.
  const readyOpen = await openReadyCert();
  ok(tag + "Ready + Trial user: NO Replace (" + (readyOpen ? "certificate opened, Open video only" : "Ready machine not on a Trial login's board") + ")",
    readyOpen ? (await p.locator("[data-tv-open]").count() >= 1 && await p.locator("[data-tv-replace]").count() === 0) : await p.locator("[data-tv-replace]").count() === 0);
  if (readyOpen) await closeModal();
}

// ── 4. Admin on the Ready machine: reason required; QR follows the new link ──
for (const [W, H] of [[390, 844], [1366, 900]]) {
  const tag = `${W} admin: `;
  await p.setViewportSize({ width: 1366, height: 900 });
  await as("admin", "admin123");
  await p.setViewportSize({ width: W, height: H }); await settle(p, 700);
  ok(tag + "Ready certificate opens", await openReadyCert());
  const before = (await machine(9)).trialVideo;
  ok(tag + "Admin sees Replace video on a Ready machine", await p.locator("[data-tv-replace]").count() === 1);
  await p.locator("[data-tv-replace]").click(); await settle(p, 300);
  ok(tag + "Ready: reason box shown", await p.locator("[data-tv-replace-reason]").isVisible());
  await p.locator("[data-tv-replace-yes]").click(); await settle(p, 300);
  ok(tag + "Ready: empty reason → box turns red, no upload", await p.locator("[data-tv-replace-reason].field-bad").count() === 1 && await p.locator("[data-tv-replace-reason-error]").isVisible()
    && await p.locator("[data-tv-replace-pick]").count() === 0);
  const rs = await minSize("[data-tv-replace-reason]");
  ok(tag + "reason box text ≥12 px", rs.length === 1 && rs[0].fs >= 12, JSON.stringify(rs));
  await p.locator("[data-tv-replace-reason]").fill("Wrong machine was filmed");
  await p.locator("[data-tv-replace-yes]").click(); await settle(p, 300);
  const n0 = await p.evaluate(() => window.__tv.n);
  await p.locator("[data-tv-replace-pick] [data-tv-input=\"camera\"]").setInputFiles(VIDEO("ready.mp4"));
  await p.waitForFunction((n) => window.__tv.n > n, n0, { timeout: 10000 }).catch(() => {});
  await p.waitForFunction((u) => { const q = document.querySelector("[data-tc-video-qr]"); return q && q.getAttribute("data-tc-video-qr") === u; }, urlOf(n0 + 1), { timeout: 10000 }).catch(() => {});
  const nN = await p.evaluate(() => window.__tv.n);
  const m9 = await machine(9);
  const page = await p.content();
  ok(tag + "QR on the certificate points to the NEW video", await p.locator("[data-tc-video-qr]").first().getAttribute("data-tc-video-qr") === urlOf(nN));
  ok(tag + "old link and name gone from the page", !page.includes(before.url) && !page.includes(before.name));
  ok(tag + "certificate + machine saved with the new link; old kept with the reason", m9.trialVideo.fileId === `FILE${nN}` && m9.trialCertificate.trialVideo.fileId === `FILE${nN}`
    && m9.trialVideo.superseded[0].fileId === before.fileId && m9.trialVideo.superseded[0].reason === "Wrong machine was filmed");
  ok(tag + "audit row with the reason", (await audits()).some((a) => a.type === "trial_video_replaced" && a.serialNo === "SN-209" && a.details.reason === "Wrong machine was filmed" && a.details.previousName === before.name));
  ok(tag + "no sideways scroll", await noSideScroll());
  if (process.env.SHOTS_DIR) await p.screenshot({ path: `${process.env.SHOTS_DIR}/tv-replace-ready-${W}.png` }).catch(() => {});
  await closeModal();
}

// ── 5. Production Head (no Finish & Transfer): never Replace ──
for (const [W, H] of [[390, 844], [1366, 900]]) {
  const tag = `${W} head: `;
  await p.setViewportSize({ width: 1366, height: 900 });
  await as("head", "head123");
  await p.setViewportSize({ width: W, height: H }); await settle(p, 700);
  const opened = await openReadyCert();
  ok(tag + "staff without permission: no Replace video", opened ? (await p.locator("[data-tv-open]").count() >= 1 && await p.locator("[data-tv-replace]").count() === 0)
    : await p.locator("[data-tv-replace]").count() === 0);
  if (opened) await closeModal();
}

ok("no browser confirm dialog used", await p.evaluate(() => window.__tv.dialogs) === 0);
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);

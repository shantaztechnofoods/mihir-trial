// tests/e2e/mt-reason-chips.mjs — quick reason chips + 🎤 (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-18 11:04 IST: "ये 4 काम आपको शुरू तो करना है" — workers need not type English: Release ON HOLD,
// the late Finish delay reason, Work completed and Report Issue get ready chips (like Hold) and the speak-to-write mic.
// For each of the four boxes, at 390 / 1366 / 1920, as admin (Super Admin) and staff (Mechanical):
//   * the chips are visible and >= 44 px tall on a phone; text >= 12 px;
//   * with no text and no chip, the EXISTING error still shows (Release / Report Issue: the red message box;
//     late Finish / Work completed: the box turns red + shakes, `.field-bad`) and nothing is saved;
//   * tapping a chip fills the box with exactly the chip text, the sheet confirms, and the SAVED reason equals the chip;
//   * the 🎤 is present in that box.
// Fails on the old code: no [data-reason-chip] existed, and the Release box had no 🎤.
import { launch, login, makeOk, settle, ls, revealInMore } from "./lib/helpers.mjs";

const { ok, done } = makeOk();
// Retries until the Machine Tracker page is really open (right after login the nav can still be loading on a busy machine).
const gotoMachineTracker = async (p) => {
  for (let i = 0; i < 6; i++) {
    await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); });
    await settle(p, 1500);
    if (await p.locator("[data-mt-mid], [data-staff-dashboard]").first().waitFor({ state: "attached", timeout: 5000 }).then(() => true).catch(() => false)) return true;
  }
  return false;
};

// 1: Mechanical, 30 h in against a 60 min target (late → delay reason), one open work job (Work completed), Report Issue.
// 2: Mechanical, ON HOLD (Release).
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
  const m = (id, sn, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: "Mechanical", status: "active", currentDepartment: "Mechanical", departmentEnteredAt: h(3), createdDate: "10 Dec 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "SN-301", { departmentEnteredAt: h(30), deptDurations: { Mechanical: { minutes: 60 } } }),
    m(2, "SN-302", { holdActive: true, holdReason: "Material not arrived", holdBy: "super_admin_001", holdAt: h(1) }),
  ]));
  localStorage.setItem("erp_handovers", "[]");
  localStorage.setItem("erp_pending_handover_items", JSON.stringify([
    { id: 1, machineId: 1, description: "Fit the side cover", assignedDepartment: "Mechanical", raisedInDepartment: "Mechanical", kind: "owed", status: "open", raisedAt: h(2), receivedQty: 0, receipts: [] },
  ]));
  localStorage.setItem("erp_items", "{}");
  localStorage.setItem("erp_checklist_responses", "[]"); localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
};

const RELEASE = ["Material arrived", "Part replaced", "Power back", "Worker back", "QC done"];
const LATE = ["Parts missing", "Worker on leave", "Other machine first", "Took longer than planned", "Part defective", "No power"];
const WORK = ["Fitted and tested", "Part replaced", "Wiring fixed", "Adjusted and tested", "Welding done"];
const ISSUE = ["Part missing", "Part defective", "Wrong fitting", "Noise or vibration", "Wiring fault", "Leak"];

// Chips of one row: labels, min height, min font size, every chip inside the viewport.
const chipFacts = (p, kind) => p.locator(`[data-reason-chips="${kind}"] [data-reason-chip]`).evaluateAll((els) => els.map((e) => {
  const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
  return { t: e.textContent.trim(), h: r.height, fs: parseFloat(cs.fontSize), inView: r.left >= -1 && r.right <= innerWidth + 1 && r.width > 0, pressed: e.getAttribute("aria-pressed") };
}));
const checkChips = async (tag, p, kind, want, phone) => {
  const f = await chipFacts(p, kind);
  ok(tag + `${kind}: the ${want.length} chips are visible`, f.map((x) => x.t).join("|") === want.join("|") && f.every((x) => x.inView), JSON.stringify(f.map((x) => x.t)));
  ok(tag + `${kind}: chip text >= 12 px${phone ? ", taps >= 44 px" : ""}`, f.every((x) => x.fs >= 12 && (!phone || x.h >= 44)), JSON.stringify(f.map((x) => [x.t, Math.round(x.h), x.fs])));
};
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
// flagField adds .field-bad for 2.6 s: watch for it from the moment of the tap.
const watchBad = (p, sel) => p.evaluate((sel) => { window.__bad = false; const el = document.querySelector(sel); if (!el) return false;
  const mo = new MutationObserver(() => { if (el.classList.contains("field-bad")) { window.__bad = true; mo.disconnect(); } }); mo.observe(el, { attributes: true, attributeFilter: ["class"] }); return true; }, sel);
const sawBad = async (p) => { await p.waitForTimeout(400); return p.evaluate(() => window.__bad === true); };

for (const [W, H] of [[390, 844], [1366, 900], [1920, 1080]]) {
  for (const [user, pass] of [["admin", "admin123"], ["mech", "mech123"]]) {
    const tag = `[${W} ${user}] `; const staff = user === "mech"; const phone = W < 768;
    const { b, p, errs } = await launch(seed, { width: 1200, height: 1000 });
    await login(p, user, pass); ok(tag + "Machine Tracker opens", await gotoMachineTracker(p));
    await p.setViewportSize({ width: W, height: H }); await settle(p, 900);
    const mach = async (id) => (await ls(p, "erp_machines")).find((x) => x.id === id);
    const card = (id) => p.locator(`[data-mt-mid="${id}"]`).first();

    // ── 1. Release ON HOLD (machine 2) ──
    const relBtn = staff ? p.locator('[data-staff-release-hold="2"]').first() : p.locator('[data-card-release-hold="2"]').first();
    // the card list can still be rendering after the resize on a busy machine (as in mt-card-guards-3): wait for it
    await relBtn.waitFor({ state: "attached", timeout: 20000 }).catch(() => {});
    ok(tag + "release: the held machine's Release button is on the screen", await relBtn.count() === 1, await p.evaluate(() => `url=${location.hash} h=${(document.querySelector(".page-header") || {}).innerText?.slice(0, 40)} cards=${document.querySelectorAll("[data-mt-mid]").length} rel=${document.querySelectorAll("[data-card-release-hold],[data-staff-release-hold]").length}`).catch(() => ""));
    await relBtn.scrollIntoViewIfNeeded().catch(() => {}); await relBtn.click({ timeout: 15000 }); await settle(p, 500);
    const hold = p.locator("[data-hold-modal]");
    ok(tag + "release: the Release ON HOLD sheet opens", /Release ON HOLD/.test(await hold.innerText().catch(() => "")));
    await checkChips(tag, p, "release", RELEASE, phone);
    ok(tag + "release: the Hold sheet's own chips stay off in release mode", await hold.locator("[data-hold-chip]").count() === 0);
    ok(tag + "release: the 🎤 is inside the reason box", await hold.locator("[data-voice-recorder='Release reason'] [data-voice-record]").count() === 1 && await hold.locator("[data-voice-recorder='Release reason'] textarea[data-hold-reason]").count() === 1);
    await hold.locator("[data-hold-confirm]").click(); await p.waitForTimeout(400);
    const relErr = await hold.evaluate((el) => { const d = [...el.querySelectorAll("div")].find((x) => /Write why the hold is being released/.test(x.textContent) && x.children.length === 0); return d ? getComputedStyle(d).borderColor : ""; });
    ok(tag + "release: no text + no chip → the existing red message box, still on hold", /239, 68, 68/.test(relErr) && (await mach(2)).holdActive === true, relErr);
    await hold.locator('[data-reason-chip="Material arrived"]').click(); await p.waitForTimeout(150);
    ok(tag + "release: tapping a chip fills the reason with the chip text; error clears", (await hold.locator("[data-hold-reason]").inputValue()) === "Material arrived" && (await hold.locator('[data-reason-chip="Material arrived"]').getAttribute("aria-pressed")) === "true" && !/Write why the hold/.test(await hold.innerText()));
    if (phone) ok(tag + "release: no sideways scroll with the sheet open", await noSideScroll(p));
    if (process.env.SHOT_DIR) await p.screenshot({ path: `${process.env.SHOT_DIR}/reason-chips-release-${W}-${user}.png` });
    await hold.locator("[data-hold-confirm]").click(); await settle(p, 900);
    const m2 = await mach(2);
    ok(tag + "release: confirmed; the saved release reason equals the chip text", m2.holdActive === false && (m2.history || []).some((e) => /Released from ON HOLD by .*: Material arrived$/.test(e.note || "")), JSON.stringify((m2.history || []).map((e) => e.note)));
    const aud = ((await ls(p, "erp_audit")) || []).find((a) => a.type === "machine_hold_released");
    ok(tag + "release: the audit row carries the chip text", aud && aud.details && aud.details.reason === "Material arrived", JSON.stringify(aud && aud.details));

    // ── 2. Report Issue (machine 1) ──
    const issueBtn = staff ? p.locator('[data-staff-issue="1"]').first() : card(1).locator("button", { hasText: /^Report Issue$/ }).first();
    await (staff ? issueBtn : await revealInMore(p, issueBtn)).scrollIntoViewIfNeeded().catch(() => {}); await issueBtn.click(); await settle(p, 500);
    const raise = p.locator(".modal-backdrop", { has: p.locator("#mt-raise-title") });
    ok(tag + "issue: the Report an issue popup opens", await raise.count() === 1);
    await checkChips(tag, p, "issue", ISSUE, phone);
    ok(tag + "issue: the 🎤 is inside the box (one mic only)", await raise.locator("[data-voice-recorder='Report Issue'] [data-voice-record]").count() === 1 && await raise.locator("[data-voice-record]").count() === 1);
    await raise.locator("#raise-dept").selectOption("Electrical");
    await raise.locator("[data-raise-send]").click(); await p.waitForTimeout(400);
    const issErr = await raise.evaluate((el) => { const d = [...el.querySelectorAll("div")].find((x) => x.textContent.trim() === "Describe the issue."); return d ? getComputedStyle(d).borderColor : ""; });
    ok(tag + "issue: no text + no chip → the existing red 'Describe the issue.' box, nothing saved", /239, 68, 68/.test(issErr) && ((await ls(p, "erp_pending_handover_items")) || []).length === 1, issErr);
    await raise.locator('[data-reason-chip="Part missing"]').click(); await p.waitForTimeout(150);
    ok(tag + "issue: tapping a chip fills 'What is wrong' with the chip text; the red box clears", (await raise.locator("#raise-desc").inputValue()) === "Part missing" && !/Describe the issue\./.test(await raise.innerText()));
    if (phone) ok(tag + "issue: no sideways scroll with the popup open", await noSideScroll(p));
    if (process.env.SHOT_DIR) await p.screenshot({ path: `${process.env.SHOT_DIR}/reason-chips-issue-${W}-${user}.png` });
    await raise.locator("[data-raise-send]").click(); await settle(p, 900);
    const issue = ((await ls(p, "erp_pending_handover_items")) || []).find((x) => x.id !== 1 && x.machineId === 1);
    ok(tag + "issue: confirmed; the saved issue text equals the chip text", issue && issue.description === "Part missing" && issue.assignedDepartment === "Electrical" && await raise.count() === 0, JSON.stringify(issue));

    // ── 3. Work completed (job 1 on machine 1) ──
    const jobsBtn = staff ? p.locator('[data-staff-jobs="1"]').first() : await revealInMore(p, '[data-card-jobs="1"]');
    await jobsBtn.scrollIntoViewIfNeeded().catch(() => {}); await jobsBtn.click(); await settle(p, 600);
    await p.locator('[data-jobs-drawer] [data-job-row="1"] button', { hasText: /^Work completed$/ }).first().click(); await settle(p, 500);
    await checkChips(tag, p, "workDone", WORK, phone);
    ok(tag + "work: the 🎤 is inside the remark box", await p.locator("[data-voice-recorder='Work completed'] [data-voice-record]").count() === 1 && await p.locator("[data-voice-recorder='Work completed'] [data-job-remark]").count() === 1);
    await watchBad(p, "[data-job-remark]");
    await p.locator("[data-job-submit]").evaluate((x) => x.parentElement.click());
    ok(tag + "work: no text + no chip → the remark box turns red + shakes, Save stays grey, job open", await sawBad(p) && await p.locator("[data-job-submit]").isDisabled() && ((await ls(p, "erp_pending_handover_items")) || []).find((x) => x.id === 1).status === "open");
    await p.locator('[data-reason-chips="workDone"] [data-reason-chip="Fitted and tested"]').click(); await p.waitForTimeout(150);
    ok(tag + "work: tapping a chip fills the remark with the chip text; Save turns on", (await p.locator("[data-job-remark]").inputValue()) === "Fitted and tested" && await p.locator("[data-job-submit]").isEnabled());
    if (phone) ok(tag + "work: no sideways scroll with the sheet open", await noSideScroll(p));
    if (process.env.SHOT_DIR) await p.screenshot({ path: `${process.env.SHOT_DIR}/reason-chips-work-${W}-${user}.png` });
    await p.locator("[data-job-submit]").click(); await settle(p, 900);
    const job1 = ((await ls(p, "erp_pending_handover_items")) || []).find((x) => x.id === 1);
    ok(tag + "work: confirmed; the saved completion remark equals the chip text", job1.status === "resolved" && job1.resolutionNotes === "Fitted and tested", JSON.stringify({ s: job1.status, n: job1.resolutionNotes }));
    await p.keyboard.press("Escape"); await p.waitForTimeout(300);
    if (await p.locator("[data-jobs-drawer]").count()) { await p.locator("[data-jobs-drawer] [data-modal-close]").first().click().catch(() => {}); await p.waitForTimeout(300); }

    // ── 4. Late Finish & Transfer (machine 1, 30 h against 60 min) ──
    const finBtn = staff ? p.locator('[data-staff-finish="1"]').first() : card(1).locator('button[data-act="main"]', { hasText: /^Finish →/ }).first();
    await finBtn.scrollIntoViewIfNeeded().catch(() => {}); await finBtn.click(); await settle(p, 800);
    ok(tag + "late finish: the delay reason box is asked", await p.locator("[data-transfer-delay]").count() === 1);
    await checkChips(tag, p, "finishLate", LATE, phone);
    ok(tag + "late finish: the 🎤 is inside the delay box", await p.locator("[data-transfer-delay] [data-voice-recorder='Delay reason'] [data-voice-record]").count() === 1);
    await watchBad(p, "[data-transfer-delay]");
    await p.locator("[data-finish-confirm]").evaluate((x) => x.parentElement.click());
    ok(tag + "late finish: no text + no chip → the delay box turns red + shakes, confirm stays grey, nothing sent", await sawBad(p) && await p.locator("[data-finish-confirm]").isDisabled() && !(await mach(1)).pendingHandoverId);
    await p.locator('[data-reason-chips="finishLate"] [data-reason-chip="Parts missing"]').click(); await p.waitForTimeout(150);
    ok(tag + "late finish: tapping a chip fills the delay reason with the chip text; confirm turns on", (await p.locator("[data-transfer-delay] textarea").inputValue()) === "Parts missing" && await p.locator("[data-finish-confirm]").isEnabled());
    if (phone) ok(tag + "late finish: no sideways scroll with the sheet open", await noSideScroll(p));
    if (process.env.SHOT_DIR) await p.screenshot({ path: `${process.env.SHOT_DIR}/reason-chips-finish-${W}-${user}.png` });
    await p.locator("[data-finish-confirm]").click(); await settle(p, 1200);
    const ho = ((await ls(p, "erp_handovers")) || []).find((x) => x.machineId === 1 && x.status === "pending");
    ok(tag + "late finish: confirmed; the saved delay reason equals the chip text", ho && ho.overrunNarration === "Parts missing" && ho.toDepartment === "Electrical", JSON.stringify(ho && { n: ho.overrunNarration, to: ho.toDepartment }));

    ok(tag + "no page errors", errs.length === 0, errs.join(" | "));
    await b.close();
  }
}
await done({ close: async () => {} });

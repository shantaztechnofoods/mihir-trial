// Dashboard "Production line today" (2026-11-05). LOCAL TEST DATA ONLY
// (localStorage mode, no real accounts or passwords).
// Checks: fold/unfold header (aria-expanded, 44px, remembered, keyboard, reduced motion),
// who sees the panel (admin / production head yes, purchase manager no),
// words + icons on every coloured state, machine cards (Needs attention list removed 2026-12-09), a stage opens
// Machine Tracker on its filter, no page sideways scroll on phones.
import { launch, login, loginAdmin, settle, makeOk } from "./lib/helpers.mjs";

const seed = () => {
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_head", username: "head", password: pw("head123"), fullName: "Prakash (Head)", role: "Production Head", status: "active", departments: [] },
    { id: "u_buy", username: "buyer", password: pw("buyer123"), fullName: "Buyer", role: "Purchase Manager", status: "active" },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 4, items: [{ code: "N-1", qty: 4 }] },
    "M-15": { label: "Roti Maker 15", rackCapacity: 2, items: [{ code: "N-1", qty: 2 }] } }));
  const m = (id, extra) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: `SN-${100 + id}`, status: "active", createdDate: "30 Oct 2026", history: [], ...extra });
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, { stage: "BOM Issued" }),
    m(2, { stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: h(3), pendingHandoverId: 22 }),            // parked on rack
    m(3, { stage: "Assembly", currentDepartment: "Assembly", departmentEnteredAt: h(2) }),                                   // on time
    m(4, { stage: "Mechanical", currentDepartment: "Mechanical", departmentEnteredAt: h(100) }),                             // late (> 1 day even with a closed day)
    m(5, { bomKey: "M-15", bomLabel: "Roti Maker 15", stage: "Electrical", currentDepartment: "Electrical", departmentEnteredAt: h(1) }),
    m(6, { bomKey: "M-15", bomLabel: "Roti Maker 15", stage: "Trial", currentDepartment: "Trial", departmentEnteredAt: h(2), holdActive: true, holdReason: "Heater awaited", holdAt: h(1) }),
    m(7, { stage: "Electrical", currentDepartment: "Electrical", departmentEnteredAt: h(6), pendingHandoverId: 27 }),        // sent to Trial, waiting accept
    m(8, { stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "31 Oct 2026", history: [{ stage: "Ready", at: h(0.01) }] }),
    m(9, { stage: "Ready", status: "completed", currentDepartment: "Ready", completedDate: "31 Oct 2026", history: [{ stage: "Ready", at: h(200) }] }),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 22, machineId: 2, bomKey: "M-10", serialNo: "SN-102", fromDepartment: "Assembly", toDepartment: "Mechanical", status: "pending", sentAt: h(1), acceptTimeoutMinutes: 120, releaseRequired: true, releasedAt: null },
    { id: 27, machineId: 7, bomKey: "M-10", serialNo: "SN-107", fromDepartment: "Electrical", toDepartment: "Trial", status: "pending", sentAt: new Date(Date.now() - 10 * 60e3).toISOString(), acceptTimeoutMinutes: 120 },
  ]));
  localStorage.setItem("erp_pending_handover_items", "[]");
  localStorage.setItem("erp_checklist_responses", "[]"); localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  const s = JSON.parse(localStorage.getItem("erp_settings") || "{}");
  s.department_workflow = { dept_durations: { Assembly: { minutes: 1440 }, Mechanical: { minutes: 1440 }, Electrical: { minutes: 1440 }, Trial: { minutes: 1440 } }, accept_timeout_minutes: 120 };
  localStorage.setItem("erp_settings", JSON.stringify(s));
  // The admin "Ready machines" popup is a different feature; mark it seen so it does not cover the dashboard.
  localStorage.setItem("erp_ready_seen_super_admin_001", String(Date.now()));
};

const { ok, done } = makeOk();
const shots = process.env.SHOT_DIR || "/tmp";
const noOverflow = (p) => p.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
// Deterministic settle (CI flake 2026-12-10, main 8ea25e1): wait until the 3D scene has drawn no frame for
// quietMs (max maxMs) instead of a fixed sleep — a 2-core CI runner with a 2nd suite in parallel can still be
// easing. Never fails by itself: if the scene keeps drawing, the frame-count assertion that follows fails.
const frameSettle = (p, quietMs = 600, maxMs = 5000) => p.waitForFunction((q) => {
  const d = window.__dash3d; if (!d) return true;
  const n = d.frames, now = performance.now();
  if (window.__fsN !== n) { window.__fsN = n; window.__fsT = now; }
  return now - window.__fsT > q;
}, quietMs, { timeout: maxMs, polling: 100 }).catch(() => {});
// fix/dashboard-line-idle-flake (2026-12-14): the idle checks failed now and then on CI (main run
// 49252081099, PR #626 runs 49258245153 x2, 49229699625) with nothing moving. Root cause: one-shot
// redraws that are not a render loop landed inside the 1.5 s window — the panel's minute clock
// (useMinuteNow ticks at :00.05 and the desktop scene redraws once on that re-render) and late
// tag relayouts (web font arriving) on a slow software-GL runner. idleDelta() keeps the window
// clear of the minute tick; a non-zero first window gets a second one, which must be 0: a real
// render loop draws in BOTH windows, so "no render loop when nothing moves" is still enforced.
const idleDelta = async (p, ms) => {
  await p.evaluate(async (w) => { const left = 60000 - (Date.now() % 60000); if (left < w + 1500) await new Promise((r) => setTimeout(r, left + 400)); }, ms);
  await frameSettle(p);
  const f0 = await p.evaluate(() => window.__dash3d.frames); await p.waitForTimeout(ms);
  return (await p.evaluate(() => window.__dash3d.frames)) - f0;
};
const idleCheck = async (p, ms) => { const d1 = await idleDelta(p, ms); const d2 = d1 ? await idleDelta(p, ms) : 0; return { pass: d1 === 0 || (d1 <= 2 && d2 === 0), d1, d2 }; };
const openDashboard = async (p) => { await p.locator("button, a").filter({ hasText: /^Dashboard/ }).first().click(); await settle(p, 1200); };
// 3D kept mounted while Line shows (owner 2026-12-09 12:09): checks after tapping Line from the 3D view.
let keptChecks;
// 2027-01-02 (CI flake, owner 12:01): the Line tap swaps the content in a background render AFTER the tap's frame is
// painted (useAfterPaint), and line3d.js stops its loop only when its IntersectionObserver reports the hidden canvas.
// On a busy 2-core runner both can land after a fixed settle(400): the check then read {"kept":false} (swap not done
// yet) or the frame baseline one frame early. Wait for those two real signals first (the same checks follow, unchanged):
// the kept + hidden scene is in the DOM, and an observer on its canvas has reported it off screen (delivered in the same
// step as line3d.js's own observer, created earlier), then one more frame for a frame that was already queued.
const waitKeptHidden = (p) => p.waitForFunction(() => !!document.querySelector("[data-3d-kept][hidden] [data-floor-3d] canvas"), null, { timeout: 10000 })
  .then(() => p.evaluate(() => new Promise((res) => {
    const c = document.querySelector("[data-3d-kept][hidden] [data-floor-3d] canvas"); if (!c) { res(); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => !e.isIntersecting)) { io.disconnect(); requestAnimationFrame(() => setTimeout(res, 0)); } });
    io.observe(c); setTimeout(() => { io.disconnect(); res(); }, 5000);
  })), () => {});
const makeKeptChecks = (p, ok) => async (tag) => {
  await waitKeptHidden(p);
  const k = await p.evaluate(() => ({ kept: !!document.querySelector("[data-3d-kept][hidden] [data-floor-3d] canvas"), api: !!window.__dash3d,
    built: performance.getEntriesByName("dash3d-built").length, frames: window.__dash3d ? window.__dash3d.frames : -1 }));
  ok(`${tag}: Line hides the scene (kept mounted, hidden), Line strip back`, k.kept && k.api && !(await p.locator("[data-floor-3d]").isVisible())
    && await p.locator("[data-production-line] [data-stage]").count() === 6, JSON.stringify(k));
  await p.waitForTimeout(800);
  ok(`${tag}: the hidden scene draws no frames`, await p.evaluate(() => window.__dash3d.frames) === k.frames);
  await p.evaluate(() => { window.__keptApi = window.__dash3d; });
  await p.locator('[data-line-views] [data-view="3d"]').click(); await settle(p, 600);
  const back = await p.evaluate(() => ({ same: window.__keptApi === window.__dash3d, built: performance.getEntriesByName("dash3d-built").length,
    shown: !!document.querySelector("[data-floor-3d] canvas") && !document.querySelector("[data-3d-kept]") }));
  ok(`${tag}: 3D again is instant — same scene, no rebuild`, back.same && back.built === k.built && back.shown, JSON.stringify(back));
  await p.locator('[data-line-views] [data-view="line"]').click(); await settle(p, 400);
};

// ── Admin ───────────────────────────────────────────────────────────────────
{
  const { b, p, errs } = await launch(`(${seed})();`, { width: 1440, height: 900 });
  keptChecks = makeKeptChecks(p, ok);
  const reqs = []; p.on("request", (r) => reqs.push(r.url()));
  const lazy3d = () => reqs.filter((u) => /three\.module|Line3DView/.test(u));
  // 2026-11-27: the 3D chunks are never in the first download (login screen) …
  const loginJs = await p.evaluate(() => performance.getEntriesByType("resource").map((r) => r.name).filter((n) => /\.js(\?|$)/.test(n)));
  ok("3d: the 3D view chunks are not in the first download (login screen)", !loginJs.some((u) => /Line3DView|\/line3d-/.test(u)), loginJs.filter((u) => /Line3DView|line3d/.test(u)).join(" "));
  await loginAdmin(p); await openDashboard(p);
  const panel = p.locator("[data-production-line]");
  ok("admin: panel shows on the Dashboard", await panel.count() === 1);
  const first = await p.locator(".p-6 > *").first().getAttribute("data-production-line");
  ok("admin: panel is the first thing on the page", first !== null);
  const stages = await p.locator("[data-production-line] [data-stage]").evaluateAll((els) => els.map((e) => e.getAttribute("data-stage")));
  ok("six stages in line order", stages.join(",") === "Rack,Assembly,Mechanical,Electrical,Trial,Ready", stages.join(","));
  const count = (k) => p.locator(`[data-stage="${k}"] [data-count]`).getAttribute("data-count");
  // 2026-12-23 (owner 18:22, MT audit fix 7): the Ready column's big number is all Ready (2, the list its tap opens); today (1) is its small line.
  ok("counts: rack 2, assembly 1, mechanical 1, electrical 1, trial 2, ready 2",
    [await count("Rack"), await count("Assembly"), await count("Mechanical"), await count("Electrical"), await count("Trial"), await count("Ready")].join(",") === "2,1,1,1,2,2");
  ok("ready column: 1 ready today as the small line", /1 ready today/.test(await p.locator('[data-stage="Ready"]').innerText()));
  ok("ready today line", /Ready today:\s*1/.test(await p.locator("[data-ready-today]").innerText()));
  const tone = (k) => p.locator(`[data-stage="${k}"]`).getAttribute("data-tone");
  ok("mechanical red (late) with words", await tone("Mechanical") === "late" && /Late by \d/.test(await p.locator('[data-stage="Mechanical"]').innerText()));
  ok("trial red (on hold) with reason in words", await tone("Trial") === "late" && /On hold – Heater awaited/.test(await p.locator('[data-stage="Trial"]').innerText()));
  ok("trial shows the machine waiting to accept", /1 waiting to accept/.test(await p.locator('[data-stage="Trial"]').innerText()));
  ok("assembly green with words", await tone("Assembly") === "ok" && /On time/.test(await p.locator('[data-stage="Assembly"]').innerText()));
  const coloured = await p.locator('[data-production-line] .dash-line-flag:not([data-tone="idle"])').evaluateAll((els) => els.every((e) => e.querySelector("svg") && e.textContent.trim().length > 0));
  ok("every coloured state has an icon + words", coloured);
  // 2026-12-09 (owner 12:09 IST): Late is amber everywhere in the panel (stage words + legend), like the cards; On hold stays red.
  const tones = await p.evaluate(() => { const css = (e) => e && getComputedStyle(e).color; const v = (n) => { const d = document.createElement("i"); d.style.color = `var(${n})`; (document.querySelector("[data-production-line]") || document.body).appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    return { wait: v("--wait"), bad: v("--bad"), late: css(document.querySelector('[data-stage="Mechanical"] .dash-line-flag[data-icon="late"]')),
      hold: css(document.querySelector('[data-stage="Trial"] .dash-line-flag[data-icon="hold"]')), legend: css(document.querySelector('.dash-line-legend [data-icon="late"] svg')) }; });
  ok("Late words + legend icon are amber, On hold stays red", tones.late === tones.wait && tones.legend === tones.wait && tones.hold === tones.bad, JSON.stringify(tones));
  ok("legend line under the strip", /On time \(under 1 day\).*Near limit \(over 18h\).*Late \(over 1 day\).*On hold/s.test(await p.locator(".dash-line-legend").innerText()));
  // 2026-12-09 (owner 11:46 IST "NEEDF ATTENTION WALI CHIZ KI JARURAT NAI HE ..."): the Needs attention list is removed;
  // the same two machines are still shown, on their department's line cards (checked below), and "See all" stays.
  ok("needs attention list removed (owner 2026-12-09)", await p.locator("[data-needs-attention]").count() === 0 && !/Needs attention/.test(await panel.innerText()));
  ok("'See all in Machine Tracker' link kept in the panel", await p.locator('[data-production-line] [data-line-see-all][aria-label="See all in Machine Tracker"]').count() === 1);
  ok("no sideways scroll at 1440", await noOverflow(p));
  // 2026-12-09 (owner "OK KARO DEKHTE HE"): one column per department with small machine cards.
  // Same data as the stage counts: late amber, on hold red, "To accept" marked, Ready green.
  const cards = await p.locator("[data-production-line] .dash-line-m").evaluateAll((els) => els.map((e) => [e.closest("[data-col]").getAttribute("data-col"), e.getAttribute("data-m-state"), e.innerText.replace(/\s+/g, " ")]));
  const card = (sn) => cards.find((c) => c[2].startsWith(sn)) || [];
  ok("line columns: six department columns, Rack → Ready", (await p.locator("[data-production-line] [data-col]").evaluateAll((els) => els.map((e) => e.getAttribute("data-col")))).join(",") === "Rack,Assembly,Mechanical,Electrical,Trial,Ready");
  ok("line columns: no card carries data-stage (stages stay 6)", await p.locator("[data-production-line] .dash-line-m[data-stage]").count() === 0);
  ok("cards: SN-104 late (amber) in Mechanical with words", card("SN-104")[0] === "Mechanical" && card("SN-104")[1] === "late" && /Late by \d/.test(card("SN-104")[2]), JSON.stringify(cards));
  ok("cards: SN-106 on hold (red) in Trial with reason", card("SN-106")[0] === "Trial" && card("SN-106")[1] === "hold" && /On hold – Heater awaited/.test(card("SN-106")[2]));
  ok("cards: SN-107 marked To accept in Trial", card("SN-107")[0] === "Trial" && card("SN-107")[1] === "accept" && /To accept/.test(card("SN-107")[2]));
  ok("cards: SN-108 Ready (green), only today's ready machine", card("SN-108")[0] === "Ready" && card("SN-108")[1] === "ready" && !card("SN-109").length);
  // 2026-12-09 (owner 12:12 IST): the Rack column shows its machines as cards too, one per Rack count.
  const rackCount = Number(await p.locator('[data-stage="Rack"] [data-count]').getAttribute("data-count"));
  ok("cards: Rack cards = Rack count (SN-101 BOM issued, SN-102 parked)", cards.filter((c) => c[0] === "Rack").length === rackCount && rackCount === 2
    && card("SN-101")[1] === "rack" && card("SN-102")[1] === "rack" && /On the rack|Rack /.test(card("SN-101")[2]), JSON.stringify(cards.filter((c) => c[0] === "Rack")));
  ok("cards: same machines as the stage counts (Assembly 1, Mechanical 1, Electrical 1, Trial 2)", ["Assembly", "Mechanical", "Electrical", "Trial"].map((k) => cards.filter((c) => c[0] === k).length).join(",") === "1,1,1,2");
  const late = await p.locator('.dash-line-m[data-m-state="late"]').evaluate((e) => [getComputedStyle(e).backgroundColor, getComputedStyle(document.documentElement).getPropertyValue("--wait-wash").trim()]);
  ok("cards: every card is a >= 44px button with a spoken name", await p.locator("[data-production-line] .dash-line-m").evaluateAll((els) => els.every((e) => e.tagName === "BUTTON" && e.getBoundingClientRect().height >= 44 && /Open Machine Tracker$/.test(e.getAttribute("aria-label") || ""))), late.join(" "));
  await p.mouse.move(0, 0); await p.waitForTimeout(300);
  await p.screenshot({ path: `${shots}/dashboard-line-1440x900.png` });

  // ── 3D view (2026-11-06): Line by default, three.js only after the tap ──
  ok("3d: opens on Line (Line pressed, strip shown, no 3D scene)", await p.locator('[data-line-views] [data-view="line"]').getAttribute("aria-pressed") === "true"
    && await p.locator("[data-production-line] [data-stage]").count() === 6 && await p.locator("[data-floor-3d]").count() === 0);
  // … and are fetched on browser idle once the Dashboard has settled, so the tap only builds the scene.
  const pre = await p.waitForFunction(() => { const n = performance.getEntriesByType("resource").map((r) => r.name); return n.some((u) => /Line3DView-.*\.js/.test(u)) && n.some((u) => /\/line3d-.*\.js/.test(u)); }, null, { timeout: 20000 }).then(() => true, () => false);
  ok("3d: the 3D chunks are preloaded on idle after the Dashboard shows", pre, lazy3d().join(" "));
  ok("3d: preloading built no scene (no canvas, no WebGL until the tap)", await p.locator("[data-floor-3d], .f3-gl canvas").count() === 0 && await p.evaluate(() => !window.__dash3d));
  const jsBefore = new Set(reqs.filter((u) => /\.js(\?|$)/.test(u)));
  // perf/dashboard-3d-lcp (2026-12-11): longest main-thread task while 3D opens (logged; CI CPU varies, not gated)
  await p.evaluate(() => { window.__lt3 = []; try { new PerformanceObserver((l) => { for (const e of l.getEntries()) window.__lt3.push(Math.round(e.duration)); }).observe({ type: "longtask" }); } catch { /* no longtask API */ } });
  const posterMs = await p.evaluate(() => new Promise((res) => { const t0 = performance.now(); document.querySelector('[data-line-views] [data-view="3d"]').click();
    const tick = () => { if (document.querySelector("[data-3d-poster], [data-floor-3d] canvas")) res(Math.round(performance.now() - t0)); else if (performance.now() - t0 > 5000) res(-1); else requestAnimationFrame(tick); }; tick(); }));
  ok("3d: something useful on screen right after the tap (CSS poster of the line, <= 300 ms)", posterMs >= 0 && posterMs <= 300, `${posterMs} ms`);
  await p.waitForFunction(() => (window.__dash3d && window.__dash3d.frames > 0) || document.querySelector("[data-line-3d-note]"), null, { timeout: 30000 }).catch(() => {});
  await settle(p, 800);
  const jsAfter = reqs.filter((u) => /\.js(\?|$)/.test(u) && !jsBefore.has(u));
  ok("3d: the tap needs no new 3D chunk download (already preloaded)", !jsAfter.some((u) => /Line3DView|\/line3d-/.test(u)), jsAfter.join(" "));
  const hasGl = await p.locator("[data-floor-3d] canvas").count() === 1;
  if (hasGl) {
    ok("3d: the three.js scene is running after the tap", await p.evaluate(() => !!(window.__dash3d && window.__dash3d.info().calls >= 0)));
    // perf/dashboard-3d-lcp: the static line (plinths, rails, posts, legs, rack, bay andons) is joined into
    // fewer draw calls on a laptop; the machines and see-through parts stay separate (same picture).
    const inf3 = await p.evaluate(() => ({ ...window.__dash3d.info(), lt: Math.max(0, ...(window.__lt3 || [])) }));
    console.log(`MEASURE dash3d-open-longest-task ${inf3.lt}ms calls ${inf3.calls} joined ${inf3.joined}<-${inf3.joinedFrom}`);
    ok("3d perf: static line joined into fewer draw calls (machines untouched)", inf3.joined > 0 && inf3.joinedFrom >= inf3.joined * 2, JSON.stringify(inf3));
    ok("3d: Line strip hidden, scene shown", await p.locator("[data-production-line] [data-stage]").count() === 0);
    await p.waitForTimeout(400);
    ok("3d: the poster is gone once the real 3D frame is drawn", await p.locator("[data-3d-poster]").count() === 0);
    const tags = await p.locator("[data-floor-3d] .f3-tag").evaluateAll((els) => els.map((e) => e.innerText.replace(/\s+/g, " ")));
    ok("3d: one tag per machine in a work department (5)", tags.length === 5, tags.join(" | "));
    ok("3d: hold tag says why, in words", tags.some((t) => /SN-106.*On hold – Heater awaited/.test(t)), tags.join(" | "));
    ok("3d: late tag says Late in words", tags.some((t) => /SN-104.*Late by \d/.test(t)), tags.join(" | "));
    // 2026-12-09 (owner 12:09 IST, watcher on #545): the 3D view matches the Line view — Late amber, On hold red.
    const c3 = await p.evaluate(() => { const host = document.querySelector("[data-floor-3d]"); const v = (n) => { const d = document.createElement("i"); d.style.color = `var(${n})`; host.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
      const bg = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e, "::before").backgroundColor : null; }, col = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).color : null; };
      return { wait: v("--wait"), bad: v("--bad"), legLate: bg('[data-floor-3d] .f3-legend [data-t="late"]'), legHold: bg('[data-floor-3d] .f3-legend [data-t="hold"]'),
        chipLate: col('[data-chip="Mechanical"] .f3-cs'), tagHold: col('[data-floor-3d] .f3-tag[data-s="hold"] .f3-ts'), tagLate: col('[data-floor-3d] .f3-tag[data-s="late"] .f3-ts') }; });
    ok("3d: Late amber, On hold red (legend, zone chip, machine tags)", c3.legLate === c3.wait && c3.legHold === c3.bad && c3.chipLate === c3.wait && c3.tagHold === c3.bad && (c3.tagLate === null || c3.tagLate === c3.wait), JSON.stringify(c3));
    ok("3d: six zone chips with words", await p.locator("[data-floor-3d] [data-chip]").count() === 6 && /Late/.test(await p.locator('[data-chip="Mechanical"]').innerText()));
    // v6: the header strip inside the 3D card replaced the "Today's output" pill (same counts, same words).
    ok("3d: header strip with the four counts in words", /^\d+ in production, 1 late, 1 on hold, \d+ ready today$/.test(await p.locator("[data-3d-kpis]").getAttribute("aria-label") || ""), await p.locator("[data-3d-kpis]").getAttribute("aria-label"));
    const over = await p.locator("[data-floor-3d] .f3-tag:not([data-hidden])").evaluateAll((els) => { const r = els.map((e) => e.getBoundingClientRect()); for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], c = r[j]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) return true; } return false; });
    ok("3d: tags never overlap", !over);
    await p.mouse.move(0, 0); await frameSettle(p);
    await p.screenshot({ path: `${shots}/dashboard-3d-1440x900.png` });
    // Review 2026-11-06: idle = no render loop; DPR capped; tap → in-place summary → Open in Machine Tracker.
    const idle3d = await idleCheck(p, 1500);
    ok("3d: idle scene draws no frames (no render loop when nothing moves)", idle3d.pass, JSON.stringify(idle3d));
    ok("3d: pixel ratio capped at 2", await p.evaluate(() => window.__dash3d.info().dpr <= 2));
    ok("3d: canvas has a spoken summary with every department", /Rack: 2.*Mechanical.*Late.*Trial.*On hold – Heater awaited/s.test(await p.locator(".f3-gl").getAttribute("aria-label") || ""));
    await p.locator('[data-floor-3d] .f3-tag[data-s="hold"]').click(); await settle(p, 600);
    const pop = p.locator("[data-3d-popover]");
    ok("3d: tapping a machine shows its summary in place (no jump)", await pop.count() === 1 && await p.locator("[data-production-line]").count() === 1
      && /SN-106/.test(await pop.innerText()) && /Trial/.test(await pop.innerText()) && /On hold – Heater awaited/.test(await pop.innerText()));
    await p.keyboard.press("Escape"); await settle(p, 300);
    ok("3d: Esc closes the summary", await pop.count() === 0);
    await p.locator('[data-floor-3d] .f3-tag[data-s="hold"]').click(); await settle(p, 600);
    await p.locator("[data-3d-popover] [data-open-mt]").click(); await settle(p, 1200);
    ok("3d: 'Open in Machine Tracker' opens Machine Tracker (same navigation as the Line view)", await p.locator("[data-production-line]").count() === 0);
    await openDashboard(p);
    ok("3d: back on the Dashboard it is Line again", await p.locator("[data-floor-3d]").count() === 0 && await p.locator("[data-production-line] [data-stage]").count() === 6);
    const firstN = await p.evaluate(() => performance.getEntriesByName("dash3d-first").length);
    await p.locator('[data-line-views] [data-view="3d"]').click(); await p.waitForSelector("[data-floor-3d] canvas", { timeout: 15000 }).catch(() => {});
    // the new scene's first frame (dash3d-first) is the "3D is open" signal, not just its canvas (2027-01-02 flake)
    await p.waitForFunction((n) => performance.getEntriesByName("dash3d-first").length > n, firstN, { timeout: 15000 }).catch(() => {});
    await p.locator('[data-line-views] [data-view="line"]').click(); await settle(p, 400);
    // 2026-12-09 (owner 12:09 IST, perf/dashboard-3d-keep-mounted): was "Line disposes the scene". The owner dropped that
    // rule for an instant toggle: Line now HIDES the scene (kept mounted, no frames while hidden), and 3D comes back as-is.
    await keptChecks("3d");
  } else {
    ok("3d: no WebGL → short message, back on Line", /WebGL|could not/.test(await p.locator("[data-line-3d-note]").innerText()) && await p.locator("[data-production-line] [data-stage]").count() === 6);
  }
  await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
  if (await p.locator("[data-line-views]").count() === 0) await openDashboard(p);
  ok("3d: after reload the panel opens on Line again (never remembered)", await p.locator('[data-line-views] [data-view="line"]').getAttribute("aria-pressed") === "true" && await p.locator("[data-floor-3d]").count() === 0);

  // ── Fold / unfold (2026-11-05): like Machine Tracker's "Issue a BOM" ──
  const tog = p.locator("[data-line-toggle]");
  const exp = () => tog.getAttribute("aria-expanded");
  ok("fold: header is a <button> with aria-expanded=true on a laptop", await tog.evaluate((e) => e.tagName) === "BUTTON" && await exp() === "true");
  ok("fold: header button is a >= 44px target", ((await tog.boundingBox()) || {}).height >= 44);
  ok("fold: open shows 'Hide ▲' like the BOM section", /Hide\s*▼/.test(await tog.innerText()) && await p.locator(".dash-line-arrow[data-open]").count() === 1);
  const motion = await p.evaluate(() => ({ body: getComputedStyle(document.querySelector("[data-line-body]")).animationDuration,
    arrow: getComputedStyle(document.querySelector(".dash-line-arrow")).transitionDuration }));
  ok("fold: motion <= 200 ms", parseFloat(motion.body) <= 0.2 && parseFloat(motion.arrow) <= 0.2, JSON.stringify(motion));
  await tog.click(); await settle(p, 600);
  ok("fold: click folds (aria-expanded=false, body gone)", await exp() === "false" && await p.locator("[data-line-body]").count() === 0 && await p.locator("[data-production-line] [data-stage]").count() === 0);
  ok("fold: folded header keeps title + Ready today", /Production line today/.test(await tog.innerText()) && /Ready today:\s*1/.test(await tog.innerText()));
  ok("fold: folded summary '1 late · 1 on hold'", (await p.locator("[data-line-summary]").innerText()).trim() === "1 late · 1 on hold", await p.locator("[data-line-summary]").innerText());
  ok("fold: summary '1 late' amber, '1 on hold' red (owner 2026-12-09 12:09)", await p.evaluate(() => { const c = (sel) => getComputedStyle(document.querySelector(sel)).color, v = (n) => { const d = document.createElement("i"); d.style.color = `var(${n})`; (document.querySelector("[data-production-line]") || document.body).appendChild(d); const x = getComputedStyle(d).color; d.remove(); return x; };
    return c('[data-line-summary] [data-sum="late"]') === v("--wait") && c('[data-line-summary] [data-sum="hold"]') === v("--bad"); }));
  ok("fold: folded shows 'Show ▼'", /Show\s*▼/.test(await tog.innerText()) && await p.locator(".dash-line-arrow[data-open]").count() === 0);
  ok("fold: remembered in this browser", await p.evaluate(() => localStorage.getItem("erp_dash_line_open")) === "0");
  await p.mouse.move(0, 0); await p.waitForTimeout(250);
  await p.screenshot({ path: `${shots}/dashboard-line-1440x900-closed.png` });
  await p.reload({ waitUntil: "networkidle" }); await settle(p, 800);
  if (await p.locator("[data-line-toggle]").count() === 0) await openDashboard(p);
  ok("fold: still folded after reload", await p.locator("[data-line-toggle]").getAttribute("aria-expanded") === "false");
  await p.locator("[data-line-toggle]").focus(); await p.keyboard.press("Enter"); await settle(p, 600);
  ok("fold: Enter key unfolds", await exp() === "true" && await p.locator("[data-production-line] [data-stage]").count() === 6);
  await p.keyboard.press("Space"); await settle(p, 400);
  ok("fold: Space key folds", await exp() === "false");
  await p.keyboard.press("Space"); await settle(p, 400);
  ok("fold: open again, remembered as open", await exp() === "true" && await p.evaluate(() => localStorage.getItem("erp_dash_line_open")) === "1");
  await p.emulateMedia({ reducedMotion: "reduce" });
  const rm = await p.evaluate(() => ({ body: getComputedStyle(document.querySelector("[data-line-body]")).animationName,
    arrow: getComputedStyle(document.querySelector(".dash-line-arrow")).transitionDuration }));
  ok("fold: reduced motion → no animation", rm.body === "none" && parseFloat(rm.arrow) <= 0.001, JSON.stringify(rm));
  await p.emulateMedia({ reducedMotion: "no-preference" });

  // A stage opens Machine Tracker on its existing filter.
  await p.locator('[data-stage="Ready"]').click(); await settle(p, 1500);
  ok("Ready stage opens Machine Tracker (completed machines)", /finished — Ready is the final stage/.test(await p.locator("body").innerText()));
  // A machine card opens Machine Tracker the same way the 3D card does (on hold → the hold filter).
  await openDashboard(p);
  await p.locator('[data-production-line] .dash-line-m[data-m-state="hold"]').click(); await settle(p, 1500);
  ok("tapping a machine card opens Machine Tracker", await p.locator("[data-production-line]").count() === 0);

  // Phone
  await openDashboard(p);
  for (const [w, hgt] of [[390, 844], [360, 780]]) {
    await p.setViewportSize({ width: w, height: hgt }); await p.waitForTimeout(400);
    ok(`no sideways scroll at ${w}`, await noOverflow(p));
    // 2026-11-27: phones get the 3D toggle too (Line stays the default, 44 px buttons).
    const vInfo = [await p.locator("[data-line-views]").count(), await p.locator('[data-line-views] [data-view="line"]').getAttribute("aria-pressed"), await p.locator("[data-floor-3d]").count()].join(",");
    ok(`3D button shown on a phone at ${w}, Line pressed by default`, vInfo === "1,true,0", vInfo);
    ok(`3D toggle buttons are >= 44px on a phone at ${w}`, await p.locator("[data-line-views] button").evaluateAll((els) => els.every((e) => e.getBoundingClientRect().height >= 44)));
    const box = await p.locator("[data-production-line]").boundingBox();
    ok(`panel fits the phone at ${w}`, box && box.x >= 0 && box.x + box.width <= w + 0.5, JSON.stringify(box));
    // 2026-12-09 (owner 11:46 IST: phone looked unorganised): was a 3 × 2 grid, then sideways columns.
    // Now one list, Rack → Ready: six full-width department cards stacked top to bottom, same left and right
    // edges, each inside the screen; machine chips scroll sideways only inside their own card.
    const rowsBox = await p.locator("[data-production-line] [data-col]").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)]; }));
    const stacked = rowsBox.length === 6 && rowsBox.every((r, i) => r[0] === rowsBox[0][0] && r[1] === rowsBox[0][1] && r[0] >= 0 && r[1] <= w && (i === 0 || r[2] >= rowsBox[i - 1][3]));
    ok(`phone ${w}: six department cards in one aligned list, Rack → Ready`, stacked, JSON.stringify(rowsBox));
    const chipsIn = await p.locator("[data-production-line] .dash-line-cards").evaluateAll((els) => els.every((e) => { const c = e.closest("[data-col]").getBoundingClientRect(), r = e.getBoundingClientRect(); return r.left >= c.left - 0.5 && r.right <= c.right + 0.5 && getComputedStyle(e).overflowX === "auto"; }));
    ok(`phone ${w}: machine chips stay inside their department card (scroll inside it)`, chipsIn);
    ok(`phone ${w}: machine chips are >= 44px tap targets`, await p.locator("[data-production-line] .dash-line-m").evaluateAll((els) => els.every((e) => e.getBoundingClientRect().height >= 44)));
    const tall = await p.locator('[data-production-line] [data-stage]').evaluateAll((els) => els.every((e) => e.getBoundingClientRect().height >= 44));
    ok(`stages are >= 44px tap targets at ${w}`, tall);
  }
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300);
  await p.locator("[data-production-line]").scrollIntoViewIfNeeded();
  await p.mouse.move(200, 30); await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.waitForTimeout(250);
  await p.screenshot({ path: `${shots}/dashboard-line-390x844.png` });
  await p.screenshot({ path: `${shots}/dashboard-line-390x844-full.png`, fullPage: true });
  // ── Phone 3D (2026-11-27): swipeable line, light budget, same card on tap ──
  for (const w of [390, 360]) {
    await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(300);
    await p.locator('[data-line-views] [data-view="3d"]').click();
    await p.waitForFunction(() => document.querySelector("[data-floor-3d] canvas") || document.querySelector("[data-line-3d-note]"), null, { timeout: 15000 }).catch(() => {});
    await settle(p, 800);
    if (await p.locator("[data-floor-3d] canvas").count() === 1) {
      ok(`phone 3d ${w}: phone layout with swipeable line + pager`, await p.locator("[data-floor-3d][data-phone] [data-3d-scroll]").count() === 1 && await p.locator("[data-3d-pager]").count() === 1);
      ok(`phone 3d ${w}: no page sideways scroll`, await noOverflow(p));
      const inf = await p.evaluate(() => window.__dash3d.info());
      ok(`phone 3d ${w}: pixel ratio <= 1.5, no shadow map`, inf.dpr <= 1.5 && inf.shadows === false, JSON.stringify(inf));
      // idle = after the first frame (perf/dashboard-3d-lcp: setup runs in short tasks, so the first frame can land after settle)
      await p.waitForFunction(() => window.__dash3d && window.__dash3d.frames > 0, null, { timeout: 15000 }).catch(() => {});
      const idlePh = await idleCheck(p, 1200);
      ok(`phone 3d ${w}: idle draws 0 frames`, idlePh.pass, JSON.stringify(idlePh));
      const f1 = await p.evaluate(() => window.__dash3d.frames);
      // Kept mounted since 2026-12-09: a re-opened 3D view keeps its swipe position, so "next" is one after where it is now.
      const at0 = Number((/(\d) \/ 6/.exec(await p.locator("[data-3d-dept]").innerText()) || [])[1] || 1);
      const NAMES = ["Rack", "Assembly", "Mechanical", "Electrical", "Trial", "Ready"], want = Math.min(6, at0 + 1);
      await p.locator("[data-3d-pager] button").last().click(); await p.waitForTimeout(900);
      ok(`phone 3d ${w}: swiping to the next department draws 0 WebGL frames`, await p.evaluate(() => window.__dash3d.frames) === f1);
      ok(`phone 3d ${w}: pager says the next department`, at0 < 6 && new RegExp(`${NAMES[want - 1]} · ${want} / 6`).test(await p.locator("[data-3d-dept]").innerText()), `${at0} → ${await p.locator("[data-3d-dept]").innerText()}`);
      const fs = await p.locator("[data-floor-3d] .f3-tag:not([data-hidden]) b, [data-floor-3d] .f3-tt, [data-floor-3d] .f3-kl, [data-floor-3d] .f3-cs").evaluateAll((els) => Math.min(...els.map((e) => parseFloat(getComputedStyle(e).fontSize))));
      ok(`phone 3d ${w}: tag / chip / number words are >= 12px`, fs >= 12, String(fs));
      const over = await p.locator("[data-floor-3d] .f3-tag:not([data-hidden])").evaluateAll((els) => { const r = els.map((e) => e.getBoundingClientRect()); for (let i = 0; i < r.length; i++) for (let j = i + 1; j < r.length; j++) { const a = r[i], c = r[j]; if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) return true; } return false; });
      ok(`phone 3d ${w}: tags never overlap`, !over);
      const hold = p.locator('[data-floor-3d] .f3-tag[data-s="hold"]'); await hold.scrollIntoViewIfNeeded(); await hold.click(); await settle(p, 500);
      const pb = await p.locator("[data-3d-popover]").boundingBox();
      ok(`phone 3d ${w}: tap opens the same card, inside the screen`, pb && pb.x >= 0 && pb.x + pb.width <= w + 0.5 && /On hold – Heater awaited/.test(await p.locator("[data-3d-popover]").innerText()), JSON.stringify(pb));
      await p.screenshot({ path: `${shots}/dashboard-3d-phone-${w}-card.png` });
      await p.keyboard.press("Escape"); await settle(p, 300);
      await p.screenshot({ path: `${shots}/dashboard-3d-phone-${w}.png` });
      await p.locator('[data-line-views] [data-view="line"]').click(); await settle(p, 400);
      await keptChecks(`phone 3d ${w}`);
    } else ok(`phone 3d ${w}: no WebGL → short message, back on Line`, /WebGL|could not/.test(await p.locator("[data-line-3d-note]").innerText()));
  }
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(300);
  await p.locator("[data-line-toggle]").click(); await settle(p, 600);
  ok("fold at 390: folds, no sideways scroll", await p.locator("[data-line-toggle]").getAttribute("aria-expanded") === "false" && await noOverflow(p));
  const tb = await p.locator("[data-line-toggle]").boundingBox();
  ok("fold at 390: header button fits and is >= 44px", tb && tb.height >= 44 && tb.x >= 0 && tb.x + tb.width <= 390.5, JSON.stringify(tb));
  await p.locator("[data-production-line]").scrollIntoViewIfNeeded();
  await p.mouse.move(200, 30); await p.evaluate(() => document.activeElement && document.activeElement.blur()); await p.waitForTimeout(250);
  await p.screenshot({ path: `${shots}/dashboard-line-390x844-closed.png` });
  ok("no page errors (admin)", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Production Head: may open Machine Tracker → sees it ──────────────────────
{
  // Phone, nothing remembered yet → starts folded (same as the BOM section).
  const { b, p, errs } = await launch(`(${seed})();`, { width: 390, height: 844 });
  await login(p, "head", "head123"); await settle(p, 1200);   // lands on the Dashboard (sidebar is a drawer on a phone)
  ok("production head sees the panel", await p.locator("[data-production-line]").count() === 1);
  ok("phone default: folded, summary shown", await p.locator("[data-line-toggle]").getAttribute("aria-expanded") === "false" && await p.locator("[data-line-summary]").count() === 1);
  await p.locator("[data-line-toggle]").click(); await settle(p, 600);
  ok("phone: tap unfolds the six stages", await p.locator("[data-production-line] [data-stage]").count() === 6);
  ok("no page errors (head)", errs.length === 0, errs.join(" | "));
  await b.close();
}

// ── Purchase Manager: Dashboard yes, Machine Tracker no → no panel ───────────
{
  const { b, p, errs } = await launch(`(${seed})();`, { width: 1280, height: 800 });
  await login(p, "buyer", "buyer123"); await openDashboard(p);
  ok("purchase manager is on the Dashboard", /real-time overview/.test(await p.locator("body").innerText()));
  ok("purchase manager does NOT see the production line", await p.locator("[data-production-line]").count() === 0);
  ok("no page errors (buyer)", errs.length === 0, errs.join(" | "));
  await b.close();
}
await done({ close: async () => {} });

// tests/e2e/mt-receiver-owns.mjs — owner rule 53 (LOCAL TEST DATA ONLY).
// Owner approval 2026-12-31 10:13 IST: "एक डिपार्टमेंट अगर ट्रांसफर कर दिया है तो जिसने ट्रांसफर कर दिया उसकी जिम्मेदारी खत्म हो
// गई है ... वो लॉजिक से काम करना चाहिए". Electrical has done Finish & Transfer of SN-701 to Trial.
// Three seeded states of the SAME machine (the browser clock is pinned, so "2 h 05 m ago" is exact):
//   send     — waiting for Trial to accept (30 min ago)
//   hold     — not accepted within 2 h (rule 33: shows ON HOLD) — Trial's hold, never Electrical's
//   pullback — the admin pulled it back (hand-over cancelled): Electrical's machine again
// NEVER-AGAIN guards, at 1366 and 390:
//   * admin Factory line: SN-701 is in Trial's count ("1 to accept" is INSIDE the count), not in Electrical's;
//     the ON HOLD chip is on Trial; the station count equals the list its tap opens.
//   * Electrical worker: SN-701 is not in "In your department" (send / hold); it is again after pull-back.
//   * Trial worker: SN-701 is in "To accept" (send / hold), not after pull-back.
import { launchAt, login, makeOk, settle } from "./lib/helpers.mjs";

const NOW = new Date("2026-12-31T06:00:00Z");   // Thursday 11:30 IST — a working day (Tuesday is the weekly off)
const { ok, done } = makeOk();
const seedSrc = (variant) => `(() => {
  const variant = ${JSON.stringify(variant)};
  const h = (n) => new Date(Date.now() - n * 3600e3).toISOString();
  const pw = (s) => btoa(unescape(encodeURIComponent(s)));
  localStorage.clear();
  for (const k of ["mt-rack", "mt-deck", "dash-overview", "dash-stock", "dash-approvals", "dash-blocking", "dash-active", "dash-movements"]) localStorage.setItem("erp_admin_fold:" + k, "1");   // 2027-01-02 (owner 11:41): this suite checks what is INSIDE the admin phone folds, so they start open (a remembered Show); tests/e2e/admin-phone.mjs guards the folded default
  localStorage.setItem("erp_users", JSON.stringify([
    { id: "super_admin_001", username: "admin", password: pw("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" },
    { id: "u_elec", username: "elec", password: pw("elec123"), fullName: "Ravi (Electrical)", role: "Production", status: "active", departments: ["Electrical"] },
    { id: "u_trial", username: "trial", password: pw("trial123"), fullName: "Mahesh (Trial)", role: "Production", status: "active", departments: ["Trial"] },
  ]));
  localStorage.removeItem("erp_roles");
  localStorage.setItem("erp_bomdefs", JSON.stringify({ "M-10": { label: "Kneading Machine 10kg", rackCapacity: 2, items: [{ code: "GBX", qty: 1 }] } }));
  const m = (id, sn, dept, extra = {}) => ({ id, bomKey: "M-10", bomLabel: "Kneading Machine 10kg", serialNo: sn, stage: dept, status: "active", currentDepartment: dept, departmentEnteredAt: h(3), createdDate: "20 Dec 2026", history: [], ...extra });
  const back = variant === "pullback";
  localStorage.setItem("erp_machines", JSON.stringify([
    m(1, "SN-701", "Electrical", { pendingHandoverId: back ? null : 71 }),
    m(2, "SN-702", "Electrical"),
    m(3, "SN-703", "Trial"),
  ]));
  localStorage.setItem("erp_handovers", JSON.stringify([
    { id: 71, machineId: 1, bomKey: "M-10", serialNo: "SN-701", fromDepartment: "Electrical", toDepartment: "Trial",
      status: back ? "cancelled" : "pending", sentAt: variant === "hold" ? h(2 + 5 / 60) : h(0.5), acceptTimeoutMinutes: 120 },
  ]));
  localStorage.setItem("erp_pending_handover_items", "[]");
  localStorage.setItem("erp_items", JSON.stringify({ Mechanical: [{ id: 1, code: "GBX", name: "Gearbox", unit: "Nos", stock: 5, min: 1, status: "ok", trend: [0, 0, 0, 0, 0], history: [], isCritical: false }] }));
  localStorage.setItem("erp_dept_ratings", "[]"); localStorage.setItem("erp_attachments", "[]");
  for (const u of ["super_admin_001", "u_elec", "u_trial"]) localStorage.setItem("erp_ready_seen_" + u, String(Date.now() + 3600e3));
})()`;
const gotoMT = async (p) => { await p.evaluate(() => { const b = [...document.querySelectorAll("button, a")].find((x) => /^Machine Tracker/.test((x.textContent || "").trim())); if (b) b.click(); }); await settle(p, 1500); };
const station = (p, d) => p.evaluate((d) => { const e = document.querySelector(`[data-mtf-stage="dept:${d}"]`); return e ? { n: Number(e.getAttribute("data-mtf-n")), text: (e.textContent || "").replace(/\s+/g, " ").trim() } : null; }, d);
const secHas = (p, name, sn) => p.evaluate(([name, sn]) => { const s = document.querySelector(`[data-staff-section='${name}']`); return !!s && (s.textContent || "").includes(sn); }, [name, sn]);
const listSerials = (p) => p.evaluate(() => [...document.querySelectorAll(".mt-list-card")].filter((e) => e.getBoundingClientRect().height > 0).map((e) => (e.textContent || "").match(/SN-\d+/)?.[0]).filter(Boolean));

for (const variant of ["send", "hold", "pullback"]) {
  for (const [W, H] of [[1366, 768], [390, 844]]) {
    const t = `${variant} ${W}: `;
    // ── admin: Factory line ──
    {
      const { b, p, errs } = await launchAt(seedSrc(variant), { width: W, height: H }, NOW);
      await login(p, "admin", "admin123"); await gotoMT(p);
      await p.waitForSelector("[data-mtf-line] [data-mtf-stage]", { timeout: 10000 }).catch(() => {});
      const el = await station(p, "Electrical"); const tr = await station(p, "Trial");
      ok(t + "admin sees the Factory line stations", !!el && !!tr, JSON.stringify({ el, tr }));
      if (variant === "pullback") {
        ok(t + "pulled back → Electrical owns it again (Electrical 2, Trial 1)", el?.n === 2 && tr?.n === 1, JSON.stringify({ el, tr }));
        ok(t + "no 'to accept' / 'on hold' left on Trial", !/to accept|on hold/.test(tr?.text || ""), tr?.text);
      } else {
        ok(t + "sent → counted in Trial, not Electrical (Electrical 1, Trial 2)", el?.n === 1 && tr?.n === 2, JSON.stringify({ el, tr }));
        ok(t + "Trial shows '1 to accept' INSIDE its count (no '+1 coming' on top)", /1 to accept/.test(tr?.text || "") && !/\+1 coming/.test(tr?.text || ""), tr?.text);
        ok(t + "Electrical shows no hold / to accept for the machine it sent", !/on hold|to accept/.test(el?.text || ""), el?.text);
        if (variant === "hold") {
          ok(t + "rule 33: the late accept is ON HOLD — on Trial's station", /1 on hold/.test(tr?.text || ""), tr?.text);
          const row = await p.evaluate(() => [...document.querySelectorAll("[data-mtf-needs] *")].some((e) => /ON HOLD · not accepted in time by Trial/.test(e.textContent || "")));
          ok(t + "Needs action keeps the rule 33 wording, naming Trial", row);
        }
        // the station count equals the list its tap opens
        await p.locator('[data-mtf-stage="dept:Trial"]').first().click(); await settle(p, 1200);
        const sns = await listSerials(p);
        ok(t + "tap Trial → the list holds exactly SN-701 + SN-703", sns.length === 2 && sns.includes("SN-701") && sns.includes("SN-703"), JSON.stringify(sns));
      }
      ok(t + "admin: no page error", errs.length === 0, errs.join(" | "));
      await b.close();
    }
    // ── Electrical worker: the sender ──
    {
      const { b, p, errs } = await launchAt(seedSrc(variant), { width: W, height: H }, NOW);
      await login(p, "elec", "elec123"); await gotoMT(p);
      await p.waitForSelector("[data-staff-section='In your department']", { timeout: 10000 }).catch(() => {});
      const has701 = await secHas(p, "In your department", "SN-701"); const has702 = await secHas(p, "In your department", "SN-702");
      if (variant === "pullback") ok(t + "Electrical worker: pulled back → SN-701 is in 'In your department' again", has701 && has702);
      else ok(t + "Electrical worker: SN-701 is no longer in 'In your department' (SN-702 still is)", !has701 && has702, JSON.stringify({ has701, has702 }));
      ok(t + "Electrical worker: no page error", errs.length === 0, errs.join(" | "));
      await b.close();
    }
    // ── Trial worker: the receiver ──
    {
      const { b, p, errs } = await launchAt(seedSrc(variant), { width: W, height: H }, NOW);
      await login(p, "trial", "trial123"); await gotoMT(p);
      await p.waitForSelector("[data-staff-section]", { timeout: 10000 }).catch(() => {});
      const inAccept = await secHas(p, "To accept", "SN-701");
      if (variant === "pullback") ok(t + "Trial worker: pulled back → SN-701 is not in 'To accept'", !inAccept);
      else ok(t + "Trial worker: SN-701 is in 'To accept' (incoming / waiting)", inAccept);
      ok(t + "Trial worker: no page error", errs.length === 0, errs.join(" | "));
      await b.close();
    }
  }
}
await done({ close: async () => {} });

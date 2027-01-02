// Guided Add user (owner 2027-01-01 09:59 / 10:34: "यूज़र रोल में अच्छे से क्रिएट कर पाऊँ"). LOCAL TEST DATA ONLY.
//   VITE_USE_SUPABASE=false npx vite build --outDir /tmp/dist-e2e && npx vite preview --outDir /tmp/dist-e2e --port 5183 --strictPort &
//   node tests/e2e/user-create-guided.mjs
// At 1366 and 390 (phone, touch), as Super Admin:
//  1. The form opens on "What is this person's job?"; Create is grey (aria-disabled) until a job is picked,
//     and a tap on it shows "Pick what this person does" (never a silent no-op). Role never starts as Admin.
//  2. A Mechanical worker is made in 4 taps: Add User · Department worker · Mechanical · Create
//     (the username is typed; a strong password is filled when the job is picked).
//  3. "This login will be able to:" shows before Create: See Mechanical machines · Accept · Finish & Transfer · Hold.
//  4. Saved as Department Staff + Mechanical (the existing role); Admin card shows a red Full access warning.
//  6. Every saved role is a card: a Store login and a custom-role (Quality Inspector) login are made the same way.
//  5. Other role starts on "Pick a role…", not Admin; password rules show only while typing; tabs and
//     Generate strong password are >= 44 px; no sideways scroll on the phone.
import fs from "fs";
import { launch, seedBase, loginAdmin, makeOk, settle } from "./lib/helpers.mjs";
import { DEFAULT_ROLES } from "../../src/auth/authStore.js";
// Owner 2027-01-01 11:01: every role the org has is a card — built-in AND custom (made in Role Management).
const QC = { label: "Quality Inspector", icon: "Q", color: "#0e7490", badge: "QC", description: "Checks machines in Trial and writes the report.",
  pages: ["machines", "reports"], actions: { machines: { accept: true, finishTransfer: false } } };
const ROLES = { ...DEFAULT_ROLES, qc_inspector: QC };
const seed = `(${seedBase})(); localStorage.setItem("erp_roles", ${JSON.stringify(JSON.stringify(ROLES))});`;
const SHOTS = process.env.SHOT_DIR || "/tmp/user-role-0101";
fs.mkdirSync(SHOTS, { recursive: true });
const { ok, done } = makeOk();
let lastB = null;

for (const [w, h, phone] of [[1366, 900, false], [390, 844, true]]) {
  const tag = `${w}`;
  const { b, p, errs } = await launch(seed, { width: w, height: h });
  if (lastB) await lastB.close(); lastB = b;
  await loginAdmin(p);
  let taps = 0;
  const tap = async (loc) => { taps++; await loc.click(); await settle(p, 500, 120); };
  // Open User Management (sidebar on laptop, More sheet on phone).
  if (phone && await p.locator("[data-nav-more]").count()) { await p.locator("[data-nav-more]").click(); await settle(p, 500); }
  await p.locator("aside button, nav button, button, a").filter({ hasText: /^\s*User Management/ }).first().click(); await settle(p, 1000);
  taps = 0;
  await tap(p.getByRole("button", { name: /Add User/ }).first());
  const f = p.locator("form");
  ok(`${tag}: form opens on "By job" with the job question`, await f.getByRole("tab", { name: "By job" }).getAttribute("aria-selected") === "true" && await f.getByText("What is this person's job?").count() === 1);
  const create = f.locator("[data-create-user]");
  ok(`${tag}: Create is grey until a job is picked`, await create.getAttribute("aria-disabled") === "true");
  const cards = await f.locator("[data-job]").evaluateAll((els) => els.map((e) => e.getAttribute("data-job")));
  ok(`${tag}: job cards Department worker, head, Store, Purchase, Production Head, Admin (Super Admin)`, cards.join(",") === "worker,head,store,purchase,prodhead,admin,role:qc_inspector", cards.join(","));
  ok(`${tag}: password rules hidden before typing`, await f.locator("[data-password-rules]").count() === 0);
  // 2027-01-02 (CI flake "43.34 / 43.99", owner 12:01): the dialog opens with a short scale-in (v2-pop), and a box
  // measured during it is ~1.5% short. Measure once every finite animation on the form or its dialog has finished.
  await f.first().evaluate((el) => Promise.race([
    Promise.all(document.getAnimations().filter((a) => a.effect && a.effect.target instanceof Element && (a.effect.target.contains(el) || el.contains(a.effect.target))
      && a.effect.getComputedTiming().iterations !== Infinity).map((a) => a.finished.catch(() => {}))),
    new Promise((r) => setTimeout(r, 3000)),
  ]));
  const tabH = await f.locator(".um-tab").first().boundingBox(), genH = await f.getByRole("button", { name: "Generate strong password" }).boundingBox();
  ok(`${tag}: tabs and Generate strong password are >= 44 px tall`, tabH.height >= 43.5 && genH.height >= 43.5, `${tabH.height} / ${genH.height}`);
  const minFont = await f.evaluate((el) => Math.min(...[...el.querySelectorAll("*")].filter((n) => n.childNodes.length && [...n.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim()) && n.offsetParent).map((n) => parseFloat(getComputedStyle(n).fontSize))));
  ok(`${tag}: no text under 12 px in the form`, minFont >= 12, String(minFont));
  await p.screenshot({ path: `${SHOTS}/${tag}-1-job-question.png` });

  // Tap Create without a job: the job cards turn red and say what is missing. (Not counted: a check, not the flow.)
  await create.click({ force: true }); await settle(p, 500, 120);   // aria-disabled: Playwright won't tap it unforced; a finger does
  ok(`${tag}: tapping grey Create says "Pick what this person does"`, await f.getByText("Pick what this person does").count() === 1);

  // Admin: red Full access warning, then switch away.
  await f.locator("[data-job=admin]").click(); await settle(p, 400, 120);
  ok(`${tag}: Admin shows a red "Full access" warning`, await f.locator("[data-full-access]").count() === 1 && /Full access/.test(await f.locator("[data-login-can]").innerText()));
  await p.screenshot({ path: `${SHOTS}/${tag}-2-admin-warning.png` });

  // Other role: never starts on Admin.
  await f.getByRole("tab", { name: "Other role" }).click(); await settle(p, 300, 100);
  const sel = await f.locator("#um-role").evaluate((s) => s.options[s.selectedIndex]?.text);
  ok(`${tag}: Other role starts on "Pick a role…", not Admin`, sel === "Pick a role…", sel);
  await f.getByRole("tab", { name: "Department Staff" }).click(); await settle(p, 300, 100);
  ok(`${tag}: Department Staff tab still there`, await f.locator("[role=radio]", { hasText: /^Mechanical$/ }).count() === 1);
  await f.locator("#um-pw-1").fill(""); await f.locator("#um-pw-2").fill("");   // the Admin pick filled a password
  ok(`${tag}: empty password box shows no rules`, await f.locator("[data-password-rules]").count() === 0);
  await f.locator("#um-pw-1").fill("abc1234");
  ok(`${tag}: password rules show once typing starts`, await f.locator("[data-password-rules]").count() === 1);
  await f.locator("#um-pw-1").fill(""); await f.locator("#um-pw-2").fill("");
  await f.getByRole("tab", { name: "By job" }).click(); await settle(p, 300, 100);

  // The flow: Department worker · Mechanical · (type username) · Create.
  const uname = `mech${w}`;
  const flowStart = taps;   // Add User was tap 1; the tab check above is not part of the real flow
  await tap(f.locator("[data-job=worker]"));
  await tap(f.locator("[data-job-dept=Mechanical]"));
  await f.locator("#um-username").fill(uname);
  const can = await f.locator("[data-login-can]").innerText();
  ok(`${tag}: summary "This login will be able to:" before Create`, /This login will be able to:/.test(can) && /See Mechanical machines/.test(can) && /Accept/.test(can) && /Finish & Transfer/.test(can) && /Hold/.test(can) && /Report issue/.test(can), can.replace(/\n/g, " | "));
  ok(`${tag}: summary does not promise pages the role lacks`, !/Order Pipeline|Vendors|Item Master/.test(can));
  ok(`${tag}: a strong password is filled in and shown`, /^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/.test(await f.locator("#um-pw-1").inputValue()) && await f.locator("#um-pw-1").getAttribute("type") === "text");
  ok(`${tag}: Create is ready (not grey) once the job is picked`, (await create.getAttribute("aria-disabled")) === null);
  if (phone) ok(`${tag}: no sideways scroll`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await f.locator("[data-login-can]").scrollIntoViewIfNeeded();
  await p.screenshot({ path: `${SHOTS}/${tag}-3-mechanical-summary.png` });
  await tap(create);
  const totalTaps = 1 + (taps - flowStart);
  ok(`${tag}: Mechanical worker created in <= 4 taps (Add User, job, department, Create)`, totalTaps <= 4, String(totalTaps));
  const card = p.getByRole("dialog", { name: "Login ready" });
  ok(`${tag}: Login ready card shows the new login`, (await card.locator("[data-cred=username]").innerText()) === uname);
  await p.screenshot({ path: `${SHOTS}/${tag}-4-login-ready.png` });
  const saved = await p.evaluate((u) => JSON.parse(localStorage.getItem("erp_users")).find((x) => x.username === u), uname);
  ok(`${tag}: saved as Department Staff, Mechanical, Active (existing role)`, saved && saved.role === "dept_staff" && saved.status === "active" && saved.departments.join() === "Mechanical", JSON.stringify(saved && { role: saved.role, d: saved.departments }));

  // Add another: Department head of two departments → Production with both.
  await p.waitForTimeout(500);   // the Login ready card ignores taps for 0.45 s (double-tap guard)
  await card.getByRole("button", { name: "Add another" }).click(); await settle(p, 500, 120);
  await f.locator("[data-job=head]").click(); await settle(p, 300, 100);
  await f.locator("[data-job-dept=Assembly]").click(); await f.locator("[data-job-dept=Mechanical]").click(); await settle(p, 300, 100);
  ok(`${tag}: head summary names both departments`, /See Assembly and Mechanical machines/.test(await f.locator("[data-login-can]").innerText()));
  await f.locator("#um-username").fill(`head${w}`);
  await create.click(); await settle(p, 800, 150);
  const head = await p.evaluate((u) => JSON.parse(localStorage.getItem("erp_users")).find((x) => x.username === u), `head${w}`);
  ok(`${tag}: head saved as Production with Assembly + Mechanical`, head && head.role === "Production" && [...head.departments].sort().join() === "Assembly,Mechanical", JSON.stringify(head && { role: head.role, d: head.departments }));

  // Store login (built-in card) and a custom-role login (Role Management card), same flow + summary.
  const makeVia = async (job, uname, depts = []) => {
    await p.getByRole("button", { name: /Add User/ }).first().click(); await settle(p, 500, 120);
    await f.locator(`[data-job="${job}"]`).click(); await settle(p, 300, 100);
    for (const d of depts) await f.locator(`[data-job-dept=${d}]`).click();
    await f.locator("#um-username").fill(uname);
    const sum = await f.locator("[data-login-can]").innerText();
    await p.screenshot({ path: `${SHOTS}/${tag}-5-${job.replace(/\W/g, "")}-summary.png` });
    await create.click(); await settle(p, 800, 150);
    const c = p.getByRole("dialog", { name: "Login ready" });
    if (await c.count()) { await p.waitForTimeout(500); await c.getByRole("button", { name: "Done" }).click(); }
    await settle(p, 400, 100);
    return { sum, u: await p.evaluate((u) => JSON.parse(localStorage.getItem("erp_users")).find((x) => x.username === u), uname) };
  };
  const card2 = p.getByRole("dialog", { name: "Login ready" }); if (await card2.count()) { await p.waitForTimeout(500); await card2.getByRole("button", { name: "Done" }).click(); }
  const st = await makeVia("store", `store${w}`);
  ok(`${tag}: Store summary shows its pages`, /Open Item Master/.test(st.sum) && /Store Manager/.test(st.sum), st.sum.replace(/\n/g, " | "));
  ok(`${tag}: Store login saved as Store Manager`, st.u && st.u.role === "Store Manager", JSON.stringify(st.u && st.u.role));
  const qc = await makeVia("role:qc_inspector", `qc${w}`, ["Trial"]);
  ok(`${tag}: custom role card shows its own summary`, /Quality Inspector/.test(qc.sum) && /See Trial machines/.test(qc.sum) && /Accept/.test(qc.sum) && /Open Machine Reports/.test(qc.sum) && !/Finish & Transfer/.test(qc.sum), qc.sum.replace(/\n/g, " | "));
  ok(`${tag}: custom-role login saved with its role + department`, qc.u && qc.u.role === "qc_inspector" && qc.u.departments.join() === "Trial", JSON.stringify(qc.u && { r: qc.u.role, d: qc.u.departments }));
  ok(`${tag}: no page errors`, errs.length === 0, errs.join(" | "));
}
await done(lastB);

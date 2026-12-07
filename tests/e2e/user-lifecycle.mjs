// Local-mode UI test (no Supabase) — fix/user-management-pro, 2026-12-07.
// One login's whole life, as the Super Admin does it on the User Management page:
//   create → the person signs in → Reset PW → old password refused, new one works
//   → Disable → sign-in refused ("Account disabled") → Enable → Delete → refused.
// Plus: the form refuses what the server would refuse, and a double click on
// "Create User" makes ONE login.
//   VITE_USE_SUPABASE=false npx vite build --outDir /tmp/dist-e2e && npx vite preview --outDir /tmp/dist-e2e --port 5183 --strictPort &
//   node tests/e2e/user-lifecycle.mjs        LOCAL TEST DATA ONLY
import pw from "/usr/local/lib/node_modules_global/playwright/index.js";
const BASE = process.env.E2E_BASE || "http://localhost:5183/";
const b = await pw.chromium.launch({ args: ["--no-sandbox", "--disable-dev-shm-usage"] });
const res = []; const ok = (n, c, note = "") => { res.push(!!c); console.log(`${c ? "PASS" : "FAIL"}  ${n}${note ? " — " + note : ""}`); };
const seed = () => { localStorage.clear(); localStorage.setItem("erp_users", JSON.stringify([
  { id: "super_admin_001", username: "admin", password: btoa("admin123"), fullName: "Super Admin", role: "super_admin", status: "active" }])); };
const login = async (p, u, pass) => {
  await p.locator("#login-username").fill(u); await p.locator("#login-password").click(); await p.locator("#login-password").fill(pass);
  await p.getByRole("button", { name: "Sign In" }).click(); await p.waitForTimeout(1200);
};
const signedIn = async (p) => (await p.locator("#login-username").count()) === 0;
const loginError = async (p) => ((await p.locator(".lg-error, [role=alert]").allInnerTexts()).join(" | "));

// The person at another PC: a fresh browser with the Super Admin's saved user list.
async function tryLogin(adminPage, u, pass) {
  const users = await adminPage.evaluate(() => localStorage.getItem("erp_users"));
  const ctx = await b.newContext({ viewport: { width: 1280, height: 860 } });
  const p = await ctx.newPage();
  await p.goto(BASE, { waitUntil: "networkidle" });
  await p.evaluate((us) => { localStorage.clear(); localStorage.setItem("erp_users", us); }, users);
  await p.reload({ waitUntil: "networkidle" });
  await login(p, u, pass);
  const result = { in: await signedIn(p), error: await loginError(p) };
  await ctx.close();
  return result;
}

const p = await (await b.newContext({ viewport: { width: 1400, height: 900 } })).newPage();
const pageErrors = []; p.on("pageerror", (e) => pageErrors.push(String(e)));
await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
await login(p, "admin", "admin123");
await p.locator("button, a").filter({ hasText: /User Management|Users/ }).first().click(); await p.waitForTimeout(800);
const row = (u) => p.locator("tr").filter({ has: p.locator("div.font-mono", { hasText: new RegExp(`^${u}$`) }) });
const openAdd = async () => { await p.getByRole("button", { name: /Add (New )?User|\+ Add/ }).first().click(); await p.waitForTimeout(300); return p.locator("form"); };
const fillPw = async (f, a, c = a) => { const ins = await f.locator("input[type=password]").all(); await ins[0].fill(a); if (ins[1]) await ins[1].fill(c); };

// ── 1. The form refuses what the server would refuse ────────────────────────
let f = await openAdd();
await f.locator("input").first().fill("k"); await fillPw(f, "first-pass1");
await f.locator("[role=radio]", { hasText: /^Assembly$/ }).click();
await f.getByRole("button", { name: "Create User" }).click(); await p.waitForTimeout(300);
ok("1-character username refused under Username", (await f.getByText("Username must be at least 2 characters").count()) === 1);
await f.locator("input").first().fill("kiran."); await f.getByRole("button", { name: "Create User" }).click(); await p.waitForTimeout(300);
ok("username ending with a dot refused", (await f.getByText("Username cannot end with a dot").count()) === 1);
await f.locator("input").first().fill("Kiran Patel");
ok("typing 'Kiran Patel' keeps only allowed characters", (await f.locator("input").first().inputValue()) === "kiranpatel");
await f.locator("input").first().fill("kiran"); await fillPw(f, "first-pass1 ");
await f.getByRole("button", { name: "Create User" }).click(); await p.waitForTimeout(300);
ok("password ending with a space refused", (await f.getByText("Password cannot start or end with a space").count()) === 1);
await fillPw(f, "first-pass1", "first-pass2"); await f.getByRole("button", { name: "Create User" }).click(); await p.waitForTimeout(300);
ok("mismatched confirm refused", (await f.getByText("Passwords do not match").count()) === 1);

// ── 2. Create (double click → one login) ─────────────────────────────────────
await fillPw(f, "first-pass1");
await f.getByRole("button", { name: "Create User" }).dblclick(); await p.waitForTimeout(600);
const saved = await p.evaluate(() => JSON.parse(localStorage.getItem("erp_users")));
ok("double click on Create User makes ONE login", saved.filter((u) => u.username === "kiran").length === 1);
const k = saved.find((u) => u.username === "kiran");
ok("saved as Department Staff, Active, Assembly", k && k.role === "dept_staff" && k.status === "active" && k.departments?.[0] === "Assembly");
ok("the new login shows in the list at once", (await row("kiran").count()) === 1);
f = await openAdd();
await f.locator("input").first().fill("kiran"); await fillPw(f, "other-pass1");
await f.locator("[role=radio]", { hasText: /^Trial$/ }).click();
await f.getByRole("button", { name: "Create User" }).click(); await p.waitForTimeout(300);
ok("duplicate username refused with a clear message", (await f.getByText(/Username "kiran" is already taken/).count()) === 1);
await p.keyboard.press("Escape"); await p.waitForTimeout(200);

// ── 3. The person signs in (any case / spaces) ──────────────────────────────
let r = await tryLogin(p, " Kiran ", "first-pass1");
ok("new login signs in (typed ' Kiran ')", r.in, r.error);

// ── 4. Reset password ────────────────────────────────────────────────────────
await row("kiran").getByRole("button", { name: "Reset PW" }).click(); await p.waitForTimeout(300);
const dlg = p.getByRole("dialog", { name: "Reset password" });
const rp = await dlg.locator("input[type=password]").all();
await rp[0].fill("second-pass2"); await rp[1].fill("second-pass2");
await dlg.getByRole("button", { name: "Reset Password" }).click(); await p.waitForTimeout(500);
ok("Reset Password popup closes after saving", (await p.getByRole("dialog", { name: "Reset password" }).count()) === 0);
r = await tryLogin(p, "kiran", "first-pass1");
ok("old password refused after reset", !r.in && /Invalid username or password/.test(r.error), r.error);
r = await tryLogin(p, "kiran", "second-pass2");
ok("new password works after reset", r.in, r.error);

// ── 5. Disable → refused with a clear reason; Enable → works again ──────────
await row("kiran").getByRole("button", { name: "Disable" }).click(); await p.waitForTimeout(400);
ok("row shows Disabled", (await row("kiran").getByText("Disabled").count()) === 1);
r = await tryLogin(p, "kiran", "second-pass2");
ok("disabled login refused: 'Account disabled'", !r.in && /Account disabled/.test(r.error), r.error);
r = await tryLogin(p, "kiran", "wrong-pass9");
ok("disabled login + wrong password says only 'Invalid username or password'", !r.in && /Invalid username or password/.test(r.error), r.error);
await row("kiran").getByRole("button", { name: "Enable" }).click(); await p.waitForTimeout(400);
r = await tryLogin(p, "kiran", "second-pass2");
ok("enabled again: signs in", r.in, r.error);

// ── 6. Delete → gone, sign-in refused ───────────────────────────────────────
await row("kiran").getByRole("button", { name: "Delete" }).click(); await p.waitForTimeout(300);
await p.getByRole("alertdialog").getByRole("button", { name: "Delete" }).dblclick(); await p.waitForTimeout(500);
ok("deleted login leaves the list", (await row("kiran").count()) === 0);
r = await tryLogin(p, "kiran", "second-pass2");
ok("deleted login refused", !r.in, r.error);

// ── 7. Edit: own role cannot be changed; no Status for yourself ─────────────
await row("admin").getByRole("button", { name: "Edit" }).click(); await p.waitForTimeout(300);
const ef = p.locator("form");
ok("own role select is locked", await ef.locator("select").first().isDisabled());
ok("no Status select for your own login", (await ef.getByText(/^Status$/).count()) === 0);
await p.keyboard.press("Escape");

ok("no page errors", pageErrors.length === 0, pageErrors.join(" | "));
await b.close();
const bad = res.filter((x) => !x).length; console.log(`\n${res.length - bad}/${res.length} passed`); process.exit(bad ? 1 : 0);

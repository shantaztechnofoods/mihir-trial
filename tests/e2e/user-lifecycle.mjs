// Local-mode UI test (no Supabase) — fix/user-management-pro, 2026-12-07.
// One login's whole life, as the Super Admin does it on the User Management page:
//   create → the person signs in → Reset PW → old password refused, new one works
//   → Disable → sign-in refused ("Account disabled") → Enable → Delete → refused.
// Plus: the form refuses what the server would refuse, and a double click on
// "Create User" makes ONE login.
// feat/user-mgmt-world-class: username rules tick live, Generate + strength bar +
// show/hide, "Copy username + password" (read back from the clipboard), the
// login details shown once, Reset = enter → confirm naming the user → done,
// Disable / Enable / Delete each ask first and name the person.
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

const adminCtx = await b.newContext({ viewport: { width: 1400, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] });
const p = await adminCtx.newPage();
const clip = () => p.evaluate(() => navigator.clipboard.readText()).catch((e) => "ERR " + e);
const pageErrors = []; p.on("pageerror", (e) => pageErrors.push(String(e)));
await p.goto(BASE, { waitUntil: "networkidle" }); await p.evaluate(seed); await p.reload({ waitUntil: "networkidle" });
await login(p, "admin", "admin123");
await p.locator("button, a").filter({ hasText: /User Management|Users/ }).first().click(); await p.waitForTimeout(800);
const row = (u) => p.locator("tr").filter({ has: p.locator("div.font-mono", { hasText: new RegExp(`^${u}$`) }) });
// 2027-01-01: the form opens on "By job"; this suite tests the Department Staff tab (kept).
const openAdd = async () => { await p.getByRole("button", { name: /Add (New )?User|\+ Add/ }).first().click(); await p.waitForTimeout(300); const fm = p.locator("form"); await fm.getByRole("tab", { name: "Department Staff" }).click(); return fm; };
const fillPw = async (f, a, c = a) => { const ins = await f.locator("input[type=password]").all(); await ins[0].fill(a); if (ins[1]) await ins[1].fill(c); };

// ── 1. The form refuses what the server would refuse ────────────────────────
let f = await openAdd();
const rule = (id) => f.locator(`[data-rule=${id}]`).getAttribute("data-ok");
await f.locator("input").first().fill("k");
ok("username rules tick live: 'k' is too short", (await rule("length")) === "0" && (await rule("start")) === "1");
await f.locator("input").first().fill("admin");
ok("username rules: 'admin' is already used", (await rule("free")) === "0" && (await rule("length")) === "1");
await f.locator("input").first().fill("kiran");
ok("username rules: 'kiran' ticks all five", (await f.locator("[data-rule][data-ok='1']").count()) === 5);
// Generate strong password: fills both boxes, shows it, bar says Strong
await f.getByRole("button", { name: "Generate strong password" }).click(); await p.waitForTimeout(150);
const g1 = await f.locator("#um-pw-1").inputValue(), g2 = await f.locator("#um-pw-2").inputValue();
ok("Generate fills password + confirm with the same strong password", /^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/.test(g1) && g1 === g2, g1);
ok("generated password is shown (type=text) and the bar says Strong", (await f.locator("#um-pw-1").getAttribute("type")) === "text" && /Strong/.test(await f.locator(".um-strength").innerText()));
await f.getByRole("button", { name: "Hide password" }).click();
ok("show / hide toggles the password boxes", (await f.locator("#um-pw-1").getAttribute("type")) === "password");
await f.getByRole("button", { name: "Copy username + password" }).click(); await p.waitForTimeout(200);
const c1 = await clip();
ok("'Copy username + password' copies both", c1.includes("Username: kiran") && c1.includes(`Password: ${g1}`), c1.replace(/\n/g, " | "));
await f.locator("#um-pw-1").fill("abc");
ok("strength bar: 'abc' is Too short", /Too short/.test(await f.locator(".um-strength").innerText()));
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
const card = p.getByRole("dialog", { name: "Login ready" });
ok("success card shows the login details once", (await card.locator("[data-cred=username]").innerText()) === "kiran" && (await card.locator("[data-cred=password]").innerText()) === "first-pass1");
await card.getByRole("button", { name: "Copy username + password" }).click(); await p.waitForTimeout(200);
ok("success card copies username + password", (await clip()).includes("Password: first-pass1"));
ok("copy button says Copied", /Copied/.test(await card.locator("[data-copy-login]").innerText()));
await card.getByRole("button", { name: "Done" }).click(); await p.waitForTimeout(200);
ok("Done closes the card (password no longer on screen)", (await p.getByText("first-pass1").count()) === 0);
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
await row("kiran").getByRole("button", { name: "Reset password" }).click(); await p.waitForTimeout(300);
const dlg = p.getByRole("dialog", { name: "Reset password" });
ok("Reset names the user", /New password for kiran/.test(await dlg.innerText()));
await dlg.getByRole("button", { name: "Generate strong password" }).click(); await p.waitForTimeout(100);
const rg = await dlg.locator("#um-rpw-1").inputValue();
ok("Reset: Generate fills both boxes", /^[A-Z][a-z]+-[A-Z][a-z]+-\d{4}$/.test(rg) && rg === await dlg.locator("#um-rpw-2").inputValue(), rg);
await dlg.getByRole("button", { name: "Hide password" }).click();
let rp = await dlg.locator("input[type=password]").all();
await rp[0].fill("second-pass2"); await rp[1].fill("second-passX");
await dlg.getByRole("button", { name: "Next: confirm" }).click(); await p.waitForTimeout(200);
ok("Reset: mismatch stops at step 1", (await dlg.getByText("Passwords do not match").count()) === 1);
await rp[1].fill("second-pass2");
await dlg.getByRole("button", { name: "Next: confirm" }).click(); await p.waitForTimeout(200);
ok("Reset confirm step names the user and changes nothing yet", /Change kiran's password\?/.test(await dlg.innerText()) && (await tryLogin(p, "kiran", "first-pass1")).in);
await dlg.getByRole("button", { name: "Back" }).click(); await p.waitForTimeout(150);
ok("Back returns to the password step with the password kept", (await dlg.locator("#um-rpw-1").inputValue()) === "second-pass2");
await dlg.getByRole("button", { name: "Next: confirm" }).click(); await p.waitForTimeout(150);
await dlg.getByRole("button", { name: "Yes, change password" }).dblclick(); await p.waitForTimeout(500);
ok("Reset done: new login details shown once", /Password changed/.test(await dlg.innerText()) && (await dlg.locator("[data-cred=password]").innerText()) === "second-pass2");
await dlg.getByRole("button", { name: "Copy username + password" }).click(); await p.waitForTimeout(200);
ok("Reset done: copy gives username + new password", (await clip()).includes("Username: kiran\nPassword: second-pass2"));
await dlg.getByRole("button", { name: "Done" }).click(); await p.waitForTimeout(300);
ok("Reset Password popup closes after Done", (await p.getByRole("dialog", { name: "Reset password" }).count()) === 0);
r = await tryLogin(p, "kiran", "first-pass1");
ok("old password refused after reset: 'Wrong username or password'", !r.in && /Wrong username or password/.test(r.error), r.error);
r = await tryLogin(p, "kiran", "second-pass2");
ok("new password works after reset", r.in, r.error);

// ── 5. Disable → refused with a clear reason; Enable → works again ──────────
await row("kiran").getByRole("button", { name: "Disable" }).click(); await p.waitForTimeout(300);
let sc = p.locator("[data-status-confirm]");
ok("Disable asks first, naming the user and what happens", /Disable kiran\?/.test(await sc.innerText()) && /signed out on all devices and cannot log in/.test(await sc.innerText()));
await sc.getByRole("button", { name: "Cancel" }).click(); await p.waitForTimeout(200);
ok("Cancel: still Active", (await sc.count()) === 0 && (await row("kiran").getByText("Active").count()) === 1);
await row("kiran").getByRole("button", { name: "Disable" }).click(); await p.waitForTimeout(200);
await p.keyboard.press("Escape"); await p.waitForTimeout(150);
ok("Esc: still Active", (await sc.count()) === 0 && (await row("kiran").getByText("Active").count()) === 1);
await row("kiran").getByRole("button", { name: "Disable" }).click(); await p.waitForTimeout(200);
await sc.getByRole("button", { name: "Disable login" }).dblclick(); await p.waitForTimeout(400);
ok("row shows Disabled", (await row("kiran").getByText("Disabled").count()) === 1);
ok("one status change for a double click (one user_disabled audit entry)", await p.evaluate(() => JSON.parse(localStorage.getItem("erp_audit_log") || localStorage.getItem("erp_audit") || "[]").filter((a) => a.type === "user_disabled").length) === 1);
r = await tryLogin(p, "kiran", "second-pass2");
ok("disabled login refused: 'Account disabled'", !r.in && /Account disabled/.test(r.error), r.error);
r = await tryLogin(p, "kiran", "wrong-pass9");
ok("disabled login + wrong password says only 'Wrong username or password'", !r.in && /Wrong username or password/.test(r.error) && !/disabled/i.test(r.error), r.error);
await row("kiran").getByRole("button", { name: "Enable" }).click(); await p.waitForTimeout(300);
ok("Enable asks first, naming the user", /Enable kiran\?/.test(await sc.innerText()) && /can log in again/.test(await sc.innerText()));
await sc.getByRole("button", { name: "Enable login" }).click(); await p.waitForTimeout(400);
r = await tryLogin(p, "kiran", "second-pass2");
ok("enabled again: signs in", r.in, r.error);

// ── 6. Delete → gone, sign-in refused ───────────────────────────────────────
await row("kiran").getByRole("button", { name: "Delete" }).click(); await p.waitForTimeout(300);
const dd = p.getByRole("alertdialog", { name: "Delete user?" });
ok("Delete asks first, naming the user and pointing to Disable", /Delete kiran\?/.test(await dd.innerText()) && /cannot be undone/.test(await dd.innerText()) && /Use Disable/.test(await dd.innerText()));
await dd.getByRole("button", { name: "Delete", exact: true }).dblclick(); await p.waitForTimeout(500);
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

// Login ease (owner 2026-12-09 11:29 IST): Caps Lock note, remembered username,
// shake on a wrong login, busy Sign In button. UI only — the auth call is unchanged.
// The browser behaviour is checked in tests/e2e/login-ease.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root  = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const login = fs.readFileSync(path.join(root, "src/app/LoginPage.jsx"), "utf8");
const css   = fs.readFileSync(path.join(root, "src/world-ui.css"), "utf8");
const boot  = fs.readFileSync(path.join(root, "scripts/vite-login-boot.mjs"), "utf8");
const submit = login.slice(login.indexOf("const handleSubmit"), login.indexOf("const focusOn"));

test("Caps Lock: a note 'Caps Lock is on' under the password, from getModifierState('CapsLock') on key events, announced (status, not alert: 'form [role=alert]' stays the error box for the e2e helpers)", () => {
  assert.match(login, /getModifierState\("CapsLock"\)/);
  assert.match(login, /onKeyDown=\{onCapsKey\} onKeyUp=\{onCapsKey\}/);
  assert.match(login, /\{capsOn && \(\s*<p id="login-caps" role="status" aria-live="polite"[^>]*>[\s\S]{0,120}<span>Caps Lock is on<\/span>/);
  // it sits in the password field, after the password box
  assert.ok(login.indexOf('id="login-caps"') > login.indexOf('id="login-password"'));
  assert.match(login, /aria-describedby=\{capsOn \? "login-caps" : undefined\}/);
});

test("password is never written to storage (only the username is remembered)", () => {
  const writes = [...login.matchAll(/(localStorage|sessionStorage)\.setItem\(([^)]*)\)/g)];
  assert.equal(writes.length, 1, "LoginPage writes exactly one storage key");
  assert.match(writes[0][0], /^localStorage\.setItem\(REMEMBER_USER_KEY, name\)$/);
  assert.doesNotMatch(login, /saveRememberedUser\([^)]*pass/i);
  assert.doesNotMatch(login, /sessionStorage/);
  assert.doesNotMatch(login, /REMEMBER_USER_KEY[^;\n]*password/i);
  // the boot script (index.html) only reads the remembered username
  assert.doesNotMatch(boot, /setItem\(/);
  assert.match(boot, /localStorage\.getItem\("erp_login_username"\)/);
  assert.match(login, /REMEMBER_USER_KEY = "erp_login_username"/);
});

test("username is saved only after a successful sign-in, and every storage access is in try/catch", () => {
  const calls = submit.match(/saveRememberedUser\(/g) || [];
  assert.equal(calls.length, 1);
  assert.match(submit, /if \(result\?\.success\) saveRememberedUser\(username\);/);
  assert.ok(submit.indexOf("saveRememberedUser(") > submit.indexOf("await login(username, password)"), "saved after the auth call returns");
  // nowhere else
  assert.equal((login.match(/saveRememberedUser\(/g) || []).length, 1, "the one call after success is the only call");
  for (const fn of ["readRememberedUser", "saveRememberedUser", "forgetRememberedUser"]) {
    const body = login.slice(login.indexOf(`const ${fn} =`), login.indexOf("};", login.indexOf(`const ${fn} =`)));
    assert.match(body, /try \{/, `${fn} is wrapped in try/catch`);
  }
});

test("remembered username pre-fills an empty box only, after the boot copy, with a 'Not you? Clear' link that forgets it", () => {
  assert.match(login, /if \(userRef\.current && !userRef\.current\.value\) userRef\.current\.value = name;/);
  assert.ok(login.indexOf("const name = readRememberedUser()") > login.indexOf("adoptBootAnimations(rootRef.current, boot)"), "runs after the boot takeover");
  assert.match(login, /<span>Not you\?<\/span>\s*<button type="button" onClick=\{clearRemembered\}[^>]*>Clear<\/button>/);
  assert.match(login, /const clearRemembered = \(\) => \{\s*forgetRememberedUser\(\);/);
  assert.match(login, /localStorage\.removeItem\(REMEMBER_USER_KEY\)/);
  assert.match(login, /formRef\.current\?\.reset\(\)/);
  // a failed sign-in still never empties the username (only Clear does, by resetting the form)
  const fail = login.slice(login.indexOf("if (!result?.success)"), login.indexOf("const focusOn"));
  assert.doesNotMatch(fail, /userRef\.current\.value =|reset\(\)|forgetRememberedUser/);
});

test("wrong username / password: the form shakes, the error text is unchanged, reduced motion respected", () => {
  assert.match(login, /"Please enter username and password\."/);
  assert.match(login, /result\?\.error \|\| "Login failed"/);
  assert.match(login, /<div role="alert" className=\{`lg-error/);
  const fail = submit.slice(submit.indexOf("if (!result?.success)"));
  assert.match(fail, /shakeForm\(\)/);
  assert.match(login, /el\.classList\.remove\("is-shake"\); void el\.offsetWidth; el\.classList\.add\("is-shake"\);/);
  assert.match(css, /\.lg-form\.is-shake \{ animation: lg-shake 360ms/);
  const rm = css.slice(css.indexOf("@media (prefers-reduced-motion: reduce) {\n  .lg-spot"));
  assert.match(rm.slice(0, 400), /\.lg-form\.is-shake, \.lg-input\.is-bad \{ animation: none !important; \}/);
});

test("the Sign In button is disabled and busy ('Signing in…' + spinner) while submitting; no added delay", () => {
  assert.match(submit, /if \(loading\) return;/);
  assert.ok(submit.indexOf("setLoading(true)") < submit.indexOf("await login(username, password)"));
  assert.match(login, /type="submit"\s*disabled=\{loading\}\s*aria-busy=\{loading\}/);
  assert.match(login, /\{loading \? <span className="lg-spin" aria-hidden="true" \/> : <LogIn/);
  assert.match(login, /\{loading \? "Signing in…" : "Sign In"\}/);
  assert.doesNotMatch(submit, /setTimeout|await new Promise/);
});

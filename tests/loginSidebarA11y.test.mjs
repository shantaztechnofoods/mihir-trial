// fix/login-sidebar-a11y (2026-12-15). Two small keyboard / screen-reader bugs in the app shell:
//  1. Login: Sign In with an empty box left focus on the Sign In button, and nothing told a
//     screen reader which box was wrong (the red border is visual only). Now the cursor goes to
//     the first empty box, that box (only) is aria-invalid, and the username box points at the
//     error text (aria-describedby). The auth call, the error text and the look are unchanged.
//  2. Sidebar collapsed (icons only): every page button had no accessible name (label hidden,
//     icon aria-hidden), so a screen reader read "button" x 16 and a mouse user got no hint.
//     Collapsed buttons now carry aria-label + title = the page name. Expanded: unchanged.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (f) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const login = read("src/app/LoginPage.jsx");
const submit = login.slice(login.indexOf("const handleSubmit"), login.indexOf("const focusOn"));
const sidebar = read("src/app/layout/Sidebar.jsx");

test("login: an empty box gets the cursor and is named in the error (error text unchanged)", () => {
  const empty = submit.slice(submit.indexOf("if (!username || !password)"), submit.indexOf("loadApp()"));
  assert.match(empty, /"Please enter username and password\."/);
  assert.match(empty, /const empty = \[!username && "user", !password && "pass"\]\.filter\(Boolean\);/);
  assert.match(empty, /fields: empty/);
  assert.match(empty, /\(empty\[0\] === "user" \? userRef\.current : passRef\.current\)\?\.focus\(\);/);
  assert.match(empty, /return;/);
  // the empty check still stops before the auth call
  assert.ok(submit.indexOf("if (!username || !password)") < submit.indexOf("await login("));
});

test("login: aria-invalid marks only the empty box, or both on a refused sign-in; warnings never", () => {
  const m = login.match(/const badField = \(f\) => ([^;]+);/);
  assert.ok(m, "badField helper exists");
  const badField = (error, f) => new Function("error", "f", `return ${m[1]};`)(error, f);
  assert.equal(badField("", "user"), false);
  assert.equal(badField({ code: "empty", tone: "bad", fields: ["pass"] }, "user"), false);
  assert.equal(badField({ code: "empty", tone: "bad", fields: ["pass"] }, "pass"), true);
  assert.equal(badField({ code: "bad_credentials", tone: "bad" }, "user"), true);
  assert.equal(badField({ code: "bad_credentials", tone: "bad" }, "pass"), true);
  assert.equal(badField({ code: "busy", tone: "warn" }, "user"), false);
  assert.match(login, /aria-invalid=\{badField\("user"\) \|\| undefined\}/);
  assert.match(login, /aria-invalid=\{badField\("pass"\) \|\| undefined\}/);
  assert.match(login, /aria-describedby=\{error \? "login-error" : undefined\}/);
  assert.match(login, /<div role="alert" className=\{`lg-error[^`]*`\} id="login-error"/);
});

test("sidebar: collapsed page buttons are named (aria-label + title); expanded unchanged", () => {
  const btn = sidebar.slice(sidebar.indexOf("<button onClick={() => go(item.id)}"));
  const tag = btn.slice(0, btn.indexOf("className="));
  assert.match(tag, /aria-label=\{collapsed \? item\.label : undefined\}/);
  assert.match(tag, /title=\{collapsed \? item\.label : undefined\}/);
  assert.match(tag, /aria-current=\{isActive \? "page" : undefined\}/);
});

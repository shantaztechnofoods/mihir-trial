// My Profile / Change Password pop-ups (sidebar account menu) — a11y + phone fit
// (2026-12-15, fix/profile-dialogs-a11y). Markup only, no save logic.
// Bug: both pop-ups were plain <div>s — no dialog role or name, focus stayed behind them
// (Tab walked into the page underneath), Esc did nothing, the ✕ was an unnamed 18px glyph,
// the labels were not tied to their inputs, and the panel had no max height: at 360x560
// with the phone keyboard up the footer (Save Changes / Update Password) fell off-screen.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/shared/components/UserProfileMenu.jsx", import.meta.url), "utf8");
const body = (name) => {
  const i = src.indexOf(`function ${name}(`);
  assert.ok(i > 0, `${name} exists`);
  const j = src.indexOf("\nfunction ", i + 10);
  return src.slice(i, j < 0 ? undefined : j);
};

test("both pop-ups are named modal dialogs with focus move / trap / restore", () => {
  assert.match(src, /import \{ useDialogFocus \} from "\.\.\/ui\/useDialogFocus\.js";/);
  for (const [fn, id, title] of [["ProfileModal", "profile-dialog-title", "My Profile"], ["ChangePasswordModal", "password-dialog-title", "Change Password"]]) {
    const b = body(fn);
    assert.match(b, /useDialogFocus\(panelRef/, `${fn}: focus managed`);
    assert.match(b, new RegExp(`ref=\\{panelRef\\} role="dialog" aria-modal="true" aria-labelledby="${id}"`), `${fn}: dialog role + name`);
    assert.match(b, new RegExp(`<h3 id="${id}"[^>]*>${title}</h3>`), `${fn}: the title it points to`);
  }
});

test("Esc closes both pop-ups (not while a password save is running)", () => {
  assert.match(src, /function useEscClose\(onClose, blocked = false\)/);
  assert.match(src, /e\.key === "Escape" && !blocked/);
  assert.match(body("ProfileModal"), /useEscClose\(onClose\);/);
  assert.match(body("ChangePasswordModal"), /useEscClose\(onClose, saving\);/);
});

test("the ✕ buttons have a name and a 44px tap area", () => {
  assert.match(src, /aria-label="Close My Profile"\s+className="w-11 h-11/);
  assert.match(src, /aria-label="Close Change Password"\s+className="w-11 h-11/);
  assert.doesNotMatch(src, /<button onClick=\{onClose\} className="text-lg leading-none/, "no unnamed glyph-only ✕ left");
});

test("the panel never grows past the screen: header / scrolling body / footer", () => {
  assert.match(src, /DIALOG_PANEL_STYLE = \{ maxHeight: "calc\(100dvh - 32px\)", display: "flex", flexDirection: "column" \}/);
  for (const fn of ["ProfileModal", "ChangePasswordModal"]) {
    const b = body(fn);
    assert.match(b, /style=\{\{ \.\.\.DIALOG_PANEL_STYLE,/, `${fn}: panel capped`);
    assert.match(b, /overflow-y-auto min-h-0" style=\{\{ flex: "1 1 auto" \}\}/, `${fn}: body scrolls`);
    assert.match(b, /flex gap-2\.5 p-5 flex-shrink-0/, `${fn}: footer stays`);
  }
});

test("every label is tied to its input; errors and success are announced", () => {
  for (const id of ["profile-full-name", "profile-mobile", "profile-username", "profile-role", "pw-current", "pw-new", "pw-confirm"]) {
    assert.match(src, new RegExp(`htmlFor="${id}"`), `${id}: label`);
    assert.match(src, new RegExp(`<input id="${id}"`), `${id}: input`);
  }
  const pw = body("ChangePasswordModal");
  assert.match(pw, /<div role="alert" className="px-3 py-2 rounded-lg text-\[12px\]"/);
  assert.match(pw, /<div className="px-5 py-10 text-center" role="status">/);
});

test("the account-menu trigger says whether it is open, and has a name when the sidebar is collapsed", () => {
  assert.match(src, /aria-expanded=\{isOpen\}/);
  assert.match(src, /aria-label=\{collapsed \? `\$\{displayName\}, \$\{roleLabel\}: account menu` : undefined\}/);
});

test("closing either pop-up gives focus back to the account-menu button (the opener menu item is gone)", () => {
  assert.match(src, /const anyDialogOpen = showProfileModal \|\| showPasswordModal;/);
  assert.match(src, /if \(hadDialog\.current && !anyDialogOpen\) \{ try \{ triggerRef\.current\?\.focus\(\{ preventScroll: true \}\); \}/);
  // the hook runs before the early `if (!currentUser) return null` (rules of hooks)
  assert.ok(src.indexOf("const anyDialogOpen") < src.indexOf("if (!currentUser) return null;"));
});

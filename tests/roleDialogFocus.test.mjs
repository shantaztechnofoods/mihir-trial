// fix/roles-dialog-focus (2026-12-15): Role Management's pop-ups (role editor, "Reset all
// roles?", "Delete role?") were plain role="dialog" divs without focus handling: focus stayed on
// the page behind the backdrop, Tab walked through hidden page buttons, and on close focus was
// lost. Their Role Label / Role Key / Badge Text labels were not bound to the inputs, and the
// Role Key error was not linked to its field. They now use useDialogFocus (like every other ERP
// pop-up) through RoleDialog, and the labels / error are bound. No permission or save logic changes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loadJsx } from "./helpers/renderJsx.mjs";

const SRC = readFileSync(new URL("../src/modules/users-roles/RoleManagementPage.jsx", import.meta.url), "utf8");

test("RoleDialog renders a modal dialog with its name and keeps extra attributes", async () => {
  const { render, R } = await loadJsx({ R: "src/modules/users-roles/RoleManagementPage.jsx" });
  const h = render(R.RoleDialog, { role: "alertdialog", label: "Delete role?", "data-reset-roles-confirm": "", className: "fixed", children: "x" });
  assert.match(h, /role="alertdialog"/);
  assert.match(h, /aria-modal="true"/);
  assert.match(h, /aria-label="Delete role\?"/);
  assert.match(h, /data-reset-roles-confirm=""/);
  assert.match(h, /class="fixed"/);
});

test("RoleDialog moves focus in, traps Tab and restores focus (useDialogFocus)", () => {
  assert.match(SRC, /import \{ useDialogFocus \} from "\.\.\/\.\.\/shared\/ui\/useDialogFocus\.js";/);
  assert.match(SRC, /function RoleDialog\([^)]*\) \{\s*const ref = useRef\(null\);\s*useDialogFocus\(ref\);/);
});

test("all three Role Management pop-ups use RoleDialog; no bare aria-modal div is left", () => {
  assert.match(SRC, /<RoleDialog role="dialog" label=\{isNew \? "New role" : `Edit role \$\{editForm\.label\}`\}/);
  assert.match(SRC, /<RoleDialog role="alertdialog" label="Reset all roles\?" data-reset-roles-confirm/);
  assert.match(SRC, /<RoleDialog role="alertdialog" label="Delete role\?"/);
  const bare = SRC.split("\n").filter((l) => /<div[^>]*aria-modal="true"/.test(l) && !/<div ref=\{ref\} role=\{role\}/.test(l));
  assert.deepEqual(bare, [], "every aria-modal pop-up on this page goes through RoleDialog");
  // autoFocus inside a pop-up runs before the hook and would make the hook remember the
  // pop-up's own button as the opener, so focus could not go back on close.
  assert.doesNotMatch(SRC, /setResetConfirm\(false\)\} autoFocus/);
});

test("role form labels are bound to their inputs and the key error is linked", () => {
  for (const id of ["re-role-label", "re-role-key", "re-role-badge"]) {
    assert.match(SRC, new RegExp(`htmlFor="${id}"`), `label for ${id}`);
    assert.match(SRC, new RegExp(`<input id="${id}"`), `input ${id}`);
  }
  assert.match(SRC, /aria-invalid=\{keyErr \? true : undefined\} aria-describedby=\{keyErr \? "re-role-key-err" : undefined\}/);
  assert.match(SRC, /<div id="re-role-key-err" role="alert"/);
});

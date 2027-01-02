// tests/adminPhoneFold.test.mjs — Admin / Super Admin phone folds (owner 2027-01-02 11:41, feat/admin-phone-compact).
// NEVER AGAIN: a jump into a folded section must open it (else "My work today → Racks to fill" would scroll nowhere);
// the folds exist only for an admin at phone width; the page code only ADDS a bar inside its sections.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { openFoldOf } from "../src/modules/machine-tracker/mtJump.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// A tiny fake DOM: a section (folded or open) with its bar first and a target inside.
const fakeDoc = (open) => {
  const clicks = [];
  const bar = { hasAttribute: (a) => a === "data-apc-bar", click: () => clicks.push("bar") };
  const sec = { children: [bar, {}], getAttribute: () => (open ? "1" : "0") };
  const target = { closest: (sel) => (sel === '[data-apc-open="0"]' && !open ? sec : null) };
  return { doc: { querySelectorAll: (sel) => (sel === '[data-rack-fill="M-10"]' ? [target] : []) }, clicks };
};

test("a jump target inside a folded section opens that section (its bar is tapped once)", () => {
  const { doc, clicks } = fakeDoc(false);
  assert.equal(openFoldOf('[data-rack-fill="M-10"]', doc), true);
  assert.deepEqual(clicks, ["bar"]);
});

test("an open section, a missing target or no document: nothing is tapped", () => {
  const open = fakeDoc(true);
  assert.equal(openFoldOf('[data-rack-fill="M-10"]', open.doc), false);
  assert.deepEqual(open.clicks, []);
  assert.equal(openFoldOf("[data-nothing]", fakeDoc(false).doc), false);
  assert.equal(openFoldOf("[data-x]", null), false);
});

test("jumpTo asks the folds first, before it gives up on a hidden target", () => {
  const src = read("src/modules/machine-tracker/mtJump.js");
  assert.match(src, /if \(!el && openFoldOf\(selector, doc\)\) return false;[^\n]*\n\s*if \(!el\) return false;/);
});

test("folds are for an Admin / Super Admin at phone width only; the choice is remembered per browser", () => {
  const f = read("src/shared/ui/AdminFold.jsx");
  assert.match(f, /ADMIN_PHONE_QUERY = "\(max-width: 767px\)"/);
  assert.match(f, /return !!isAdmin && phone;/);
  assert.match(f, /erp_admin_fold:\$\{id\}/);
  assert.match(f, /bar: \(props\) => \(on \? <AdminFoldBar/, "no bar at all when off (laptop, other roles)");
  assert.match(f, /if \(!f\.on\) return children;/, "the wrapper renders the children exactly as before when off");
  const mt = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mt, /useAdminFold\("mt-rack", isAdminUser && phoneWidth\)/);
  assert.match(mt, /useAdminFold\("mt-deck", isAdminUser && phoneWidth\)/);
  // the section tags are unchanged: the bar is only ADDED as their first child
  assert.match(mt, /<div data-mt-rack-section data-staff-section=\{rackOnlyView \? "On the rack for you" : undefined\}>\{rackFold\.bar\(/);
  assert.match(mt, /<div className="mtf-deck" data-mtf-deck>\{deckFold\.bar\(/);
  const dash = read("src/modules/dashboard/DashboardPage.jsx");
  assert.match(dash, /const adminPhone = useAdminPhone\(!!ownerBriefUid\);/, "ownerBriefUid = Super Admin / Admin only");
});

test("the admin phone CSS only touches an admin at phone width", () => {
  const mtCss = read("src/shared/ui/admin-fold-mt.css").replace(/\/\*[\s\S]*?\*\//g, "");
  const dashCss = read("src/modules/dashboard/dash-admin-phone.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const [name, css, scope] of [["admin-fold-mt.css", mtCss, ".mtf-flow.mtf-admin"], ["dash-admin-phone.css", dashCss, "#dv2[data-apc-dash]"]]) {
    const body = css.trim();
    assert.match(body, /^@media \(max-width: 767px\) \{/, `${name}: everything sits in the phone media query`);
    const rules = [...body.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith("@"));
    assert.ok(rules.length > 5, name);
    const topLevel = (sel) => { const out = []; let depth = 0, cur = ""; for (const ch of sel) { if (ch === "(") depth++; if (ch === ")") depth--; if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch; } return [...out, cur]; };
    for (const sel of rules) for (const part of topLevel(sel)) assert.ok(part.includes(scope), `${name}: "${part.trim()}" is scoped to ${scope}`);
  }
});

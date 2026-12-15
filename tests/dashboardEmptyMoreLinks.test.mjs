// Dashboard: empty card kept across re-renders + phone tap size of the "+N more" links
// (2026-12-16, fix/dashboard-empty-more-links). Markup only, no logic.
// Bug 1: `const EmptyState = (...) => (...)` was declared INSIDE DashboardPage, so every
//   render made a new component type and React remounted the empty card ("All stock levels
//   safe", "No approvals pending", ...). Any App state change re-renders the Dashboard, so a
//   keyboard user's focus on "View Inventory" / "Create PO" dropped to <body>.
// Bug 2: the five "+N more ... →" links were ~18px tall on a phone (py-1, 10px text):
//   below the 44px tap floor used everywhere else on phones.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("../src/modules/dashboard/DashboardPage.jsx", import.meta.url), "utf8");

test("the dashboard empty card is a module-level component, not one re-created per render", () => {
  assert.match(src, /^function DashEmptyState\(\{ icon, title, sub, action, actionLabel \}\) \{/m, "declared at module level");
  assert.doesNotMatch(src, /const EmptyState = \(\{[^)]*\}\) => \(/, "no inline arrow component inside the page");
  assert.match(src, /const EmptyState = DashEmptyState;/);
  // same markup as before
  assert.match(src, /<div className="empty-state py-10">[\s\S]{0,400}className="mt-3 btn-secondary px-4 py-2 rounded-lg text-\[12px\]">\{actionLabel\}<\/button>/);
  assert.equal((src.match(/<EmptyState /g) || []).length, 6, "all six empty cards still use it");
});

test('every "+N more" dashboard link has a 44px tap height on phones', () => {
  const more = src.match(/<button onClick=\{\(\) => go\("[a-z]+"\)\} className="w-full text-\[10px\][^"]*"/g) || [];
  assert.equal(more.length, 5, "five +N more links");
  for (const m of more) assert.match(m, /max-sm:!min-h-\[44px\]/, m);
});

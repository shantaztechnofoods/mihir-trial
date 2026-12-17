// 2026-12-17 — fix/ui-a11y-hunt-17dec (owner 16:40: "ये ऐसी गलती हो ही ना, उतना स्ट्रांग कोडिंग हमारा होना
// चाहिए"). Static never-again guards for the UI / a11y hunt; the browser guard is tests/e2e/a11y-floor.mjs.
// Every test here failed on main e9ee0a0.
//  item 7  — no `<th onClick>`: a sortable header is a <button> inside the <th> with aria-sort.
//  item 8  — the phone bar's "More" button: its accessible name starts with "More" (WCAG 2.5.3).
//  item 9  — login LCP: the card's entrance never starts at opacity 0 (Chrome skips opacity-0 text, so the
//            9 px build badge was the LCP); Dashboard: the festive snow is not a url() image (it was the LCP).
//  item 10 — every page toast (fixed toast host) sits inside <PageToastLive> (aria-live) and has .page-toast.
//  item 12 — the app-wide 12 px floor and phone 44 px rules are loaded (src/shared/ui/a11y-floor.css).
// Machine Tracker, Pending Jobs and Trial Certificate are locked and have their own guards: not scanned.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readSrc, srcFiles } from "./helpers/source.mjs";

const LOCKED = /src[\\/]modules[\\/](machine-tracker|pending-jobs|trial-certificate)[\\/]/;
const rel = (f) => f.replace(/\\/g, "/").replace(/^.*?(src\/)/, "$1");
const jsxFiles = () => srcFiles("src").filter((f) => /\.jsx$/.test(f) && !LOCKED.test(f.replace(/\\/g, "/")));
const text = (f) => readSrc(rel(f));

test("item 7: no table header is clickable without a button (no <th onClick>)", () => {
  const bad = [];
  for (const f of jsxFiles()) {
    const s = text(f);
    const re = /<th\b[^>]*?\sonClick=/g; let m;
    while ((m = re.exec(s))) bad.push(`${rel(f)}:${s.slice(0, m.index).split("\n").length}`);
  }
  assert.deepEqual(bad, [], `sortable headers must be <th aria-sort><button onClick>…</button></th>: ${bad.join(", ")}`);
});

test("item 7: Audit Trail's sort header is defined once, outside the page (a real button with aria-sort)", () => {
  const s = readSrc("src/modules/audit-trail/AuditHistoryPage.jsx");
  const page = s.slice(s.indexOf("export default function AuditHistoryPage"));
  assert.doesNotMatch(page, /const\s+Th\s*=\s*\(/, "no header component created inside the render function");
  assert.match(s, /export function SortTh\(/);
  const th = s.slice(s.indexOf("export function SortTh("), s.indexOf("export default function AuditHistoryPage"));
  assert.match(th, /aria-sort=/);
  assert.match(th, /<button type="button" onClick=\{\(\) => onSort\(col\)\}/);
  assert.match(th, /textTransform: "inherit"/, "the button takes the <th>'s case (Audit headers are normal case, as on main)");
  assert.doesNotMatch(th.slice(th.indexOf("<button")), /className="[^"]*\b(uppercase|font-bold|tracking-wide)\b/, "no own case / weight / tracking on the button");
});

test("item 7: Item Master's sortable headers are buttons with aria-sort", () => {
  const s = readSrc("src/modules/item-master/InventoryPage.jsx");
  const head = s.slice(s.indexOf("{cols.map(({ col, label }) => ("), s.indexOf("<tbody ref={rowsRef}>"));
  assert.match(head, /aria-sort=\{col \?/);
  assert.match(head, /<button type="button" onClick=\{\(\) => toggleSort\(col\)\}/);
});

test("item 8: the phone bar's More button is named starting with its visible word", () => {
  const s = readSrc("src/app/App.jsx");
  const i = s.indexOf("onClick={() => setMobileNavOpen(true)}");
  assert.ok(i > 0, "the bottom bar's More button is still there");
  const btn = s.slice(i, s.indexOf("</button>", i));
  assert.match(btn, /<span>More<\/span>/, "the visible word is still More");
  const label = (btn.match(/aria-label="([^"]*)"/) || [])[1];
  assert.ok(label && /^More\b/.test(label), `aria-label must start with "More" (was "All pages"), got ${label}`);
  assert.match(btn, /data-nav-more=""/, "tests find it by data-nav-more, not by its wording");
});

test("item 8: no browser suite or script finds the More button by its old name", () => {
  // #699's new suite used [aria-label="All pages"] and timed out on CI after the rename: find it by data-nav-more.
  const files = srcFiles("tests").concat(srcFiles("scripts")).filter((f) => /\.(mjs|js|py)$/.test(f) && !/a11yFloor\.test\.mjs$/.test(f));
  const bad = files.filter((f) => /aria-label="All pages"/.test(readSrc(f))).map(rel);
  assert.deepEqual(bad, [], `use [data-nav-more]: ${bad.join(", ")}`);
});

test("item 8: the Order Pipeline phone stage tabs are named by their visible words", () => {
  const s = readSrc("src/modules/order-pipeline/OrderPipelinePage.jsx");
  const nav = s.slice(s.indexOf('<nav className="pipe-stages"'), s.indexOf("</nav>", s.indexOf('<nav className="pipe-stages"')));
  assert.doesNotMatch(nav, /aria-label=\{`\$\{st\.title\}/, "a name like 'Low Stock: 1' does not start with the visible '1 Low'");
  assert.match(nav, /title=\{`\$\{st\.title\}: \$\{st\.count\}`\}/, "the full stage name stays as the tooltip / description");
});

test("item 9: the login card's entrance never starts fully transparent (LCP is the card, not the badge)", () => {
  const css = readSrc("src/world-ui.css");
  const kf = css.match(/@keyframes lg-card-in \{ from \{ opacity: ([\d.]+);/);
  assert.ok(kf, "lg-card-in keyframes found");
  assert.ok(Number(kf[1]) > 0 && Number(kf[1]) <= 0.02, `lg-card-in must start at a tiny non-zero opacity, got ${kf[1]}`);
});

test("item 9: the Dashboard snow is drawn with gradients, so it is never the LCP image", () => {
  const css = readSrc("src/shared/festive/festive.css");
  for (const sel of [".fx-snow--far {", ".fx-snow--near {"]) {
    const at = css.lastIndexOf("\n" + sel);
    assert.ok(at >= 0, `${sel} found`);
    const rule = css.slice(at, css.indexOf("}", at));
    assert.match(rule, /background-image: radial-gradient\(/, `${sel} draws the snow with gradients`);
    // one value ("180px") computes to "180px auto" = the whole layer height on a gradient: no repeat, the loop jumps
    const size = sel.includes("far") ? "180px 180px" : "260px 260px";
    assert.ok(rule.includes(`background-size: ${size};`), `${sel} tiles are square: background-size: ${size}`);
  }
  const snowRules = css.match(/[^}\n]*\.fx-snow[^{]*\{[^}]*\}/g) || [];
  assert.ok(snowRules.length >= 4);
  for (const r of snowRules) assert.doesNotMatch(r, /url\(/, `no snow rule may use an image: ${r.slice(0, 80)}`);
  for (const t of ["--fx-sc: rgba(143,166,190,.6)", "--fx-sc: rgba(143,166,190,.8)"]) assert.ok(css.includes(t), `light-theme snow colour ${t}`);
});

test("item 10: every page toast host is inside an aria-live region (PageToastLive) with .page-toast", () => {
  const bad = [];
  for (const f of jsxFiles()) {
    const s = text(f); const re = /\{toast && \(\s*\n\s*<div className="([^"]*)"/g; let m;
    while ((m = re.exec(s))) {
      if (!/\bfixed\b/.test(m[1])) continue;   // inline (non-floating) toasts are not hosts
      const before = s.slice(Math.max(0, m.index - 20), m.index);
      if (!/<PageToastLive>$/.test(before) || !/\bpage-toast\b/.test(m[1])) bad.push(`${rel(f)}:${s.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(bad, [], `wrap the toast in <PageToastLive> and give it class page-toast: ${bad.join(", ")}`);
  const live = readSrc("src/shared/ui/PageToast.jsx");
  assert.match(live, /role="status" aria-live="polite"/);
});

test("item 10 + 12: the a11y floor stylesheet is loaded and keeps its rules", () => {
  assert.match(readSrc("src/main.jsx"), /import '\.\/shared\/ui\/a11y-floor\.css'/);
  const css = readSrc("src/shared/ui/a11y-floor.css");
  for (const re of [
    /\.app-sidebar \.sb-kbd \{ font-size: 12px !important;/,
    /\.app-sidebar \.sb-collapse \{ font-size: 12px !important;/,
    /\.mobile-tabbar > button \{ font-size: 12px !important; \}/,
    /\.page-toast \{[^}]*bottom: calc\(76px/,
    /main\[data-page="audit"\] \.pager-btn \{ min-width: 44px; min-height: 44px; \}/,
    /main\[data-page="audit"\] select\[aria-label="Rows per page"\] \{ min-height: 44px; \}/,
    /main\[data-page="outward"\] \.bom-kebab \{ width: 44px !important; height: 44px !important; \}/,
    /main\[data-page="settings"\][^{]*\{ min-height: 44px; \}/,
    /\.um-searchbox > \.um-search \{ align-self: stretch; \}/,
  ]) assert.match(css, re);
});

// tests/mtBugsB.test.mjs — Machine Tracker bugs, batch B (owner 2026-12-24 ~15:40: "जो गलती है वो ठीक भी करते जाओ बैक में").
// Display / flow only, no counting rule changes. Each test fails on the code before the fix (owner rule 14).
//   1  cold load: loading cards, never "No machines yet" / "No machine is in your department" before data has loaded
//   2  a Dashboard / Ready-popup filter is one-shot (not replayed on a later sidebar visit)
//   3  the Pending Jobs tile scrolls to the job board itself, not to the empty view header below the tiles
//   4  empty Active Builds: "No machines in production right now · N Ready" and "No machine matches 'x' · Clear the search"
//   5  two arrivals at once → a banner each (queued), one voice line; a deadline banner no longer wipes an arrival
//   6  the phone banner is fixed above the tab bar (showing / hiding it moves nothing on the page)
//   7  sheet textareas / selects / inputs are 16 px on a phone (no iPhone zoom)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { keepMtFilterRequest } from "../src/utils/mtFilterRequest.js";
import { pushBanner, shiftBanner, BANNER_QUEUE_MAX } from "../src/modules/machine-tracker/bannerQueue.js";
import { jumpToList } from "../src/modules/machine-tracker/mtPolish.js";

const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");
const MP = read("modules/machine-tracker/MachinePage.jsx");
const APP = read("app/App.jsx");
const WU = read("world-ui.css");

test("fix 1: App holds a dataReady flag (false in Supabase mode until the first load settles) and passes it to Machine Tracker", () => {
  assert.match(APP, /const \[dataReady, setDataReady\] = useState\(\(\) => !SUPA\);/);
  assert.match(APP, /\}\)\(\)\.finally\(\(\) => \{ if \(!cancelled\) setDataReady\(true\); \}\);/);
  assert.match(APP, /filterRequest=\{mtFilterReq\} dataReady=\{dataReady\}/);
});

test("fix 1: Machine Tracker shows loading cards instead of empty states until dataReady", () => {
  assert.match(MP, /dataReady = true \}\) \{/, "prop defaults to true (local mode, other callers)");
  assert.match(MP, /const Empty = dataReady \? StaffEmpty : MtLoadingCards;/, "staff empty sections");
  assert.match(MP, /tabList\.length === 0 && !dataReady && <MtLoadingCards n=\{3\} \/>/, "admin Active Builds");
  assert.match(MP, /\{dataReady && !staffMode && mtTab !== "pending" && tabList\.length === 0 && !searchText && !\(filter === "active" && started\.length > 0\) && \(/, "No machines yet only after load");
  assert.match(MP, /\{dataReady && !staffMode && mtTab === "transfer" && askableHandovers\.length === 0 && \(/, "Transfer tab empty line only after load");
  const LC = read("modules/machine-tracker/MtLoadingCards.jsx");
  assert.match(LC, /data-mt-loading role="status" aria-busy="true"/);
  assert.match(LC, /Loading machines/);
});

test("fix 2: a Machine Tracker filter request survives only while Machine Tracker is open", () => {
  const req = { filter: "completed", n: 1 };
  assert.equal(keepMtFilterRequest("machines", req), req);
  assert.equal(keepMtFilterRequest("dashboard", req), null);
  assert.equal(keepMtFilterRequest("inventory", null), null);
  assert.match(APP, /useEffect\(\(\) => \{ setMtFilterReq\(\(r\) => keepMtFilterRequest\(activePage, r\)\); \}, \[activePage\]\);/);
});

test("fix 3: the Pending Jobs jump lands on the job board (data-pending-view) before the view header", async () => {
  assert.match(MP, /<div className="section-card p-4 sm:p-5" data-pending-view /);
  // The board is drawn ABOVE the view header on the page; the jump must pick the board.
  const fakeDoc = (present) => {
    const log = [];
    const el = (sel) => ({ sel, scrollIntoView() { log.push(sel); }, classList: { add() {}, remove() {} }, offsetWidth: 1 });
    return { log, querySelector: (sel) => (present.includes(sel) ? el(sel) : null) };
  };
  const d1 = fakeDoc(["[data-pending-view]", "[data-view-header]", "[data-jobs-board]"]);
  jumpToList(d1);
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(d1.log, ["[data-pending-view]"]);
  // Without the Pending Jobs view (any other tile) the view header is still the target.
  const d2 = fakeDoc(["[data-view-header]"]);
  jumpToList(d2);
  await new Promise((r) => setTimeout(r, 120));
  assert.deepEqual(d2.log, ["[data-view-header]"]);
  assert.match(MP, /data-pending-view style=\{\{ scrollMarginTop: "max\(140px, calc\(var\(--mtl-head-h, 124px\) \+ 16px\)\)" \}\}/, "lands below the sticky header");
});

test("fix 4: empty Active Builds names Ready and a search miss offers Clear the search (text ≥ 12 px)", () => {
  assert.match(MP, /No machines in production right now\{completed\.length > 0 \? ` · \$\{completed\.length\} Ready` : ""\}/);
  assert.match(MP, /onClick=\{\(\) => setFilter\("completed"\)\} className="mt-chip text-\[13px\]" data-mt-empty-ready>Show Ready/);
  assert.match(MP, /No machine matches &lsquo;\{searchQ\.trim\(\)\}&rsquo;/);
  assert.match(MP, /onClick=\{\(\) => setSearchQ\(""\)\} className="mt-chip text-\[13px\]" data-mt-empty-clear>Clear the search/);
  // Not the same name as the search box's ✕ (aria-label "Clear search"): one button per accessible name (tests/e2e/mt-search.mjs).
  assert.doesNotMatch(MP, /data-mt-empty-clear>Clear search</);
  // The old Outward hint stays for a factory with no machines at all.
  assert.match(MP, /Issue a BOM in Outward to add a machine\./);
});

test("fix 5: banners queue — a second banner waits, never overwrites; duplicates ignored; capped", () => {
  let q = [];
  q = pushBanner(q, { id: 31, text: "A" });
  q = pushBanner(q, { id: 32, text: "B" });
  q = pushBanner(q, { machineId: 1, deadline: true, text: "late" });
  assert.deepEqual(q.map((b) => b.text), ["A", "B", "late"], "the first stays on screen; the rest wait in order");
  q = pushBanner(q, { id: 31, text: "A again" });
  assert.equal(q.length, 3, "the same hand-over is not queued twice");
  q = shiftBanner(q);
  assert.equal(q[0].text, "B", "closing the banner shows the next");
  let big = [];
  for (let i = 0; i < 9; i++) big = pushBanner(big, { id: i, text: `m${i}` });
  assert.equal(big.length, BANNER_QUEUE_MAX);
  assert.equal(big[0].text, "m0", "the banner on screen is never dropped");
  assert.deepEqual(shiftBanner([]), []);
});

test("fix 5: every fresh arrival gets its banner; several arrivals speak one line", () => {
  assert.match(MP, /const setArrival = \(b\) => setBannerQ\(\(q\) => \(b \? pushBanner\(q, b\) : shiftBanner\(q\)\)\);/);
  assert.match(MP, /const came = fresh\.map\(/);
  assert.match(MP, /for \(const h of came\) \{/);
  assert.match(MP, /if \(came\.length > 1\) \{ ringAlert\(`\$\{came\.length\} .+`, `\$\{came\.length\} machines have arrived`\); return; \}/);
  assert.doesNotMatch(MP, /fresh\[fresh\.length - 1\]/, "no longer keeps only the last arrival");
});

test("fix 6: on a phone the banner is fixed above the tab bar — not in the page flow", () => {
  const phone = WU.slice(WU.indexOf("MT bugs B fix 6"), WU.indexOf("@keyframes mtb-in"));
  assert.match(phone, /position: fixed !important; top: auto !important; bottom: calc\(66px \+ env\(safe-area-inset-bottom, 0px\)\) !important;/);
  assert.doesNotMatch(phone, /\.arrival-banner \{\s*position: relative/);
});

test("fix 7: sheet textareas, selects and inputs are 16 px on a phone and beat the 13 px class bump", () => {
  const block = WU.slice(WU.indexOf("@media screen and (max-width: 767.98px) {"), WU.indexOf("/* ═══ Arrival / deadline banner"));
  assert.match(block, /\.modal-backdrop\.modal-backdrop textarea,\s*\.modal-backdrop\.modal-backdrop select,\s*\.modal-backdrop\.modal-backdrop input:not\(\[type="checkbox"\]\)[^{]*\{ font-size: 16px !important; \}/);
});

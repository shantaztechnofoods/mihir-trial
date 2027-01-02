// fix/scout-bugs-0102 (2027-01-02) — the scout bugs fixed in this PR. Each test failed on main.
//  1. Machine Tracker background saves (fast buttons, owner 2027-01-01 16:08) — a tab close asks "Leave site?"
//     while a save runs, and Sign Out waits (max 10 s, "Saving… please wait") then asks.
//  2. BOM drawer "Issuing N units" is rounded (0.1 + 0.2 showed 0.30000000000000004).
//  4. Pending Stock "To give" line agrees with the Missing Items tiles; green Ready text ≥ 4.5:1 in both themes.
//  5. Settings at 390: the company name and the page subtitle wrap instead of being cut.
// (3 — Item Master edit vs archive — is in tests/scoutBugs0102ItemMaster.test.mjs; 6 is the page-smoke e2e itself.)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── 1. background-save guard ──────────────────────────────────────────────────────────────────────────────
function fakeTarget() {
  const l = new Map();
  return {
    addEventListener: (t, f) => { l.set(t, (l.get(t) || new Set()).add(f)); },
    removeEventListener: (t, f) => { l.get(t)?.delete(f); },
    fire(t) { const e = { defaultPrevented: false, returnValue: undefined, preventDefault() { this.defaultPrevented = true; } }; (l.get(t) || []).forEach((f) => f(e)); return e; },
    n: (t) => (l.get(t) ? l.get(t).size : 0),
  };
}

test("beforeunload guard is on only while a background save runs", async () => {
  const { makeBackgroundSaves } = await import("../src/utils/backgroundSaves.js");
  const win = fakeTarget();
  const s = makeBackgroundSaves(win);
  assert.equal(win.n("beforeunload"), 0, "nothing in flight → no listener (back/forward cache kept)");
  s.set("machine-tracker", 1);
  assert.equal(win.n("beforeunload"), 1);
  const e = win.fire("beforeunload");
  assert.equal(e.defaultPrevented, true, "the browser is asked to show Leave site?");
  assert.equal(e.returnValue, "");
  s.set("machine-tracker", 2); assert.equal(win.n("beforeunload"), 1, "one listener, not one per save");
  s.set("machine-tracker", 0);
  assert.equal(win.n("beforeunload"), 0, "listener removed when the saves finish");
  assert.equal(s.count(), 0);
});

test("Machine Tracker mtSaving feeds the app-wide counter (the pill and the guard see the same saves)", async () => {
  const { mtSaving } = await import("../src/modules/machine-tracker/fastCore.js");
  const { backgroundSaves } = await import("../src/utils/backgroundSaves.js");
  assert.equal(backgroundSaves.count(), 0);
  const tick = () => new Promise((r) => setTimeout(r, 0));   // fastCore loads the counter as its own chunk (async)
  const endA = mtSaving.begin("accept:m1", "Saving…");
  const endB = mtSaving.begin("finish:m2", "Saving…");
  await tick(); assert.equal(backgroundSaves.count(), 2);
  endA(); await tick(); assert.equal(backgroundSaves.count(), 1);
  endB(); await tick(); assert.equal(backgroundSaves.count(), 0);
});

test("the Sign Out hook on window uses the app-wide counter", async () => {
  globalThis.window = globalThis.window || {};
  const mod = await import("../src/utils/backgroundSaves.js?hook");
  const hook = globalThis.window.__erpBackgroundSaves;
  assert.ok(hook && typeof hook.count === "function" && typeof hook.signOutAfterSaves === "function");
  mod.backgroundSaves.set("machine-tracker", 1);
  assert.equal(hook.count(), 1);
  let asked = 0;
  assert.equal(await hook.signOutAfterSaves({ confirm: () => { asked++; return false; }, timeoutMs: 10 }), false);
  assert.equal(asked, 1);
  mod.backgroundSaves.set("machine-tracker", 0);
  assert.equal(await hook.signOutAfterSaves({ confirm: () => false }), true);
});

test("Sign Out hook: shows / removes the 'Saving… please wait' note; a second tap while waiting is refused", async () => {
  const { makeBackgroundSaves, makeSignOutHook, showSignOutWait, SIGN_OUT_WAIT_TEXT } = await import("../src/utils/backgroundSaves.js");
  // a tiny fake document
  const nodes = [];
  const doc = { body: { appendChild: (el) => nodes.push(el) },
    querySelector: () => nodes[0] || null,
    createElement: () => { const el = { attrs: {}, style: {}, setAttribute(k, v) { this.attrs[k] = v; }, remove() { nodes.splice(nodes.indexOf(el), 1); } }; return el; } };
  showSignOutWait(true, doc);
  assert.equal(nodes.length, 1); assert.equal(nodes[0].textContent, SIGN_OUT_WAIT_TEXT); assert.equal(nodes[0].attrs.role, "status");
  showSignOutWait(true, doc); assert.equal(nodes.length, 1, "never two notes");
  showSignOutWait(false, doc); assert.equal(nodes.length, 0);
  const s = makeBackgroundSaves(null); s.set("machine-tracker", 1);
  const seen = [];
  const hook = makeSignOutHook(s, (v) => seen.push(v));
  const first = hook.signOutAfterSaves({ timeoutMs: 5000 });
  assert.equal(await hook.signOutAfterSaves({ timeoutMs: 5000 }), false, "second tap while waiting");
  s.set("machine-tracker", 0);
  assert.equal(await first, true);
  assert.deepEqual(seen, [true, false]);
});

test("Sign Out: nothing saving → signs out at once, no message, no question", async () => {
  const { makeBackgroundSaves, signOutAfterSaves } = await import("../src/utils/backgroundSaves.js");
  const s = makeBackgroundSaves(null); const waits = []; let asked = 0;
  assert.equal(await signOutAfterSaves({ saves: s, onWait: (v) => waits.push(v), confirm: () => { asked++; return false; } }), true);
  assert.deepEqual(waits, []); assert.equal(asked, 0);
});

test("Sign Out: a save in flight → 'Saving… please wait', signs out when it finishes (no question)", async () => {
  const { makeBackgroundSaves, signOutAfterSaves, SIGN_OUT_WAIT_TEXT } = await import("../src/utils/backgroundSaves.js");
  assert.equal(SIGN_OUT_WAIT_TEXT, "Saving… please wait");
  const s = makeBackgroundSaves(null); s.set("machine-tracker", 1);
  const waits = []; let asked = 0;
  const p = signOutAfterSaves({ saves: s, onWait: (v) => waits.push(v), confirm: () => { asked++; return false; }, timeoutMs: 5000 });
  setTimeout(() => s.set("machine-tracker", 0), 30);
  assert.equal(await p, true);
  assert.deepEqual(waits, [true, false]); assert.equal(asked, 0);
});

test("Sign Out: still saving after the wait → asks; No keeps the user signed in, Yes signs out", async () => {
  const { makeBackgroundSaves, signOutAfterSaves, SIGN_OUT_ASK_TEXT } = await import("../src/utils/backgroundSaves.js");
  const s = makeBackgroundSaves(null); s.set("machine-tracker", 1);
  const msgs = [];
  assert.equal(await signOutAfterSaves({ saves: s, confirm: (m) => { msgs.push(m); return false; }, timeoutMs: 20 }), false);
  assert.equal(await signOutAfterSaves({ saves: s, confirm: (m) => { msgs.push(m); return true; }, timeoutMs: 20 }), true);
  assert.deepEqual(msgs, [SIGN_OUT_ASK_TEXT, SIGN_OUT_ASK_TEXT]);
  assert.match(SIGN_OUT_ASK_TEXT, /still saving/);
});

test("the default Sign Out wait is about 10 s, and the profile menu's Sign Out goes through the guard", async () => {
  const { SIGN_OUT_WAIT_MS } = await import("../src/utils/backgroundSaves.js");
  assert.ok(SIGN_OUT_WAIT_MS >= 5000 && SIGN_OUT_WAIT_MS <= 10000);
  const menu = src("src/shared/components/UserProfileMenu.jsx");
  assert.match(menu, /window\.__erpBackgroundSaves/);
  assert.match(menu, /if \(!saves \|\| await saves\.signOutAfterSaves\(\)\) logout\(\);/);
  assert.match(menu, /label="Sign Out"[\s\S]{0,120}onClick=\{signOutGuarded\}/);
  assert.doesNotMatch(menu, /onClick=\{\(\) => \{ setIsOpen\(false\); logout\(\); \}\}/, "no unguarded Sign Out left");
});

// ── 2. BOM drawer totals ──────────────────────────────────────────────────────────────────────────────────
test("BOM drawer: Issuing / pending / over-issued totals go through roundQty", async () => {
  const { roundQty } = await import("../src/shared/format.js");
  assert.equal(0.1 + 0.2, 0.30000000000000004);
  assert.equal(roundQty([0.1, 0.2].reduce((s, v) => s + v, 0)), 0.3);
  assert.equal(roundQty([0.7, 0.4, 0.1].reduce((s, v) => s + v, 0)), 1.2);
  const d = src("src/modules/bom/BOMDrawer.jsx");
  assert.match(d, /const totalIssuing\s+= roundQty\(checkedE\.reduce\(/);
  assert.match(d, /const totalPending\s+= roundQty\(checkedE\.reduce\(/);
  assert.match(d, /const totalOverIssue = roundQty\(checkedE\.reduce\(/);
});

// ── 4. Pending Stock ──────────────────────────────────────────────────────────────────────────────────────
test("Pending Stock: the To give line agrees with the Missing Items count", async () => {
  const { toGiveEmptyText } = await import("../src/modules/pending-stock/storeToGive.js");
  assert.doesNotMatch(toGiveEmptyText([], [], 1), /Nothing is owed/);
  assert.equal(toGiveEmptyText([], [], 1), "No hand-over part to give. 1 missing item is listed below.");
  assert.equal(toGiveEmptyText([], [], 3), "No hand-over part to give. 3 missing items are listed below.");
  // unchanged when there is no shortfall (or when rows exist)
  assert.match(toGiveEmptyText([], []), /^Nothing is owed to any machine/);
  assert.match(toGiveEmptyText([], [], 0), /^Nothing is owed to any machine/);
  assert.equal(toGiveEmptyText([], [{ key: "x" }], 2), "");
  const page = src("src/modules/pending-stock/PendingPage.jsx");
  assert.match(page, /<StoreToGive [^\n]*shortfallN=\{enriched\.length\}/, "Pending Stock passes the Missing Items count");
  assert.match(src("src/modules/pending-stock/StoreToGive.jsx"), /toGiveEmptyText\(jobs, rows, shortfallN\)/);
});

const lum = (hex) => { const c = hex.replace("#", "").match(/../g).map((h) => parseInt(h, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

test("Pending Stock: green Ready text ≥ 4.5:1 in light and dark", () => {
  assert.ok(ratio("#22c55e", "#ffffff") < 4.5, "the old green really failed");
  const css = src("src/modules/pending-stock/pending-stock.css");
  const light = css.match(/html \{ --ps-ready-ink: (#[0-9a-fA-F]{6}); \}/)?.[1];
  const dark = css.match(/html\[data-theme="dark"\] \{ --ps-ready-ink: (#[0-9a-fA-F]{6}); \}/)?.[1];
  assert.ok(light && dark, "both theme values defined");
  assert.ok(ratio(light, "#ffffff") >= 4.5, `light ${light} on white = ${ratio(light, "#ffffff").toFixed(2)}`);
  assert.ok(ratio(light, "#ecfdf3") >= 4.5, "light on the soft green pill tint");
  assert.ok(ratio(dark, "#0E1E21") >= 4.5, `dark ${dark} on the dark card = ${ratio(dark, "#0E1E21").toFixed(2)}`);
  assert.ok(ratio(dark, "#132629") >= 4.5, "dark on the raised dark surface");
  const page = src("src/modules/pending-stock/PendingPage.jsx");
  assert.match(page, /const READY_INK = "var\(--ps-ready-ink, #166534\)";/);
  assert.doesNotMatch(page, /style=\{\{ color: AC\[entry\.avail\] \}\}/, "stock number uses the text ink");
  assert.match(page, /color: ACT\[entry\.avail\], border/, "Ready pill text uses the text ink");
  assert.match(page, /color: gStatus === "ready" \? READY_INK : gSC/, "All Ready text uses the text ink");
});

// ── 5. Settings at 390 ────────────────────────────────────────────────────────────────────────────────────
test("Settings at 390: company name and subtitle wrap instead of being cut", () => {
  const po = src("src/modules/order-pipeline/POSettings.jsx");
  assert.match(po, /data-company-edit-head/);
  assert.match(po, /flex-wrap" data-company-edit-head/);
  assert.match(po, /className="[^"]*break-words" data-company-edit-name/);
  assert.doesNotMatch(po, /truncate" data-company-edit-name/);
  assert.match(src("src/modules/settings/SettingsPage.jsx"), /overflow-y-auto settings-page"/);
  const css = src("src/modules/settings/settings.css");
  assert.match(css, /\.settings-page \.page-header h1 \+ p \{ -webkit-line-clamp: 4 !important; line-clamp: 4 !important; \}/);
  assert.doesNotMatch(css, /settings-page[^{]*\{[^}]*overflow: visible/, "never painted outside the header");
});

// 2026-12-17 (feat/self-healing-errors) — owner 16:29 / 16:32: "if an error happens
// it fixes itself automatically". NEVER-AGAIN guards for the pure parts:
//  1. a stale-build chunk failure reloads exactly ONCE (shared 30 s guard), never loops;
//  2. unsaved input on screen blocks the automatic reload (tap-to-refresh instead);
//  3. the "Updated to the latest version" note shows once after that reload only;
//  4. the page boundary retries once, never twice inside the cooldown;
//  5. online + visible together = exactly ONE catch-up refetch; a dropped realtime
//     socket is reconnected without a new channel;
//  6. every heal is reported tagged self_heal=true, info level, capped per kind.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const listeners = {};
globalThis.window = { addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); }, location: { href: "https://x/", reload: () => {} } };
const heal = await import("../src/utils/selfHeal.js");
const wake = await import("../src/realtime/wakeUp.js");
const sentry = await import("../src/shared/sentry.js");

const mem = () => { const m = new Map(); return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };
const chunkErr = () => new TypeError("Failed to fetch dynamically imported module: https://x/assets/page-A.js");
const read = (f) => fs.readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

// A tiny fake DOM: fields with a value, a "typed" set, querySelector(All).
function fakeDoc(fields = [], { unsavedAttr = false } = {}) {
  const body = { kids: [], appendChild(n) { this.kids.push(n); n.isConnected = true; return n; } };
  const mk = (tag) => ({ tagName: tag.toUpperCase(), attrs: {}, style: {}, listeners: {}, isConnected: false,
    setAttribute(k, v) { this.attrs[k] = v; }, addEventListener(t, fn) { this.listeners[t] = fn; }, remove() { this.isConnected = false; } });
  return {
    body,
    createElement: mk,
    querySelector: (sel) => {
      if (sel === '[data-erp-unsaved="true"]') return unsavedAttr ? {} : null;
      if (sel === "[data-erp-update-ready]") return body.kids.find((k) => "data-erp-update-ready" in k.attrs && k.isConnected) || null;
      return null;
    },
    querySelectorAll: (sel) => (String(sel).startsWith("input") ? fields : []),
  };
}
const field = (tag, value, type = "text") => ({ tagName: tag, value, type, isConnected: true });

test("unsaved input: only typed, non-empty fields still on screen count", () => {
  const a = field("INPUT", "12 kg"), b = field("INPUT", ""), c = field("TEXTAREA", "note"), d = field("INPUT", "x", "search");
  const typed = new Set([a, b, d]);
  const wasTyped = (x) => typed.has(x);
  assert.equal(heal.fieldHasUnsaved(a, wasTyped), true);
  assert.equal(heal.fieldHasUnsaved(b, wasTyped), false, "empty field is not unsaved");
  assert.equal(heal.fieldHasUnsaved(c, wasTyped), false, "loaded text the user never typed is not unsaved");
  assert.equal(heal.fieldHasUnsaved(d, wasTyped), false, "a search box is not a form");
  assert.equal(heal.fieldHasUnsaved({ ...a, isConnected: false }, () => true), false, "a closed form is gone");
  assert.equal(heal.hasUnsavedInput(fakeDoc([b, a]), wasTyped), true);
  assert.equal(heal.hasUnsavedInput(fakeDoc([b, c]), wasTyped), false);
  assert.equal(heal.hasUnsavedInput(fakeDoc([], { unsavedAttr: true }), wasTyped), true, "a screen can flag itself");
});

test("stale build: reloads exactly once, then never again inside the guard window (no loop)", () => {
  const st = mem();
  const doc = fakeDoc([]);
  assert.equal(heal.decideUpdateReload(chunkErr(), { storage: st, doc }), "reload");
  assert.ok(st.getItem(heal.UPDATED_FLAG), "the Updated note is armed for after the reload");
  for (let i = 0; i < 5; i++) assert.equal(heal.decideUpdateReload(chunkErr(), { storage: st, doc }), "skip", `attempt ${i + 2} must not reload`);
  assert.equal(heal.decideUpdateReload(new Error("TypeError: x is undefined"), { storage: mem(), doc }), "skip", "a real bug never reloads");
});

test("a file that STAYS missing never reloads again, even after a successful import cleared lazyImport's guard", () => {
  const st = mem();
  const doc = fakeDoc([]);
  const t0 = 1_000_000;
  assert.equal(heal.decideUpdateReload(chunkErr(), { storage: st, doc, now: t0 }), "reload");
  st.removeItem("erp_chunk_reload");   // the app chunk loaded after the reload (importWithReload clears its flag)
  assert.equal(heal.decideUpdateReload(chunkErr(), { storage: st, doc, now: t0 + 60_000 }), "skip", "no second automatic reload");
  assert.equal(doc.body.kids.filter((k) => "data-erp-update-ready" in k.attrs).length, 1, "the worker can still tap to refresh");
  st.removeItem("erp_chunk_reload");
  assert.equal(heal.decideUpdateReload(chunkErr(), { storage: st, doc: fakeDoc([]), now: t0 + heal.SELF_RELOAD_WINDOW_MS + 1 }), "reload", "a deploy much later reloads again");
});

test("unsaved input blocks the automatic reload and shows ONE tap-to-refresh prompt", () => {
  const st = mem();
  const doc = fakeDoc([], { unsavedAttr: true });
  assert.equal(heal.decideUpdateReload(chunkErr(), { storage: st, doc }), "prompt");
  assert.equal(heal.decideUpdateReload(chunkErr(), { storage: st, doc }), "prompt");
  const prompts = doc.body.kids.filter((k) => "data-erp-update-ready" in k.attrs);
  assert.equal(prompts.length, 1, "never a pile of prompts");
  assert.equal(prompts[0].textContent, "New version ready — tap to refresh");
  assert.equal(st.getItem("erp_chunk_reload"), null, "the one-reload guard is not used up by a prompt");
  let tapped = 0;
  const btn = heal.showUpdateReadyPrompt(fakeDoc([]), () => { tapped++; });
  btn.listeners.click();
  assert.equal(tapped, 1, "a tap refreshes");
});

test("'Updated to the latest version' shows once, only right after the automatic reload", () => {
  const st = mem();
  heal.markUpdateReload(st, "page", 1000);
  assert.deepEqual(heal.consumeUpdateReload(st, 2000), { why: "page" });
  assert.equal(heal.consumeUpdateReload(st, 2100), null, "once only");
  heal.markUpdateReload(st, "page", 1000);
  assert.equal(heal.consumeUpdateReload(st, 1000 + heal.UPDATED_TOAST_WINDOW_MS + 1), null, "a later manual reload says nothing");
  const doc = fakeDoc([]);
  heal.markUpdateReload(st, "page");
  assert.equal(heal.announceUpdateIfReloaded(st, doc), true);
  assert.equal(doc.body.kids[0].textContent, "Updated to the latest version");
  assert.equal(heal.announceUpdateIfReloaded(st, fakeDoc([])), false);
});

test("vite:preloadError: handled after a delay with the same guard; never preventDefault", async () => {
  let reloads = 0;
  // fresh window object so the install-once guard of the real app does not interfere
  const w = { l: {}, addEventListener(t, fn) { this.l[t] = fn; }, location: { reload: () => {} } };
  assert.equal(heal.installPreloadErrorHandler(w, { delayMs: 5, reload: () => { reloads++; }, reachable: async () => true }), true);
  let prevented = false;
  const ev = { payload: chunkErr(), preventDefault: () => { prevented = true; } };
  globalThis.sessionStorage = mem();
  globalThis.document = fakeDoc([]);
  w.l["vite:preloadError"](ev);
  w.l["vite:preloadError"](ev);   // a second failure in the same burst: one decision
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(prevented, false, "the importer still gets its error");
  assert.equal(reloads, 1);
  w.l["vite:preloadError"](ev);
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(reloads, 1, "never a second reload inside the guard window");
  delete globalThis.document; delete globalThis.sessionStorage;
});

test("page boundary: one automatic retry, never two inside the cooldown", () => {
  assert.equal(heal.AUTO_RETRY_MS, 1000);
  assert.equal(heal.mayAutoRetry(0, 5000), true);
  assert.equal(heal.mayAutoRetry(5000, 5500), false);
  assert.equal(heal.mayAutoRetry(5000, 5000 + heal.AUTO_RETRY_COOLDOWN_MS), true);
  const src = read("src/shared/components/PageErrorBoundary.jsx");
  assert.match(src, /mayAutoRetry\(this\.lastAutoRetryAt, now\)/);
  assert.match(src, /<Fragment key=\{this\.state\.key\}>/, "the retry remounts the page");
  assert.match(src, /import\.meta\.env\.VITE_USE_SUPABASE !== "true" && !isSupabaseEnabled\(\) && <E2ECrashProbe/, "the e2e crash probe is compiled out of a Supabase build");
  assert.match(src, /const willHeal = !this\.state\.info/, "no one-frame flash of the error screen");
  for (const label of ["↻ Try again", "🏠 Go to Dashboard", "🔄 Reload page", "Something went wrong on this page"]) assert.ok(src.includes(label), `existing error screen keeps ${label}`);
  assert.match(src, /reportSelfHeal\("page_retry_recovered"/);
});

test("the catch-up is #705's scheduler (not replaced); the self-heal wake layer sits on top of it", () => {
  const src = read("src/realtime/useRealtimeTables.js");
  assert.match(src, /const sched = makeCatchUpScheduler\(/, "#705's 60 s jittered scheduler stays");
  assert.match(src, /const unregister = registerRefresher\(pullRefresh\);/, "#705's immediate pull-to-refresh stays");
  assert.match(src, /const onWakeVis = \(\) => \{ if \(document\.visibilityState !== "visible"\) hidden\.hide\(\); else wake\("visible", hidden\.wake\(\)\); \};/);
  assert.match(src, /document\.addEventListener\("visibilitychange", onWakeVis\);/);
  assert.match(src, /window\.addEventListener\("online", onWakeOnline\);/);
  assert.equal((src.match(/c\.channel\(/g) || []).length <= 2, true, "no extra channel from self-heal");
  assert.doesNotMatch(read("src/realtime/wakeUp.js"), /export function makeCatchUp\(/, "the old 400 ms debounce is gone");
});

test("waking after > 2 min hidden (or online) reconnects a dropped socket; never a new channel", () => {
  let t = 0;
  const clock = wake.makeHiddenClock(() => t);
  clock.hide(); t = 3 * 60 * 1000;
  const ms = clock.wake();
  assert.equal(wake.shouldReconnect("visible", ms), true);
  assert.equal(wake.shouldReconnect("visible", 30_000), false);
  assert.equal(wake.shouldReconnect("online", 0), true);
  let connects = 0, up = false;
  const client = { realtime: { isConnected: () => up, connect: () => { connects++; up = true; } } };
  assert.equal(wake.ensureRealtimeConnected(client), true);
  assert.equal(wake.ensureRealtimeConnected(client), false, "already up: nothing to do");
  assert.equal(connects, 1);
  assert.equal(wake.ensureRealtimeConnected(null), false);
});

test("self-heal reports: tagged self_heal=true, info level, grouped per kind, capped", () => {
  const c = sentry.selfHealCapture("stale_bundle_reload", { why: "page", nested: { x: 1 } });
  assert.equal(c.options.level, "info", "below the warning level the email alerts use");
  assert.equal(c.options.tags.self_heal, "true");
  assert.deepEqual(c.options.fingerprint, ["self-heal", "stale_bundle_reload"]);
  assert.deepEqual(c.options.extra, { why: "page" }, "only flat values");
  const counts = new Map();
  const sent = [1, 2, 3, 4, 5].map(() => sentry.selfHealWantsEvent("k", counts, 3));
  assert.deepEqual(sent, [true, true, true, false, false]);
  assert.equal(sentry.selfHealWantsEvent("other", counts, 3, true), false, "breadcrumb-only never sends an event");
});

test("wiring: main.jsx starts self-heal; lazyImport's one reload goes through decideUpdateReload", () => {
  assert.match(read("src/main.jsx"), /try \{ setSelfHealReporter\(reportSelfHeal\); startSelfHeal\(\); \} catch/, "self-heal can never stop the app from starting");
  assert.match(read("src/utils/selfHeal.js"), /setReloadDecider\(decideUpdateReload\)/);
  const lz = read("src/utils/lazyImport.js");
  assert.match(lz, /if \(decideReload\(e, sawOffline \? "after_offline" : "page"\) === "reload"\)/);
  assert.match(lz, /return shouldReloadForChunkError\(e, sessionStorage\) \? "reload" : "skip";/, "without the plug-in: the old decision");
  assert.match(lz, /showReloadNotice\(sawOffline\);/, "the existing notice before the reload stays");
});

test("utils/realtime report heals through the plug-in main.jsx sets (no utils → shared import)", async () => {
  const rep = await import("../src/utils/selfHealReport.js");
  const got = [];
  rep.setSelfHealReporter((kind, data) => got.push([kind, data && data.why]));
  heal.decideUpdateReload(chunkErr(), { storage: mem(), doc: fakeDoc([]) });
  rep.setSelfHealReporter(null);
  assert.deepEqual(got, [["stale_bundle_reload", "chunk"]]);
  for (const f of ["src/utils/selfHeal.js", "src/utils/lazyImport.js", "src/realtime/useRealtimeTables.js", "src/realtime/wakeUp.js"]) assert.doesNotMatch(read(f), /from "\.\.\/shared\//, f);
});

test("watcher #698-1: ANY open dialog / sheet / drawer blocks the automatic reload (canvas signatures fire no input event)", () => {
  const dlg = { getBoundingClientRect: () => ({ width: 360, height: 500 }), closest: () => null };
  const docWith = (els) => ({ ...fakeDoc([]), querySelectorAll: (sel) => (sel.includes("[role='dialog']") ? els : []) });
  assert.equal(heal.hasOpenOverlay(docWith([dlg])), true);
  assert.equal(heal.hasOpenOverlay(docWith([{ getBoundingClientRect: () => ({ width: 0, height: 0 }), closest: () => null }])), false, "a hidden dialog does not count");
  const doc = docWith([dlg]);
  assert.equal(heal.hasUnsavedInput(doc, () => false), true, "nothing typed, but a sheet is open");
  const st = mem();
  assert.equal(heal.decideUpdateReload(chunkErr(), { storage: st, doc }), "prompt");
  for (const s of ["[role='dialog']", "[aria-modal='true']", ".modal-backdrop", ".nav-backdrop"]) assert.ok(heal.OPEN_OVERLAY_SELECTOR.includes(s), s);
});

test("watcher #698-2: blocked sessionStorage (reading it throws) never throws out of self-heal", () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() { throw new Error("SecurityError: storage blocked"); } });
  try {
    assert.equal(heal.announceUpdateIfReloaded(undefined, fakeDoc([])), false);
    assert.equal(heal.decideUpdateReload(chunkErr(), { doc: fakeDoc([]) }), "skip");
    assert.doesNotThrow(() => heal.startSelfHeal());
  } finally {
    if (desc) Object.defineProperty(globalThis, "sessionStorage", desc); else delete globalThis.sessionStorage;
  }
});

test("watcher #698-3: the notes ride the shared toast lane, never a fixed top:16px", () => {
  const src = read("src/utils/selfHeal.js");
  assert.match(src, /top:var\(--toast-lane-next,16px\)/);
  assert.doesNotMatch(src, /top:16px;transform:translateX/);
  assert.match(read("src/shared/ui/toastLane.js"), /\[data-erp-heal-note\]"\)\]/, "the lane measures the notes");
});

// ── Merged with #700 (2026-12-17): the catch-up is also the pull-to-refresh refresher ──
function fakeTarget() {
  const l = {};
  return { l, visibilityState: "visible",
    addEventListener(t, fn) { (l[t] ||= new Set()).add(fn); },
    removeEventListener(t, fn) { l[t] && l[t].delete(fn); },
    fire(t) { for (const fn of [...(l[t] || [])]) fn(); },
    count() { return Object.values(l).reduce((n, s) => n + s.size, 0); } };
}
test("#700 + #705 merge: pull-to-refresh runs the catch-up AT ONCE; sign-out cleanup throws nothing and unregisters", async () => {
  const rt = await import("../src/realtime/useRealtimeTables.js");
  const live = await import("../src/realtime/liveStatus.js");
  const doc = fakeTarget(), win = fakeTarget();
  const runs = [];
  const cbRef = { current: { onItemsChange: (p) => runs.push(p.why), onPosChange: () => {} } };
  const catchUpRef = { current: null };
  const cleanup = rt.startCatchUp({ cbRef, catchUpRef, document: doc, window: win, getClient: () => null });
  assert.equal(typeof catchUpRef.current, "function");
  assert.equal(live.requestRefresh("pull"), true, "pull-to-refresh finds the catch-up");
  assert.deepEqual(runs, ["pull"], "immediate (no jitter, no 60 s gap)");
  win.fire("online");                                   // within the 60 s gap: queued, never a second immediate run
  assert.equal(runs.length, 1);
  assert.doesNotThrow(() => cleanup(), "sign-out unmount: no ReferenceError (unregister is defined)");
  assert.equal(catchUpRef.current, null);
  assert.equal(doc.count() + win.count(), 0, "every listener removed");
  assert.equal(live.requestRefresh("pull"), false, "after sign-out nothing is registered");
});

test("realtime_reconnect: at most one Sentry EVENT per tab per 10 min (#705 rejoins on purpose); else a breadcrumb", () => {
  assert.equal(wake.reconnectWantsEvent(0, 1000), true);
  assert.equal(wake.reconnectWantsEvent(1000, 1000 + 9 * 60_000), false);
  assert.equal(wake.reconnectWantsEvent(1000, 1000 + wake.RECONNECT_EVENT_EVERY_MS), true);
  const src = read("src/realtime/useRealtimeTables.js");
  assert.match(src, /\{ breadcrumbOnly: !r\.event \}/);
});

test("#705: an EXPECTED rejoin after the hidden-tab pause is a breadcrumb only (scale.js isExpectedRealtimeRejoin)", async () => {
  const scale = await import("../src/realtime/scale.js");
  assert.deepEqual(wake.reconnectReport({ reconnected: true, expected: true, lastEventAt: 0, now: 5e6 }), { kind: "realtime_reconnect", event: false, expected: true });
  assert.deepEqual(wake.reconnectReport({ reconnected: true, expected: false, lastEventAt: 0, now: 5e6 }), { kind: "realtime_reconnect", event: true, expected: false });
  assert.equal(wake.reconnectReport({ reconnected: true, expected: false, lastEventAt: 5e6, now: 5e6 + 60_000 }).event, false, "10-min limit for the rest");
  assert.deepEqual(wake.reconnectReport({ reconnected: false, expected: false }), { kind: "catch_up_refetch", event: false, expected: false });
  // Wired for real: the hook reads the live flag at wake time.
  const rt = await import("../src/realtime/useRealtimeTables.js");
  const rep = await import("../src/utils/selfHealReport.js");
  const got = [];
  rep.setSelfHealReporter((kind, data, opts) => got.push([kind, !!(opts && opts.breadcrumbOnly), data.expected]));
  const doc = fakeTarget(), win = fakeTarget();
  let up = false;
  const client = { realtime: { isConnected: () => up, connect: () => { up = true; } } };
  const cleanup = rt.startCatchUp({ cbRef: { current: {} }, catchUpRef: { current: null }, document: doc, window: win, getClient: () => client });
  scale.setExpectedRealtimeRejoin(true);
  win.fire("online");                                   // planned rejoin: socket was closed on purpose
  scale.setExpectedRealtimeRejoin(false);
  up = false;
  win.fire("online");                                   // unexpected drop: one event
  up = false;
  win.fire("online");                                   // again within 10 min: breadcrumb
  cleanup(); rep.setSelfHealReporter(null);
  assert.deepEqual(got, [["realtime_reconnect", true, true], ["realtime_reconnect", false, false], ["realtime_reconnect", true, false]]);
});

test("watcher round 4: while #705's pause has left the channel, a wake never calls connect(); an unpaused visible wake does", async () => {
  const rt = await import("../src/realtime/useRealtimeTables.js");
  let connects = 0, up = false;
  const client = { realtime: { isConnected: () => up, connect: () => { connects++; up = true; } } };
  const doc = fakeTarget(), win = fakeTarget();
  const pausedRef = { current: true };
  const realNow = Date.now;
  let t = realNow();
  Date.now = () => t;
  try {
    const cleanup = rt.startCatchUp({ cbRef: { current: {} }, catchUpRef: { current: null }, pausedRef, document: doc, window: win, getClient: () => client });
    doc.visibilityState = "hidden"; doc.fire("visibilitychange");
    win.fire("online");                                   // online while hidden and paused
    assert.equal(connects, 0, "paused + online: no empty socket reopened");
    t += 3 * 60_000; doc.visibilityState = "visible"; doc.fire("visibilitychange");
    assert.equal(connects, 0, "paused + visible: #705's rejoin owns the socket");
    pausedRef.current = false;                            // rejoin done
    doc.visibilityState = "hidden"; doc.fire("visibilitychange");
    t += 3 * 60_000; doc.visibilityState = "visible"; doc.fire("visibilitychange");
    assert.equal(connects, 1, "unpaused visible wake after > 2 min reconnects the dropped socket");
    up = false; win.fire("online");
    assert.equal(connects, 2, "unpaused online reconnects too");
    cleanup();
  } finally { Date.now = realNow; }
  const src = read("src/realtime/useRealtimeTables.js");
  assert.match(src, /const wake = \(why, hiddenMs\) => \{[\s\S]{0,400}if \(pausedRef\.current\) return;/);
});

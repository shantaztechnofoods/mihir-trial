// tests/mtViewMemory.test.mjs — 2026-12-26 (owner 2026-12-25 16:49: "ऐप वर्क करता है वैसे वर्क करना चाहिए").
// Machine Tracker keeps its view (tab, filter, department button, search, scope) for the session; a one-shot
// Dashboard request still wins. Also pins the MT CLS fixes (panels above the board drawn with the first paint).
// Each check fails on origin/main e42618f (no view memory; My work joined late; pill added after paint).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { readMtView, saveMtView, cleanMtView, MT_VIEW_DEFAULTS, MT_VIEW_KEY } from "../src/utils/mtViewMemory.js";

const mem = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), _m: m }; };
const read = (p) => fs.readFileSync(new URL(`../src/${p}`, import.meta.url), "utf8");

test("saved view comes back for the same login, per login", () => {
  const s = mem();
  saveMtView("head", { mtTab: "transfer", filter: "partWait", deptPick: "Mechanical", searchQ: "SN-104", scope: "all" }, { storage: s });
  assert.deepEqual(readMtView("head", { storage: s }), { mtTab: "transfer", filter: "partWait", deptPick: "Mechanical", searchQ: "SN-104", scope: "all" });
  assert.deepEqual(readMtView("mech", { storage: s }), { ...MT_VIEW_DEFAULTS }, "another login starts fresh");
});

test("a pending Dashboard / Ready-popup request wins over the remembered view", () => {
  const s = mem();
  saveMtView("admin", { mtTab: "transfer", filter: "hold", searchQ: "x" }, { storage: s });
  assert.deepEqual(readMtView("admin", { storage: s, filterRequest: { filter: "completed", n: 1 } }), { ...MT_VIEW_DEFAULTS });
  assert.equal(readMtView("admin", { storage: s, filterRequest: null }).filter, "hold");
});

test("the default view stores nothing; junk is ignored; storage errors never throw", () => {
  const s = mem();
  saveMtView("admin", { mtTab: "transfer" }, { storage: s }); assert.equal(s._m.size, 1);
  saveMtView("admin", { ...MT_VIEW_DEFAULTS }, { storage: s }); assert.equal(s._m.size, 0);
  s.setItem(`${MT_VIEW_KEY}:admin`, "{not json"); assert.deepEqual(readMtView("admin", { storage: s }), { ...MT_VIEW_DEFAULTS });
  assert.deepEqual(cleanMtView({ mtTab: "evil", filter: "<script>", deptPick: 5, scope: "x", searchQ: "a".repeat(300) }), { ...MT_VIEW_DEFAULTS, searchQ: "a".repeat(120) });
  const bad = { getItem: () => { throw new Error("blocked"); }, setItem: () => { throw new Error("full"); }, removeItem: () => { throw new Error("x"); } };
  assert.deepEqual(readMtView("a", { storage: bad }), { ...MT_VIEW_DEFAULTS });
  assert.doesNotThrow(() => saveMtView("a", { mtTab: "transfer" }, { storage: bad }));
});

test("MachinePage starts from the remembered view and saves it (session only)", () => {
  const MP = read("modules/machine-tracker/MachinePage.jsx");
  assert.match(MP, /readMtView\(currentUser\?\.username \|\| currentUser\?\.id, \{ filterRequest \}\)/);
  assert.match(MP, /useState\(mtView0\.filter\)/); assert.match(MP, /useState\(mtView0\.mtTab\)/);
  assert.match(MP, /useState\(mtView0\.searchQ\)/); assert.match(MP, /useState\(mtView0\.deptPick\)/);
  assert.match(MP, /saveMtView\(/);
  assert.match(read("utils/mtViewMemory.js"), /window\.sessionStorage/);
  assert.doesNotMatch(read("utils/mtViewMemory.js"), /localStorage/);
});

test("MT open has no layout jump: panels above the board are drawn with the first paint", () => {
  const MP = read("modules/machine-tracker/MachinePage.jsx");
  assert.doesNotMatch(MP, /\{idleReady && \(isDeptHead \|\| ownRows\.length > 0\) && \(/, "My work panel must not join late above the board");
  const motion = read("modules/machine-tracker/mtMotion.js");
  assert.match(motion, /useLayoutEffect\(\(\) => installCompactHeader\(rootRef\.current\), \[rootRef\]\)/);
  assert.match(motion, /useLayoutEffect\(\(\) => installLiveChrome\(rootRef\.current\), \[rootRef\]\)/);
  assert.match(read("modules/machine-tracker/PartsBlockingLazy.jsx"), /useState\(\(\) => Ready \|\| Panel\)/);
  assert.match(read("modules/machine-tracker/dispatchLazy.jsx"), /useState\(\(\) => ReadyPanel \|\| LazyPanel\)/);
  assert.match(read("modules/machine-tracker/liveChrome.js"), /if \(v !== headPx\)/, "header height written only when it changed");
});

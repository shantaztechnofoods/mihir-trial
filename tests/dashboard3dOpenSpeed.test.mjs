// tests/dashboard3dOpenSpeed.test.mjs — perf/dashboard-3d-lcp (2026-12-11, owner 10:19
// "chalo sabko kaam pe laga lo"; no logic change, same look).
// Dashboard 3D open froze the screen ~0.65 s (laptop, headless) and the phone Dashboard
// waited on app → Dashboard chunk → its CSS one after the other. These guards keep the
// fixes: the heavy 3D setup runs in short tasks, the static line is joined into fewer
// draw calls (machines + see-through parts untouched), and a stored sign-in preloads the
// Dashboard + the app / Dashboard stylesheets (preload only, same CSS order).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { chunkCss, wantsDashboard, headJs } from "../scripts/vite-login-boot.mjs";
import { DEFAULT_ROLES } from "../src/auth/authStore.js";

const line3d = readFileSync(new URL("../src/modules/dashboard/line3d.js", import.meta.url), "utf8");
const boot = readFileSync(new URL("../scripts/vite-login-boot.mjs", import.meta.url), "utf8");
const at = (s) => { const i = line3d.indexOf(s); assert.ok(i >= 0, `line3d.js lost: ${s}`); return i; };

test("3D open: the drawing buffer is sized before the GPU gets work, and never re-sized to the same size", () => {
  assert.ok(at("if (host.clientWidth > 0) r.setSize(host.clientWidth") < at("host.appendChild(r.domElement)"));
  assert.ok(at("if (host.clientWidth > 0) r.setSize(host.clientWidth") < at("const makeEnv = () =>"));
  assert.match(line3d, /const cur = r\.getSize\(sizeV\); if \(cur\.x !== W \|\| cur\.y !== H \|\| r\.domElement\.width !== Math\.floor\(W \* r\.getPixelRatio\(\)\)/);
});

test("3D open: environment, merges, texture uploads, compile and each program link run as separate short tasks", () => {
  assert.match(line3d, /const steps = \[makeEnv, mergeLite, mergeStatic, \.\.\.textures\.map\(\(t\) => \(\) => \{ if \(t !== envTex\) r\.initTexture\(t\); \}\)\];/);
  assert.match(line3d, /while \(steps\.length\) \{ steps\.shift\(\)\(\); if \(performance\.now\(\) - t0 > SLICE_MS\) \{ setTimeout\(nextStep, 0\); return; \} \}/);
  assert.match(line3d, /try \{ pg\.getUniforms\(\); \} catch \{ \/\* the first frame links it \*\/ \}\n\s*if \(progs\.length && performance\.now\(\) - t0 > SLICE_MS\) \{ setTimeout\(linkNext, 0\); return; \}/);
  assert.match(line3d, /const SLICE_MS = 12;/);
  assert.match(line3d, /setTimeout\(par \? check : linkNext, 0\);/);
  // the environment comes first (the shaders compiled after it read scene.environment); a failure still makes it
  assert.match(line3d, /catch \{ try \{ makeEnv\(\); \} catch \{ \/\* no env \*\/ \} go\(\); \}/);
});

test("3D open: laptop joins only the static, opaque line — never the machines or see-through parts", () => {
  const i = at("const mergeStatic = () => {"), body = line3d.slice(i, i + 2200);
  assert.match(body, /if \(lite \|\| !run\) return;/);
  assert.match(body, /if \(o === holder \|\| !o\.visible\) return; \/\/ machines: never joined/);
  assert.match(body, /!o\.material\.transparent && o\.material\.depthWrite !== false/);
  assert.match(body, /\$\{o\.castShadow \? 1 : 0\}\$\{o\.receiveShadow \? 1 : 0\}/, "shadow settings are part of the join key");
  assert.match(body, /mm\.castShadow = list\[0\]\.castShadow; mm\.receiveShadow = list\[0\]\.receiveShadow;/);
  assert.match(body, /for \(const m of list\) m\.visible = false;/);
  // the phone keeps its own (older) join, unchanged in what it joins
  assert.match(line3d, /const mergeLite = \(\) => \{\n    if \(!lite \|\| !run\) return;/);
});

test("3D open: andon rings + cap are one mesh; repeated rounded boxes share one geometry; all disposed on stop", () => {
  assert.match(line3d, /g\.add\(mesh\(cachedGeo\(`andon-dark\$\{s\},\$\{poleH\}`/);
  assert.match(line3d, /const RB = \(w, h, d, rad = 0\.05, seg = 3\) => cachedGeo\(`rb/);
  assert.match(line3d, /for \(const g of \[lampGeo, capGeo, poleGeo, trackGeo, \.\.\.geoCache\.values\(\)\]\) g\.dispose\(\);/);
});

test("phone first paint: a stored sign-in preloads the Dashboard chunk and the app + Dashboard CSS (preload only)", () => {
  const head = boot.slice(boot.indexOf("const headJs"), boot.indexOf("async function renderMarkup"));
  assert.match(head, /A=\(F\.app\|\|\[\]\)\.concat\(\(D\?F\.dash\|\|\[\]:\[\]\)/);
  assert.match(head, /\.forEach\(function\(h\)\{var l=document\.createElement\("link"\);l\.rel="preload";l\.as="style";l\.crossOrigin="";l\.href=h;/);
  assert.doesNotMatch(head, /l\.rel="stylesheet"/, "never applies a stylesheet early (CSS order stays the app's)");
  assert.match(boot, /files\.dash = chunkFiles\(bundle, "\/src\/modules\/dashboard\/index\.js", base\);/);
  // Machine Tracker (phones) still waits for every preloaded app / Dashboard chunk
  assert.match(head, /mt=function\(\)\{if\(--n===0\)M\.forEach/);
});

test("chunkCss: lists the CSS the given chunks bring, minus the entry's own", () => {
  const bundle = {
    "a.js": { type: "chunk", fileName: "assets/entry.js", isEntry: true, viteMetadata: { importedCss: new Set(["assets/index.css"]) } },
    "b.js": { type: "chunk", fileName: "assets/App.js", viteMetadata: { importedCss: new Set(["assets/App.css", "assets/index.css"]) } },
    "c.js": { type: "chunk", fileName: "assets/dash.js", viteMetadata: { importedCss: new Set(["assets/dash.css"]) } },
    "d.js": { type: "chunk", fileName: "assets/other.js", viteMetadata: { importedCss: new Set(["assets/other.css"]) } },
    "e.css": { type: "asset", fileName: "assets/App.css" },
  };
  assert.deepEqual(chunkCss(bundle, ["/assets/App.js", "/assets/dash.js"], "/"), ["/assets/App.css", "/assets/dash.css"]);
  assert.deepEqual(chunkCss(bundle, [], "/"), []);
});

// Watcher on #572: Production / Department Staff (pages: ["machines"]) must not download the Dashboard.
const fakeLs = (o) => ({ getItem: (k) => (k in o ? o[k] : null) });
const local = (role, extra = {}, roles = DEFAULT_ROLES) => fakeLs({
  erp_session: JSON.stringify({ userId: "u1", loginTime: 1 }),
  erp_users: JSON.stringify([{ id: "u1", username: "x", role, ...extra }]),
  ...(roles ? { erp_roles: JSON.stringify(roles) } : {}),
});
test("wantsDashboard: only a KNOWN role that can open the Dashboard preloads it; unknown → no preload", () => {
  const machinesOnly = Object.entries(DEFAULT_ROLES).filter(([, r]) => r.pages.length === 1 && r.pages[0] === "machines").map(([k]) => k);
  assert.ok(machinesOnly.length >= 1, "a default role whose only page is machines exists");
  for (const r of machinesOnly) assert.equal(wantsDashboard(local(r)), false, r);
  for (const [k, r] of Object.entries(DEFAULT_ROLES)) if (r.pages.includes("dashboard")) assert.equal(wantsDashboard(local(k)), true, k);
  assert.equal(wantsDashboard(local("super_admin")), true);
  assert.equal(wantsDashboard(local(machinesOnly[0], { overrides: { pages: { dashboard: true } } })), true, "per-user override on");
  assert.equal(wantsDashboard(local("Admin", { overrides: { pages: { dashboard: false } } })), false, "per-user override off");
  // cannot read the role → no Dashboard preload (the behaviour before this PR)
  assert.equal(wantsDashboard(fakeLs({ erp_supabase_session: "{}" })), false, "Supabase mode (Trial + Live) keeps no role cache");
  assert.equal(wantsDashboard(local("Admin", {}, null)), false, "no saved roles");
  assert.equal(wantsDashboard(local("NoSuchRole")), false);
  assert.equal(wantsDashboard(fakeLs({ erp_session: JSON.stringify({ userId: "u9" }), erp_users: "[]" })), false, "user not found");
  assert.equal(wantsDashboard(fakeLs({ erp_session: "{bad json" })), false);
  assert.equal(wantsDashboard({ getItem: () => { throw new Error("blocked"); } }), false);
});

test("head script: a machines-only phone login preloads App + Machine Tracker, never the Dashboard JS / CSS", () => {
  const files = { three: [], app: ["/a/App.js"], mt: ["/a/mt.js", "/a/App.js"], dash: ["/a/dash.js", "/a/App.js", "/a/shared.js"], css: ["/a/App.css", "/a/dash.css"], appCss: ["/a/App.css"] };
  const run = (ls) => {
    const links = [];
    const document = { documentElement: { setAttribute() {} }, createElement: () => ({}), head: { appendChild: (l) => links.push(l) } };
    vm.runInNewContext(headJs(files), { window: { matchMedia: () => ({ matches: true }) }, localStorage: ls, document, navigator: {}, matchMedia: () => ({ matches: true }) });
    for (const l of links) if (l.rel === "modulepreload" && l.onload) l.onload(); // app chunks arrived → Machine Tracker follows
    return links.map((l) => `${l.rel}:${l.href}`);
  };
  const prod = run(local(Object.entries(DEFAULT_ROLES).find(([, r]) => r.pages.join() === "machines")[0]));
  assert.ok(!prod.some((h) => /dash/.test(h)), prod.join(" "));
  assert.ok(prod.includes("modulepreload:/a/App.js") && prod.includes("modulepreload:/a/mt.js") && prod.includes("preload:/a/App.css"), prod.join(" "));
  const admin = run(local("Admin"));
  assert.ok(admin.includes("modulepreload:/a/dash.js") && admin.includes("preload:/a/dash.css") && admin.includes("modulepreload:/a/mt.js"), admin.join(" "));
  const supa = run(fakeLs({ erp_supabase_session: "{}" }));
  assert.ok(!supa.some((h) => /dash/.test(h)) && supa.includes("modulepreload:/a/App.js") && supa.includes("preload:/a/App.css"), "unknown role (Supabase) → no Dashboard preload: " + supa.join(" "));
});

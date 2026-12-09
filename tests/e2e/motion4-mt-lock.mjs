// motion4 (2026-12-09) — Machine Tracker is FROZEN: the motion4 layer (src/shared/ui/motion4.css)
// must not change any .mt-premium animation. With and without prefers-reduced-motion, the MT modal,
// popup step and rack panel (mtMotion.css, which reads the Motion v2 --m-* tokens) must compute the
// SAME animation name + duration, and the --m-* tokens the same values, as the bundle with every
// motion4 rule removed (= main before motion4). The watcher caught motion4 zeroing --m-* under
// reduced motion (MT fade 100 ms -> 0); this pins it. LOCAL TEST DATA ONLY.
import { launch, loginAdmin, gotoMachineTracker, makeOk } from "./lib/helpers.mjs";
const { ok, done } = makeOk();
const { b, p, errs } = await launch();
await loginAdmin(p);
// Machine Tracker's CSS (mtMotion.css) is in a lazy chunk: open Machine Tracker and wait until its
// rules are in document.styleSheets, so BOTH readings below see the same MT CSS (was flaky: the
// first reading could run before the chunk's CSS arrived).
await gotoMachineTracker(p);
const mtCss = () => p.waitForFunction(() => [...document.styleSheets].some((sh) => {
  try { return [...sh.cssRules].some((r) => r.cssText.includes("mt-drawer-in")); } catch { return false; }
}), null, { timeout: 15000 }).then(() => true, () => false);
ok("Machine Tracker CSS loaded before reading (mt-drawer-in rule present)", await mtCss());

// Real bundle CSS, synthetic MT markup: the same class chains mtMotion.css targets.
const probe = () => p.evaluate(() => {
  const host = document.createElement("div");
  host.className = "mt-premium"; host.setAttribute("data-m4-probe", "");
  host.innerHTML = '<div class="modal-backdrop"><div class="m4-panel"><div class="accept-step"></div>'
    + '<input aria-invalid="true"><div class="dash-tile"></div></div></div>'
    + '<div class="rack-panel-backdrop"><div class="rack-panel"></div></div>';
  document.body.appendChild(host);
  const cs = (sel) => { const s = getComputedStyle(host.querySelector(sel)); return { name: s.animationName, dur: s.animationDuration }; };
  const out = { backdrop: cs(".modal-backdrop"), panel: cs(".m4-panel"), step: cs(".accept-step"),
    rack: cs(".rack-panel"), input: cs("input"), tile: cs(".dash-tile"),
    tokens: ["--m-micro-out", "--m-small", "--m-medium"].map((t) => getComputedStyle(document.documentElement).getPropertyValue(t).trim()) };
  host.remove();
  return out;
});

// "Same as main": strip motion4's rules from the live stylesheets (they are the only rules naming
// the m4-* keyframes or the --dur-fast token) and read the same elements again.
const stripMotion4 = () => p.evaluate(() => {
  let n = 0;
  for (const sh of document.styleSheets) {
    let rules; try { rules = sh.cssRules; } catch { continue; }
    for (let i = rules.length - 1; i >= 0; i--) if (/m4-(rise|shake|sheen)|--dur-fast|--stagger/.test(rules[i].cssText)) { sh.deleteRule(i); n++; }
  }
  return n;
});
const MT = ["backdrop", "panel", "step", "rack"];
const same = (a, z) => MT.every((k) => a[k].name === z[k].name && a[k].dur === z[k].dur) && JSON.stringify(a.tokens) === JSON.stringify(z.tokens);

await p.emulateMedia({ reducedMotion: "reduce" });
const r = await probe();
await p.emulateMedia({ reducedMotion: "no-preference" });
const n = await probe();
ok("normal motion: m4 shake never runs inside Machine Tracker", n.input.name !== "m4-shake", JSON.stringify(n.input));
ok("normal motion: m4 tile stagger never runs inside Machine Tracker", n.tile.name !== "m4-rise", JSON.stringify(n.tile));

const stripped = await stripMotion4();
ok("Machine Tracker CSS still loaded for the main reading", await mtCss());
ok("motion4 rules found in the bundle (and stripped for the main comparison)", stripped >= 4, `stripped ${stripped}`);
await p.emulateMedia({ reducedMotion: "reduce" });
const r0 = await probe();
ok("reduced motion: every MT animation computes exactly as without motion4 (main)", same(r, r0), JSON.stringify({ with: r, main: r0 }));
await p.emulateMedia({ reducedMotion: "no-preference" });
const n0 = await probe();
ok("normal motion: every MT animation computes exactly as without motion4 (main)", same(n, n0), JSON.stringify({ with: n, main: n0 }));
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);

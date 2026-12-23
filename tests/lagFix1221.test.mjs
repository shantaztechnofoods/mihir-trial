// perf/lag-fix-1221 (owner 2026-12-21 17:53: "बहुत अटक के चल रही है ... उसको फास्ट करो").
// Two forced re-layouts / restyles found by the 21 Dec measurement (390 px, 4x CPU):
//  1. useRowMotion read every row's position after EVERY render of Item Master / Vendors /
//     Purchase — also while the next page was being drawn — forcing a layout of the whole
//     screen (150–350 ms). Now it reads again only when the rows (or the window width) changed.
//  2. The toast lane wrote two CSS variables on <html> on every tap, key and scroll frame,
//     which restyles the whole page; now it writes only a changed value.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const ROW = read("src/shared/motion/useRowMotion.js");
const LANE = read("src/shared/ui/toastLane.js");

test("useRowMotion: sameRows compares row elements by identity and order", () => {
  const src = ROW.match(/export function sameRows\(a, b\) \{[\s\S]*?\n\}/)[0].replace("export ", "");
  const sameRows = new Function(`${src}; return sameRows;`)();
  const a = {}, b = {}, c = {};
  assert.equal(sameRows(null, [a]), false);
  assert.equal(sameRows([a, b], [a, b]), true);
  assert.equal(sameRows([a, b], [b, a]), false);
  assert.equal(sameRows([a, b], [a, b, c]), false);
  assert.equal(sameRows([], []), true);
});

test("useRowMotion: positions are re-read only when the rows or the width changed", () => {
  assert.match(ROW, /if \(typeof requestAnimationFrame === "function" && !\(sameRows\(s\.measured, kids\) && s\.width === width\)\)/);
  assert.match(ROW, /measure\(s, el\); s\.measured = kids; s\.width = width;/);
  // the pending read is cancelled on unmount (it used to fire after the page had switched)
  assert.match(ROW, /cancelAnimationFrame\(st\.current\.raf\); cancelIdle\(st\.current\.timer\);/);
  // no layout read inside the commit: the width check is a resize counter, the read waits for idle time
  assert.match(ROW, /const width = resizeGen;/);
  assert.doesNotMatch(ROW, /window\.innerWidth/);
  assert.match(ROW, /requestIdleCallback\(fn, \{ timeout: 600 \}\)/);
  // off-screen (content-visibility skipped) rows keep no column widths: reading them laid every skipped row out
  assert.match(ROW, /cells: r\.tagName === "TR" && !skipped\(r\) \? Array\.from\(r\.children, \(c\) => c\.offsetWidth\) : null/);
  assert.match(ROW, /checkVisibility\(\{ contentVisibilityAuto: true \}\)/);
  // the animation itself is unchanged: new rows get wu-row-in, removed rows a ghost copy
  assert.match(ROW, /c\.classList\.add\("wu-row-in"\)/);
  assert.match(ROW, /ghostOut\(el, c, g\)/);
});

test("phone drawer: focus goes back to the opener after the next paint, not inside the page-switch commit", () => {
  const SB = read("src/app/layout/Sidebar.jsx");
  assert.match(SB, /try \{ requestAnimationFrame\(\(\) => setTimeout\(back, 0\)\); \} catch \{ back\(\); \}/);
  assert.match(SB, /opener\.focus\(\{ preventScroll: true \}\)/);
  // opening: the first entry is focused after the paint that slides the drawer in (cancelled if it closes first)
  assert.match(SB, /if \(first\) \{ try \{ focusRaf = requestAnimationFrame\(\(\) => \{ focusTmo = setTimeout\(focusFirst, 0\); \}\); \} catch \{ focusFirst\(\); \} \}/);
  assert.match(SB, /cancelAnimationFrame\(focusRaf\); clearTimeout\(focusTmo\);/);
  // never steals focus the person already moved elsewhere
  assert.match(SB, /if \(!document\.contains\(opener\) \|\| \(a && a !== document\.body && !el\.contains\(a\)\)\) return;/);
});

test("toast lane: the CSS variables are written only when the value changed", () => {
  // 2026-12-23 (MT audit M10): written on the lane hosts' own rule (lane), no longer on <html>.
  assert.match(LANE, /if \(nextTop !== lastTop\) \{ lastTop = nextTop; lane\.setProperty\("--toast-lane-top", nextTop\); \}/);
  assert.match(LANE, /if \(nextNext !== lastNext\) \{ lastNext = nextNext; lane\.setProperty\("--toast-lane-next", nextNext\); \}/);
  assert.doesNotMatch(LANE, /(root\.style|lane)\.setProperty\("--toast-lane-top", `\$\{top\}px`\)/);
  // the lane is measured after the paint (layout clean), not inside the frame of the tap / key
  assert.match(LANE, /raf = window\.requestAnimationFrame\(\(\) => \{ raf = 0; tmo = setTimeout\(sync, 0\); \}\);/);
  assert.match(LANE, /if \(tmo\) clearTimeout\(tmo\);/);
});

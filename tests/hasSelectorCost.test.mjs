// perf/lag-fix-1221 (owner 2026-12-21 17:53: "बहुत अटक के चल रही है ... उसको फास्ट करो").
//
// Root cause of the lag measured on 21 Dec (390 px, 4x CPU): Chrome keeps ONE shared
// invalidation set for every CSS rule that has a selector part AFTER a :has() — e.g.
// `.x:has(> .y) > button`. Each DOM insert or remove anywhere (a typed letter in a search
// box, a sheet opening, a card mounting) invalidated <body> for :has, and that set held
// `button`, `span`, `input`, `textarea`, `.flex-1`, `.bg-white`, `.uppercase`, … so ~270
// elements were restyled per change: 13 ms per DOM change unthrottled (~50 ms on a phone),
// many times per tap. Rewritten without the trailing part: 0.3 ms.
//
// This test keeps it from coming back: in src/**/*.css a :has() may be followed by more
// selector parts ONLY when the parts after it name rare things (an id or one of the
// classes below, a few elements each). Rewrite anything else with the :has() on the
// subject, e.g. `.x:has(> .y) > button` → `.x > .y ~ button, .x > button:has(~ .y), .x > button.y`.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const RARE = new Set(["page-header-actions", "mt-jobs-label", "rcs-sn-text", "rcs-n", "arrival-banner"]);   // arrival-banner: one element per page (MT audit 2026-12-23 m9)
// The Machine Tracker card's "5 row actions" rule: its tail names only the card's records / danger
// buttons (a few per card). Counting siblings has no form without :has() on the parent.
const ALLOW = new Set(['html body .mt-premium .mt-card-actions:has(> :nth-child(5 of [data-act="records"], .rcs-card-btn, [data-act="danger"])):not(:has(> :nth-child(6 of [data-act="records"], .rcs-card-btn, [data-act="danger"]))) > :is([data-act="records"], .rcs-card-btn, [data-act="danger"])']);

const cssFiles = (dir) => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? cssFiles(p) : n.endsWith(".css") ? [p] : [];
});

// Every selector list in a CSS text (comments stripped; @-rule preludes skipped).
export function selectors(css) {
  const out = [];
  const s = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let buf = "";
  for (const ch of s) {
    if (ch === "{") { const sel = buf.trim(); if (sel && !sel.startsWith("@")) out.push(sel); buf = ""; }
    else if (ch === "}" || ch === ";") buf = "";
    else buf += ch;
  }
  return out;
}

const splitTop = (sel, sep) => { const parts = []; let d = 0, cur = ""; for (const ch of sel) { if (ch === "(") d++; if (ch === ")") d--; if (ch === sep && d === 0) { parts.push(cur); cur = ""; } else cur += ch; } parts.push(cur); return parts; };

// The selector text that follows the LAST top-level :has(...) of one complex selector, or null.
export function afterHas(complex) {
  let d = 0, end = -1;
  for (let i = 0; i < complex.length; i++) {
    if (d === 0 && complex.startsWith(":has(", i)) { let k = i + 4, dd = 0; for (; k < complex.length; k++) { if (complex[k] === "(") dd++; if (complex[k] === ")") { dd--; if (dd === 0) break; } } end = k; i = k; continue; }
    if (complex[i] === "(") d++; if (complex[i] === ")") d--;
  }
  if (end < 0) return null;
  const rest = complex.slice(end + 1);
  const m = rest.match(/^[^\s>+~]*/);            // the rest of the :has() compound itself (e.g. `:not(.x)`)
  const tail = rest.slice(m[0].length).trim();
  return tail || null;
}

// A tail is cheap when its LAST compound names an id or a rare class.
export function cheapTail(tail) {
  const last = tail.split(/[\s>+~]+/).filter(Boolean).pop() || "";
  if (/^#[\w-]+/.test(last)) return true;
  const cls = (last.match(/\.([\w-]+)/) || [])[1];
  return !!cls && RARE.has(cls);
}

test("afterHas / cheapTail read selectors the way the rule needs", () => {
  assert.equal(afterHas(".a:has(> .b) > button"), "> button");
  assert.equal(afterHas(".a > button:has(~ .b)"), null);
  assert.equal(afterHas(".a:not(:has(svg))"), null);
  assert.equal(afterHas("body:has(.m) #erp-build-badge"), "#erp-build-badge");
  assert.equal(cheapTail("#erp-build-badge"), true);
  assert.equal(cheapTail("> button"), false);
  assert.equal(cheapTail("> .flex-1"), false);
  assert.equal(cheapTail(".page-header-actions"), true);
});

test("no CSS rule puts a common selector part after :has() (it restyles the page on every DOM change)", () => {
  const bad = [];
  for (const f of cssFiles(join(ROOT, "src"))) {
    for (const list of selectors(readFileSync(f, "utf8"))) {
      for (const complex of splitTop(list, ",")) {
        const tail = afterHas(complex.trim());
        if (tail && !cheapTail(tail) && !ALLOW.has(complex.trim())) bad.push(`${f.slice(ROOT.length + 1)}: ${complex.trim()}`);
      }
    }
  }
  assert.deepEqual(bad, [], `selector parts after :has() — rewrite with the :has() on the subject:\n${bad.join("\n")}`);
});

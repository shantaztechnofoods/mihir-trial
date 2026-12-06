// 2026-12-05 — buttons with no click action are hidden (feature map, PR #364).
// A dead button confuses workers; these must not come back without a handler.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("AI Assistant: no dead 'Auto-create all POs' button", () => {
  const src = read("src/modules/ai-assistant/AIPage.jsx");
  assert.doesNotMatch(src, /<Btn[^>]*>(?:(?!<\/Btn>).)*Auto-create all POs/s);
});

test("Analytics: no dead header buttons (All time / Email Report / Download PDF)", () => {
  const src = read("src/modules/analytics/AnalyticsPage.jsx");
  for (const label of ["All time", "Email Report", "Download PDF"]) {
    assert.doesNotMatch(src, new RegExp(`<Btn[^>]*>(?:(?!</Btn>).)*${label}`, "s"), label);
  }
});

// ── CHAUKIDAR check 3 (2026-12-06): no dead <button>/<Btn>/role="button" anywhere ──
// A <button> or <Btn> with no onClick, no type="submit", no href, no disabled and
// no {...spread} does nothing when a worker taps it. Same for any element with
// role="button" and no onClick. Fails only on NEW ones: current offenders are
// listed below as "file::label" with a reason. See docs/CHAUKIDAR.md.
import { srcFiles, readSrc as readSrcFile } from "./helpers/source.mjs";
const blank = (c) => c
  .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
  .replace(/(^|[\s;{}()])\/\/.*$/gm, (m, pre) => pre + " ".repeat(m.length - pre.length));
function openingTag(src, start) {
  let depth = 0, q = null;
  for (let j = start + 1; j < src.length; j++) {
    const ch = src[j];
    if (q) { if (ch === q && src[j - 1] !== "\\") q = null; continue; }
    if (ch === '"' || ch === "'" || ch === "`") { if (depth > 0 || ch !== "`") q = ch; continue; }
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === ">" && depth === 0) return src.slice(start, j + 1);
  }
  return src.slice(start, start + 400);
}
export function deadButtonHits(dirs = ["src/app", "src/modules", "src/shared"]) {
  const hits = [];
  for (const f of dirs.flatMap((d) => srcFiles(d))) {
    const src = blank(readSrcFile(f));
    const live = /\bonClick\s*=|\bonclick\s*=|type=["'{]+submit|\bhref\s*=|\bdisabled\b|\{\s*\.\.\.|\bonMouseDown\s*=|\bonPointerDown\s*=/;
    for (const m of src.matchAll(/<(button|Btn)\b/g)) {
      const tag = openingTag(src, m.index);
      if (live.test(tag)) continue;
      const close = src.indexOf(`</${m[1]}>`, m.index + tag.length);
      const inner = close > 0 ? src.slice(m.index + tag.length, close) : "";
      let label = inner.replace(/<[^>]*>|\{[^}]*\}/g, " ").replace(/\s+/g, " ").trim().slice(0, 24).trim();
      if (!label) label = (inner.match(/\be=["']([^"']+)["']/) || tag.match(/\btitle=["']([^"']+)["']/) || ["", "(icon)"])[1];
      hits.push({ file: f, line: src.slice(0, m.index).split("\n").length, key: `${m[1]}:${label}` });
    }
    for (const m of src.matchAll(/role=["']button["']/g)) {
      const open = src.lastIndexOf("<", m.index);
      const tag = openingTag(src, open);
      if (/\bonClick\s*=|\{\s*\.\.\./.test(tag)) continue;
      hits.push({ file: f, line: src.slice(0, m.index).split("\n").length, key: `role=button:${tag.slice(1, 12).split(/\s/)[0]}` });
    }
  }
  return hits;
}
const DEAD_BUTTON_ALLOW = {
  "src/modules/ai-assistant/AIPage.jsx::Btn:Reset": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/ai-assistant/AIPage.jsx::Btn:Generate Report": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/ai-assistant/AIPage.jsx::Btn:WA alert to vendors": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/ai-assistant/AIPage.jsx::Btn:Email daily report": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/ai-assistant/AIPage.jsx::Btn:Generate analytics PDF": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/dashboard/DashboardPage.jsx::Btn:WhatsApp Alert": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/dashboard/DashboardPage.jsx::Btn:Send Report": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/order-pipeline/PurchasePage.jsx::Btn:WA Reminder": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/order-pipeline/PurchasePage.jsx::Btn:⚡": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
  "src/modules/vendors/VendorsPage.jsx::Btn:✉️": "dead button found by chaukidar (audit 2026-12-06); wire it or hide it, then delete this line",
};
test("chaukidar 3: no NEW <button>/<Btn>/role=button without an action", (t) => {
  const hits = deadButtonHits();
  if (process.env.CHAUKIDAR_PRINT) for (const h of hits) console.log(`[check3] "${h.file}::${h.key}" (${h.file}:${h.line})`);
  const fresh = hits.filter((h) => !(`${h.file}::${h.key}` in DEAD_BUTTON_ALLOW)).map((h) => `${h.file}:${h.line} [${h.key}]`);
  const stale = Object.keys(DEAD_BUTTON_ALLOW).filter((k) => !hits.some((h) => `${h.file}::${h.key}` === k));
  if (stale.length) t.diagnostic(`dead-button allowlist entries no longer hit — delete them: ${stale.join(", ")}`);
  assert.deepEqual(fresh, [], "button with no onClick / type=submit / href / disabled — wire it or remove it");
});

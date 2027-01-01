// Machine Tracker premium items 1-3 (owner 2026-12-17 16:26 IST, UI only):
//  1 · one fixed line icon per department beside its name (never instead of it)
//  2 · the part's Item Master photo where a part is owed / missing (placeholder when none)
//  3 · smoother signature ink ON SCREEN — the stored SVG stays byte-identical.
// NEVER-AGAIN pins: each would fail on the code before this change.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Boxes, Wrench, Zap, Gauge, BadgeCheck, LayoutGrid } from "lucide-react";
import { STAGE_COLORS, DISPLAY_STAGE_COLORS } from "../src/shared/machineStages.js";
import { STAGE_ICONS, stageIconColor, ELECTRICAL_ICON_LIGHT, ELECTRICAL_ICON_DARK } from "../src/shared/ui/stageIcons.js";
import { buildPartPhotoIndex, partPhotoSrc } from "../src/shared/ui/partPhoto.js";
import { INK_MIN_W, INK_MAX_W, widthForSpeed, nextInkWidth, strokeWidths, drawInkStroke } from "../src/shared/ui/inkSmooth.js";
import { strokesToSvg, svgToStrokes } from "../src/utils/savedSignature.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// ── 1 · department icons ─────────────────────────────────────────────────────
test("item 1: the department → icon map is fixed and STAGE_COLORS is unchanged", () => {
  assert.equal(STAGE_ICONS.Assembly, Boxes);
  assert.equal(STAGE_ICONS.Mechanical, Wrench);
  assert.equal(STAGE_ICONS.Electrical, Zap);
  assert.equal(STAGE_ICONS.Trial, Gauge);
  assert.equal(STAGE_ICONS.Ready, BadgeCheck);
  assert.equal(STAGE_ICONS.Rack, LayoutGrid);
  assert.equal(STAGE_ICONS["BOM Issued"], LayoutGrid, "BOM Issued is the rack");
  assert.deepEqual(STAGE_COLORS, { "BOM Issued": "#2E50D6", Assembly: "#8b5cf6", Mechanical: "#D97706", Electrical: "#eab308", Trial: "#0e7490", Ready: "#22c55e" });
  assert.equal(stageIconColor("Ready"), DISPLAY_STAGE_COLORS.Ready);
  assert.equal(stageIconColor("Assembly"), STAGE_COLORS.Assembly);
  assert.equal(stageIconColor("Rack"), STAGE_COLORS["BOM Issued"]);
  // Electrical icon: #a16207 on light (4.92:1), the department yellow on dark; the department colour itself is unchanged
  assert.equal(ELECTRICAL_ICON_LIGHT, "#a16207"); assert.equal(ELECTRICAL_ICON_DARK, "#eab308");
  assert.equal(stageIconColor("Electrical"), "var(--stage-icon-electrical, #a16207)");
  assert.equal(DISPLAY_STAGE_COLORS.Electrical, "#eab308");
  const css = read("src/shared/ui/stageIcon.css");
  assert.match(css, /:root \{ --stage-icon-electrical: #a16207; \}/);
  assert.match(css, /html\[data-theme="dark"\] \{ --stage-icon-electrical: #eab308; \}/);
  assert.match(read("src/modules/machine-tracker/CardStepper.jsx"), /color=\{done \? null : "#6b7280"\}/, "a reached stage uses the icon colour (darker Electrical)");
  // size budget (watcher #703): lucide stays out of machineStages.js (and so out of the machineStages / haptics chunks)
  const ms = read("src/shared/machineStages.js");
  assert.doesNotMatch(ms, /lucide-react|STAGE_ICONS/);
  assert.match(read("src/shared/ui/stageIcons.js"), /from "lucide-react"/);
  const src = read("src/shared/ui/StageIcon.jsx");
  assert.match(src, /aria-hidden="true"/, "decorative: the words stay the label");
  assert.match(src, /data-stage-icon=\{stage\}/);
  assert.doesNotMatch(src, /[\u{1F300}-\u{1FAFF}]/u, "no emoji");
});

test("item 1: the icon sits BESIDE the name on the boarding pass, stepper, staff card header and tiles", () => {
  const bp = read("src/modules/machine-tracker/BoardingPass.jsx");
  assert.match(bp, /data-bp-from><StageIcon stage=\{from\} size=\{16\} \/>\{from\}<\/b>/);
  assert.match(bp, /data-bp-to><StageIcon stage=\{to\} size=\{16\} \/>\{to\}<\/b>/);
  const st = read("src/modules/machine-tracker/CardStepper.jsx");
  assert.match(st, /\{heldHere \? "ON HOLD" : <><StageIcon stage=\{stage\} size=\{14\}[^>]*\/>\{stage\}<\/>\}/, "the word stays; ON HOLD keeps its words");
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /in <span className="whitespace-nowrap"><StageIcon stage=\{dept\} \/>\{dept\}<\/span>/);
  assert.match(mp, /from <span className="whitespace-nowrap"><StageIcon stage=\{h\.fromDepartment\} \/>\{(h\.fromDepartment|fromDeptWord\(h\))\}<\/span>/);
  // 2027-01-01 (owner 11:35): the "On the rack for you" card list became the rack view (crates: slot name + state word)
  assert.match(mp, /<div data-mt-rack-section data-staff-section=\{rackOnlyView \? "On the rack for you" : undefined\}>/);
  assert.match(mp, /<StageIcon stage=\{d\} size=\{16\} \/>\{d\}<\/span>/, "staff header: each of my departments");
  // 2026-12-25 15:04 (owner "decision aap lo"): the summary boxes are one line in the Factory line band; the icon stays beside the label.
  assert.match(read("src/modules/machine-tracker/MtNavSummary.jsx"), /\{c\.stage && StageIcon && <StageIcon stage=\{c\.stage\} size=\{14\} \/>\}\{c\.label\}/);
  assert.match(mp, /label: "Ready",[^\n]*stage: "Ready" \}/);
  assert.match(mp, /label: "Waiting release",[^\n]*stage: "Rack" \}/);
});

// ── 2 · part photos ──────────────────────────────────────────────────────────
test("item 2: the part photo comes from the Item Master item (pick-list source), safe, placeholder when none", () => {
  const items = {
    Mechanical: [{ code: "BRG-6204", name: "Bearing 6204", photo: "https://cdn.example.com/brg.jpg" }, { code: "SH-1", name: "Shaft", photo: "" }],
    Electrical: [{ code: "MTR-1", name: "Motor 1HP", photo: "javascript:alert(1)" }, { code: "PNL", name: "Panel", photo: "data:image/png;base64,iVBORw0KGgo=" }],
  };
  const idx = buildPartPhotoIndex(items);
  assert.equal(partPhotoSrc(idx, "BRG-6204"), "https://cdn.example.com/brg.jpg");
  assert.equal(partPhotoSrc(idx, " brg-6204 "), "https://cdn.example.com/brg.jpg", "code match ignores case and spaces");
  assert.equal(partPhotoSrc(idx, "SH-1"), "", "no photo → placeholder");
  assert.equal(partPhotoSrc(idx, "MTR-1"), "", "unsafe URL never reaches <img>");
  assert.equal(partPhotoSrc(idx, "PNL"), "data:image/png;base64,iVBORw0KGgo=");
  assert.equal(partPhotoSrc(idx, "NOPE"), "", "unknown code → placeholder");
  assert.equal(partPhotoSrc(idx, "", "bearing 6204"), "https://cdn.example.com/brg.jpg", "a job with only a name");
  assert.equal(partPhotoSrc(idx, "NOPE", "Bearing 6204"), "", "a code wins over the name");
  assert.equal(partPhotoSrc(buildPartPhotoIndex([{ code: "A", photo: "https://x.example/a.png" }]), "A"), "https://x.example/a.png", "a flat list works too");
  assert.equal(partPhotoSrc(buildPartPhotoIndex(null), "A"), "");
  // NEVER-AGAIN (watcher #703): two items share a name → a job with no code gets the placeholder, never one of their photos
  const twins = buildPartPhotoIndex({ Electrical: [
    { code: "M-1", name: "Motor 1HP", photo: "https://cdn.example.com/m1.jpg" },
    { code: "S-9", name: "Motor 1HP", photo: "https://cdn.example.com/s9.jpg" },
  ] });
  assert.equal(partPhotoSrc(twins, "", "Motor 1HP"), "", "ambiguous name → placeholder");
  assert.equal(partPhotoSrc(twins, null, "motor 1hp"), "");
  assert.equal(partPhotoSrc(twins, "S-9", "Motor 1HP"), "https://cdn.example.com/s9.jpg", "the code still finds its own photo");
  assert.equal(partPhotoSrc(null, "A"), "");
  // Same source as the BOM pick list.
  assert.match(read("src/modules/bom/pickList.js"), /photo: \(inv && inv\.photo\) \|\| ""/);
});

test("item 2: PartThumb is a fixed lazy box with a box-icon placeholder and no broken image", () => {
  const src = read("src/shared/ui/PartThumb.jsx");
  assert.match(src, /loading="lazy"/);
  assert.match(src, /width=\{size\} height=\{size\}/);
  assert.match(src, /onError=\{\(\) => setBroken\(src\)\}/, "a broken URL falls back to the placeholder");
  assert.match(src, /<Package /);
  assert.match(src, /style=\{\{ width: size, height: size \}\}/, "the box never changes size (no layout shift)");
  const css = read("src/shared/ui/partThumb.css");
  assert.match(css, /border-radius: 8px/);
  assert.match(css, /object-fit: cover/);
});

test("item 2: the photo is on the Missing chip, the View pending Parts side, the checklist drawer, the saved part row and Part received", () => {
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(mp, /data-card-missing=\{machine\.id\}[\s\S]{0,700}<MissingPhotos jobs=\{notIssuedOpenFor\(machine\)\} photoFor=\{partPhotoFor\(items\)\} \/>/);
  const prem = read("src/modules/machine-tracker/mtPremium.jsx");
  assert.match(prem, /className="mt-missing-photos" aria-hidden="true"/);
  assert.match(prem, /<PartThumb key=\{p\.id\} src=\{photoFor\(p\)\} size=\{36\} \/>/);
  assert.match(mp, /Missing: \{notIssuedOpenFor\(machine\)\.slice\(0, 2\)\.map\(missingLabel\)/, "the words stay");
  assert.match(mp, /\{isReceive && <PartThumb src=\{partPhotoFor\(items\)\(p\)\} size=\{40\} className="mt-recv-photo" \/>\}/);
  assert.match(mp, /renderOrigin=\{jobOrigin\} photoFor=\{partPhotoFor\(items\)\} \/>/);
  assert.match(mp, /<MachineJobsSheet machine=\{m\} users=\{allUsers\} photoFor=\{partPhotoFor\(items\)\}/);
  assert.match(mp, /photoFor=\{partPhotoFor\(items\)\} canReceive=\{canReceiveJob\}/);
  assert.equal((mp.match(/inventory=\{inventoryFlat\} photoFor=\{partPhotoFor\(items\)\}/g) || []).length, 2);
  const sheet = read("src/modules/machine-tracker/MachineJobsSheet.jsx");
  assert.match(sheet, /\{photoFor && <PartThumb src=\{photoFor\(p\)\} size=\{40\} className="mjs-part-photo" \/>\}/);
  const ck = read("src/modules/pending-jobs/JobChecklist.jsx");
  assert.match(ck, /\{isPart && photoFor && <PartThumb src=\{photoFor\(p\)\} size=\{36\} className="pjc-photo" \/>\}/);
  const rows = read("src/modules/pending-jobs/PendingJobRows.jsx");
  assert.match(rows, /\{photoFor && <PartThumb src=\{photoFor\(r\)\} size=\{36\} \/>\}/);
});

test("item 2: partPhotoFor caches one index per Item Master object; MachinePage.jsx does not grow (line cap)", async () => {
  const src = read("src/modules/machine-tracker/mtPremium.jsx");
  assert.match(src, /const cache = new WeakMap\(\)/);
  assert.match(src, /export function partPhotoFor\(items\)/);
  const mp = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.doesNotMatch(mp, /buildPartPhotoIndex|useMemo\(\(\) => buildPartPhotoIndex/, "no index built in MachinePage itself");
  assert.ok(mp.split("\n").length <= 5800, "MachinePage.jsx stays under its 5800-line cap");
});

// ── 3 · signature ink ────────────────────────────────────────────────────────
const STROKES = [
  [{ x: 10, y: 20 }, { x: 10.04, y: 21.96 }, { x: 33.333, y: 44.449 }, { x: 399.95, y: 0.05 }],
  [{ x: 200, y: 75 }],
  [{ x: 0, y: 150 }, { x: 12.25, y: 13.75 }],
];
// The SVG the pad wrote BEFORE this change (origin/main e9ee0a0 toSvg) for STROKES.
const GOLDEN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 150" width="400" height="150" fill="none" stroke="#111" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="10.0,20.0 10.0,22.0 33.3,44.4 399.9,0.1" /><polyline points="200.0,75.0" /><polyline points="0.0,150.0 12.3,13.8" /></svg>';

test("item 3 NEVER-AGAIN: the stored signature SVG is byte-identical for a fixed stroke list", () => {
  const pad = read("src/shared/ui/SignaturePad.jsx");
  const m = pad.match(/const toSvg = \(list\) => \{([\s\S]*?)\n {2}\};/);
  assert.ok(m, "SignaturePad keeps its toSvg");
  const toSvg = new Function("list", "WIDTH", "HEIGHT", m[1]);
  assert.equal(toSvg(STROKES, 400, 150), GOLDEN);
  assert.equal(strokesToSvg(STROKES), GOLDEN, "saved-signature copy writes the same SVG");
  assert.equal(strokesToSvg(svgToStrokes(GOLDEN)), GOLDEN, "a saved signature round-trips unchanged");
  // Screen widths never leak into what is stored.
  assert.doesNotMatch(m[1], /widthsRef|curWidthsRef|lineWidth/);
  assert.match(m[1], /stroke-width="2"/);
});

test("item 3: speed-based width is clamped 1.6-3.2 px, slow is thicker than fast, and eases", () => {
  assert.equal(INK_MIN_W, 1.6); assert.equal(INK_MAX_W, 3.2);
  assert.equal(widthForSpeed(0), 3.2);
  assert.equal(widthForSpeed(100), 1.6);
  assert.ok(widthForSpeed(0.3) > widthForSpeed(1.5));
  for (const [d, t] of [[0, 16], [500, 1], [3, 0], [NaN, NaN], [-5, 10]]) {
    const w = nextInkWidth(2.4, d, t);
    assert.ok(w >= 1.6 && w <= 3.2, `${d}/${t} → ${w}`);
  }
  const slow = strokeWidths([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }], [0, 16, 32, 48]);
  const fast = strokeWidths([{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 80, y: 0 }, { x: 120, y: 0 }], [0, 8, 16, 24]);
  assert.ok(slow[3] > fast[3], "slow stroke ends thicker");
  assert.ok(Math.abs(fast[1] - fast[0]) < 0.6, "no sudden jump in width");
});

test("item 3: the screen draws quadratic curves through midpoints (not straight segments)", () => {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => (k === "lineWidth" ? 2 : (...a) => calls.push([k, ...a])), set: (_, k, v) => { calls.push(["set", k, v]); return true; } });
  drawInkStroke(ctx, [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 10 }, { x: 30, y: 10 }], [2.4, 2.4, 2.4, 2.4]);
  const quads = calls.filter((c) => c[0] === "quadraticCurveTo");
  assert.equal(quads.length, 2);
  assert.deepEqual(quads[0].slice(1), [10, 0, 15, 5], "control = the point, end = the next midpoint");
  assert.ok(calls.some((c) => c[0] === "set" && c[1] === "lineWidth" && c[2] === 2.4));
  const pad = read("src/shared/ui/SignaturePad.jsx");
  assert.match(pad, /ink\.drawInkSegment\(ctx, pts, ws, pts\.length - 1\)/, "live drawing uses the same segments");
  assert.match(pad, /ink\.drawInkStroke\(ctx, s, widthsRef\.current\[k\] \|\| null\)/, "repaint uses the same segments");
  // size budget (watcher #703): the smoothing code loads on demand, outside the shared pad chunk, and every
  // stroke is repainted smooth once it arrives
  assert.match(pad, /import\("\.\/inkSmooth\.js"\)/);
  assert.doesNotMatch(pad, /^import [^\n]*inkSmooth/m, "no static import of the smoothing code");
  assert.match(pad, /\}, \[strokes, inkReady\]\);/);
});

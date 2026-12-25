// 2026-12-25 (fix/erp-hunt-a-1225) — bug hunt section A: UI / telemetry only, no logic change.
// Each test fails on main (9d3ff9f) and passes with the fix.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const read = (f) => fs.readFileSync(path.join(ROOT, f), "utf8");
const code = (s) => s.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");

// ── A1: the admin "Today:" row said the late count twice (line + chip) ──────────
test("A1: admin Today row leaves 'late' out of the TodayLine while the '● N late' chip shows it (display only)", () => {
  const MP = read("src/modules/machine-tracker/MachinePage.jsx");
  assert.match(MP, /omit=\{\["sent", "late", "held"\]\.filter\(\(k\) => !\(todayStats && todayStats\[k\]\) \|\| \(k === "late" && lateNow\.length > 0\)\)\} className=\{`mt-today-stats/);
  // the chip that carries it is unchanged: same list, same filter
  assert.match(MP, /\{ key: "late",\s+tab: "production", icon: "🔴", n: lateNow\.length,\s+word: "late"/);
  // pure check of the omit rule with the real todayParts
});
test("A1: the omit rule — late hidden only when the chip is there; zero counts hidden as before", async () => {
  const { todayParts } = await import("../src/modules/machine-tracker/mtUx.js");
  const omitFor = (todayStats, lateNowLen) => ["sent", "late", "held"].filter((k) => !(todayStats && todayStats[k]) || (k === "late" && lateNowLen > 0));
  assert.deepEqual(omitFor({ accepted: 0, sent: 2, late: 2, held: 1 }, 2), ["late"]);
  assert.deepEqual(omitFor({ accepted: 0, sent: 2, late: 2, held: 1 }, 0), [], "no chip → the line still says it (nothing disappears)");
  assert.deepEqual(omitFor({ accepted: 3, sent: 0, late: 0, held: 0 }, 0), ["sent", "late", "held"]);
  assert.ok(!todayParts({ accepted: 0, sent: 2, late: 2, held: 1 }, ["late"]).some((p) => p.key === "late"));
});

// ── A4: self-heal reports were Sentry Issues titled "Module.y_" ─────────────────
test("A4: self-heal goes to Sentry Logs (logger.info, self_heal=true + kind), never captureMessage → Issue", async () => {
  const S = read("src/shared/sentry.js");
  assert.doesNotMatch(code(S), /captureMessage\(c\.message|captureMessage\(q\.heal/, "no self-heal Issue any more");
  assert.match(S, /S\.logger\.info\(l\.message, l\.attributes\)/);
  assert.match(read("src/shared/sentrySdk.js"), /export \{ logger \} from "@sentry\/react";/);
  const sentry = await import("../src/shared/sentry.js");
  const c = sentry.selfHealCapture("stale_bundle_reload_done", { why: "page" });
  assert.deepEqual(sentry.selfHealLog(c), { message: "Self-heal: stale_bundle_reload_done", attributes: { self_heal: "true", self_heal_kind: "stale_bundle_reload_done", why: "page" } });
  assert.deepEqual(c.options.fingerprint, ["self-heal", "stale_bundle_reload_done"], "fingerprint kept for the breadcrumb/legacy shape");
  assert.equal(c.options.level, "info");
  // logs are scrubbed like events
  const l = sentry.scrubLog({ message: "Self-heal: x a@b.co", attributes: { token: "abc", self_heal: "true" } });
  assert.equal(l.message, "Self-heal: x [email]"); assert.equal(l.attributes.token, "[Filtered]"); assert.equal(l.attributes.self_heal, "true");
  // the self-heal behaviour itself is unchanged: same report calls in utils/selfHeal.js
  const H = read("src/utils/selfHeal.js");
  for (const k of ["update_prompt_shown", "stale_bundle_reload", "stale_bundle_reload_done"]) assert.match(H, new RegExp(`reportSelfHeal\\("${k}"`));
});

// ── A5: recovered chunk-load errors still reached Sentry ────────────────────────
const chunkEvent = { exception: { values: [{ type: "TypeError", value: "Failed to fetch dynamically imported module: https://x/assets/Page-abc.js" }] } };
const otherEvent = { exception: { values: [{ type: "TypeError", value: "x is undefined" }] } };
test("A5: a chunk error is held only while a self-heal reload is scheduled (grace window); else sent", async () => {
  const sentry = await import("../src/shared/sentry.js");
  assert.equal(sentry.isChunkLoadEvent(chunkEvent), true);
  assert.equal(sentry.isChunkLoadEvent({ message: "Importing a module script failed." }), true);
  assert.equal(sentry.isChunkLoadEvent(otherEvent), false);
  const t0 = 1_000_000;
  assert.equal(sentry.isRecoveringChunkEvent(chunkEvent, t0, t0 + 500), true, "reload scheduled → hold");
  assert.equal(sentry.isRecoveringChunkEvent(chunkEvent, 0, t0), false, "no reload scheduled → report");
  assert.equal(sentry.isRecoveringChunkEvent(chunkEvent, t0, t0 + sentry.CHUNK_RELOAD_GRACE_MS + 1), false, "page still here after the grace → reload failed → report");
  assert.equal(sentry.isRecoveringChunkEvent(otherEvent, t0, t0 + 500), false, "a real bug is always reported");
  assert.equal(sentry.isRecoveringChunkEvent({ ...chunkEvent, tags: { self_heal_reload_failed: "true" } }, t0, t0 + 500), false, "the late re-report is never held again");
});
test("A5: beforeSendEvent drops the event right after decideUpdateReload says reload; reports it otherwise", async () => {
  const sentry = await import("../src/shared/sentry.js");
  const rep = await import("../src/utils/selfHealReport.js");
  rep.markChunkReloadScheduled(0);
  assert.ok(sentry.beforeSendEvent(structuredClone(chunkEvent), {}), "no reload scheduled: sent");
  rep.markChunkReloadScheduled(Date.now());
  assert.equal(sentry.beforeSendEvent(structuredClone(chunkEvent), { originalException: new TypeError("Failed to fetch dynamically imported module") }), null, "reload scheduled: held");
  assert.ok(sentry.beforeSendEvent(structuredClone(otherEvent), {}), "a real bug is sent even then");
  rep.markChunkReloadScheduled(0);
  const H = read("src/utils/selfHeal.js");
  assert.match(H, /markUpdateReload\(st, why\);\n  try \{ markChunkReloadScheduled\(now\); \} catch/, "marked exactly where the reload is decided");
  assert.match(read("src/shared/sentry.js"), /sdk\.captureException\(err, \{ tags: \{ self_heal_reload_failed: "true" \} \}\)/, "reported if the reload did not happen");
});

// ── A6: BOM card ⋮ was 28 × 28 px ───────────────────────────────────────────────
test("A6: BOM card ⋮ is 40 × 40 on a laptop and 44 × 44 at phone width (no !important added)", () => {
  assert.match(read("src/modules/outward/OutwardPage.jsx"), /className="bom-kebab w-10 h-10 rounded-lg/);
  const css = read("src/modules/outward/outward.css");
  assert.match(css, /@media \(max-width: 767\.98px\) \{\s*button\.bom-kebab \{ width: 44px; height: 44px; \}/);
});

// ── A7: window.confirm / alert on phones ────────────────────────────────────────
const A7_FILES = [
  "src/modules/order-pipeline/POSettings.jsx", "src/modules/settings/ChecklistAdminPanel.jsx",
  "src/modules/settings/EmployeeMembersPanel.jsx", "src/modules/item-master/InventoryPage.jsx",
  "src/modules/users-roles/RoleManagementPage.jsx", "src/modules/inward/InwardPage.jsx",
  "src/modules/reports/ReportCenterPage.jsx",
];
test("A7: no window.confirm / alert left in the listed files", () => {
  for (const f of A7_FILES) assert.doesNotMatch(code(read(f)), /window\.(confirm|alert)\(|(^|[^.\w])(confirm|alert)\(\s*[`"']/m, f);
});
test("A7: the three confirms use the in-app ConfirmDialog with the SAME text and SAME handler", () => {
  const D = read("src/shared/ui/ConfirmDialog.jsx");
  assert.match(D, /role="alertdialog" aria-modal="true"/);
  assert.ok(D.indexOf("data-confirm-cancel") < D.indexOf("data-confirm-ok"), "Cancel first → it gets the focus");
  assert.match(D, /e\.key === "Escape"/);
  assert.match(D, /min-h-\[44px\]/);
  const PO = read("src/modules/order-pipeline/POSettings.jsx");
  assert.match(PO, /if \(po\.companies\.length <= 1\) return;\n    setConfirmAsk\(\{ title: `Delete "\$\{active\.name \|\| "this company"\}"\?`, message: "This cannot be undone\.", confirmLabel: "Delete company", run: \(\) => \{\n      const companies = po\.companies\.filter/);
  assert.match(PO, /<ConfirmDialog ask=\{confirmAsk\}/);
  const CL = read("src/modules/settings/ChecklistAdminPanel.jsx");
  assert.match(CL, /Switch off checklist "\$\{t\.name\}"\?`, message: "Are you sure\? It is kept, not deleted[^"]*", confirmLabel: "Switch off checklist", run: async \(\) => \{\n      const res = await onUpdate\?\.\(t\.id, \{ active: false, name: t\.name \}\);/);
  assert.match(CL, /Restore checklist '\$\{t\.name\}'\?`, message: "It is switched on again with the same items\.", confirmLabel: "Restore checklist", danger: false, run: async \(\) => \{\n      const res = await onUpdate\?\.\(t\.id, \{ active: true, name: t\.name \}\);/);
  const EM = read("src/modules/settings/EmployeeMembersPanel.jsx");
  assert.match(EM, /if \(busy\) return;\n    const who[^\n]*\n    setConfirmAsk\(\{[^\n]*confirmLabel: "Remove employee", run: async \(\) => \{\n      await commit\(members\.filter\(\(m\) => m\.id !== id\)\);/);
});
test("A7: the alerts became toasts with the same words", () => {
  const INV = read("src/modules/item-master/InventoryPage.jsx");
  for (const w of ["save the new item", "archive this item", "save the item changes"]) assert.match(INV, new RegExp(`appToast\\.error\\(failMessage\\("${w}", res\\?\\.error\\)\\)`));
  assert.match(INV, /appToast\.info\("Nothing to export for current filters\."\)/);
  assert.match(read("src/modules/inward/InwardPage.jsx"), /appToast\.info\("No inward entries to export yet\."\)/);
  assert.match(read("src/modules/reports/ReportCenterPage.jsx"), /toast\.info\("Nothing to export for current filters\."\)/);
  const R = read("src/modules/users-roles/RoleManagementPage.jsx");
  assert.match(R, /toast\.error\(failMessage\("delete this role", res\?\.error\)\)/);
  assert.match(R, /toast\.error\(`Reset partially failed for \$\{failures\.length\} role\(s\)`/);
  assert.match(read("src/modules/order-pipeline/POSettings.jsx"), /toast\.error\("Please use an image under 600 KB\."\)/);
});

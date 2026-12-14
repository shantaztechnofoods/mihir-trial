// Machine Tracker Settings + Edit BOM organised into sections (2026-11-03); real tabs (2026-12-14 17:47).
// Layout only: checks the new headings exist and the key controls are still
// reachable at desktop and phone width. LOCAL TEST DATA ONLY.
import fs from "fs";
import { launch, loginAdmin, gotoMachineTracker, makeOk } from "./lib/helpers.mjs";
const src = fs.readFileSync(new URL("./go-live-workflows.mjs", import.meta.url), "utf8");
const m = src.match(/const seed = \(\) => \{[\s\S]*?\n\};\n/);
// 2026-12-14: the shared seed has ONE BOM (M-10), so "Linked machines" had no other BOM to list
// ("No other BOM matches." — correct product behaviour). Add a second BOM (R-10) for this test only.
const seedOne = m[0].replace("const seed = ", "").replace(/;\s*$/, "");
const seed = eval("(() => { (" + seedOne + ")(); const d = JSON.parse(localStorage.getItem(\"erp_bomdefs\") || \"{}\"); "
  + "d[\"R-10\"] = { label: \"Roti Machine 10\", rackCapacity: 2, items: [{ code: \"N-1\", qty: 1 }] }; localStorage.setItem(\"erp_bomdefs\", JSON.stringify(d)); })");
const { ok, done } = makeOk();
const { b, p, errs } = await launch(seed);
await loginAdmin(p); await gotoMachineTracker(p);

// ── Machine Tracker → ⚙️ Settings ──────────────────────────────────────────
await p.locator("button[data-mt-settings]", { hasText: /^Settings$/ }).first().click(); await p.waitForTimeout(800);
const groups = await p.locator("[data-org-group] .org-group-title").allInnerTexts();
ok("settings groups in order", JSON.stringify(groups) === JSON.stringify(["Deadlines & HOLD rules", "Employees per department", "Department heads", "Working calendar", "Advanced"]), JSON.stringify(groups));
ok("every group has a one-line helper", await p.locator("[data-org-group] .org-group-hint").count() === 5);
ok("deadline inputs reachable (4 depts x 3 + timeout 2)", await p.locator('[data-org-group="deadlines"] input[type=number]:visible').count() === 14);
ok("weekly-off Tue button and + Add holiday visible", await p.getByRole("button", { name: "Tue" }).isVisible() && await p.getByRole("button", { name: "+ Add holiday" }).isVisible());
ok("Department Employees rows present", await p.locator('[data-org-group="employees"]').getByText("Department Employees").count() === 1);
const adv = p.locator('[data-org-group="advanced"]');
ok("Advanced starts closed", (await adv.getAttribute("data-open")) === "0" && !(await adv.getByText("Require password re-entry at Accept Machine").isVisible()));
await adv.locator(".org-group-head").click(); await p.waitForTimeout(200);
ok("Advanced opens and shows Transfer rules", await adv.getByText("Require password re-entry at Accept Machine").isVisible());
const hb = await p.locator('[data-org-group="deadlines"] .org-group-head').boundingBox();
ok("group headers are >= 44px", hb && hb.height >= 44, JSON.stringify(hb));
ok("Department Checklists and Employees tabs still there", await p.getByRole("button", { name: /Department Checklists/ }).count() === 1 && await p.getByRole("button", { name: /Employees/ }).count() >= 1);
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
ok("settings: no sideways scroll at 390px", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
const ib = await p.locator('[data-org-group="deadlines"] .org-dur-row input').first().boundingBox();
ok("settings: day input >= 44px tall on phone", ib && ib.height >= 44, JSON.stringify(ib));
await p.setViewportSize({ width: 1200, height: 1000 }); await p.waitForTimeout(300);

// ── Outward → BOM ⋮ → Edit BOM → ✏️ Edit BOM ───────────────────────────────
await p.locator("button, a").filter({ hasText: /^Outward/ }).first().click(); await p.waitForTimeout(1000);
await p.locator('button[title="BOM actions"]').first().click(); await p.waitForTimeout(200);
await p.getByRole("menu").getByText("Edit BOM").click(); await p.waitForTimeout(800);
await p.getByRole("button", { name: /Edit BOM/ }).first().click(); await p.waitForTimeout(500);
const steps = await p.locator("[data-org-step] .org-step-title").allTextContents();
// 2026-12-14 (owner 14:04 / 14:07): + 6 Trial report and 7 Linked machines.
ok("BOM edit steps 1-7 in order", JSON.stringify(steps) === JSON.stringify(["Details", "Parts", "Time per department", "Checklists", "Machine photo", "Trial report", "Linked machines"]), JSON.stringify(steps));
ok("step headings carry numbers 1-7", JSON.stringify(await p.locator("[data-org-step] .org-step-num").allTextContents()) === JSON.stringify(["1","2","3","4","5","6","7"]));
const tabNames = () => p.locator("[data-bom-edit-tab]").evaluateAll((els) => els.map((e) => e.lastChild.textContent));
ok("tab bar lists the 7 sections", JSON.stringify(await tabNames()) === JSON.stringify(["Details", "Parts", "Department times", "Checklists", "Photo", "Trial report", "Linked machines"]));
// 2026-12-14 17:47 (owner): REAL tabs — a tab shows ONLY its own section.
const tab = async (id) => { await p.locator(`[data-bom-edit-tab="${id}"]`).click(); await p.waitForTimeout(200); };
const shown = () => p.locator("[data-org-step]").evaluateAll((els) => els.filter((e) => e.offsetParent !== null).map((e) => e.getAttribute("data-org-step")));
ok("tablist roles: tablist + 7 tabs, Details selected first", await p.locator('[role="tablist"][data-bom-edit-tabs] [role="tab"]').count() === 7 && (await p.locator('[data-bom-edit-tab="details"]').getAttribute("aria-selected")) === "true");
ok("first open shows ONLY Details", JSON.stringify(await shown()) === JSON.stringify(["details"]), JSON.stringify(await shown()));
for (const id of ["parts", "time", "checklists", "photo", "trial", "links", "details"]) {
  await tab(id);
  ok(`tab ${id}: only its own section is shown, tab selected`, JSON.stringify(await shown()) === JSON.stringify([id]) && (await p.locator(`[data-bom-edit-tab="${id}"]`).getAttribute("aria-selected")) === "true", JSON.stringify(await shown()));
}
await p.locator('[data-bom-edit-tab="details"]').focus(); await p.keyboard.press("ArrowRight"); await p.waitForTimeout(150);
ok("keyboard: → moves to Parts and focuses it", JSON.stringify(await shown()) === JSON.stringify(["parts"]) && await p.evaluate(() => document.activeElement?.getAttribute("data-bom-edit-tab")) === "parts");
await p.keyboard.press("End"); await p.waitForTimeout(150);
ok("keyboard: End opens Linked machines", JSON.stringify(await shown()) === JSON.stringify(["links"]));
await tab("details");
ok("Details holds BOM key + model name", await p.locator('[data-org-step="details"] input:visible').count() >= 2);
await tab("parts");
ok("Parts holds Add + Paste from Excel + Critical Items", await p.locator('[data-org-step="parts"]').getByRole("button", { name: "Add", exact: true }).isVisible()
   && await p.locator('[data-org-step="parts"]').getByRole("button", { name: "Paste from Excel" }).isVisible() && await p.locator('[data-org-step="parts"]').getByText("Critical Items").count() >= 1);
await tab("time");
ok("Time step has days + hours for 4 departments", await p.locator('[data-org-step="time"] input[type=number]:visible').count() === 8);
await tab("photo");
ok("Machine photo field in step 5", await p.locator('[data-org-step="photo"] [data-bom-photo-field]').isVisible());
await tab("links");
ok("Linked machines step lists other BOMs with Save links", await p.locator('[data-org-step="links"] [data-btl-bom="R-10"]').isVisible() && await p.getByRole("button", { name: "Save links" }).isVisible());
// Trial report: switches, Customise fields, tap-to-rename, + Add field, live preview, Reset to full form.
await tab("trial");
const tr = p.locator('[data-org-step="trial"]');
ok("Trial report step holds the form dropdown + builder + preview + Save trial report", await tr.locator("#bom-trial-cert-form").isVisible()
   && await tr.locator("[data-bom-trial-report]").count() === 1 && await tr.locator("[data-bte-preview]").isVisible() && await p.getByRole("button", { name: "Save trial report" }).first().isVisible());
ok("one ON/OFF switch per section (5 + Sign-off always on)", await tr.locator('input[role="switch"]').count() === 5 && await tr.getByText("Always on").count() === 1);
ok("field rows hidden until Customise fields", await tr.locator("[data-bte-field]").count() === 0);
ok("preview shows Bhakhri Mode", await tr.locator('[data-btp-section="bhakhri"]').count() === 1);
await tr.locator('[data-bte-section="bhakhri"] .bte-switch').click(); await p.waitForTimeout(150);
ok("switch OFF: Bhakhri leaves the preview, listed as Hidden, Unsaved changes", await tr.locator('[data-btp-section="bhakhri"]').count() === 0
   && (await tr.locator("[data-btp-hidden]").innerText()).includes("Bhakhri Mode") && await tr.getByText("Unsaved changes").count() === 1);
await tr.locator('[data-bte-customise="checks"]').click(); await p.waitForTimeout(150);
ok("Customise fields opens the Check Points rows", await tr.locator('[data-bte-field^="checks."]').count() === 16);
const scroller = p.locator(".org-bom-edit").locator("xpath=ancestor::div[contains(@class,'overflow-y-auto')][1]");
const scrolled = await scroller.evaluate((el) => { el.scrollTop = el.scrollHeight; return el.scrollTop; }); await p.waitForTimeout(200);
const tbx = await p.locator("[data-bom-edit-tabs]").boundingBox(); const scx = await scroller.boundingBox();
ok("tab bar stays on top after scrolling to the end of a long tab", scrolled > 300 && tbx && scx && tbx.y >= scx.y - 1 && tbx.y < scx.y + 20, JSON.stringify([scrolled, tbx, scx]));
await scroller.evaluate((el) => { el.scrollTop = 0; }); await p.waitForTimeout(100);
await tr.locator('[data-bte-field="checks.dbHeight"] [data-bte-rename]').click();
await tr.locator('[data-bte-field="checks.dbHeight"] input.bte-lbl').fill("Die Board Height"); await p.keyboard.press("Enter"); await p.waitForTimeout(150);
ok("tap a label to rename: preview shows the new name", (await tr.locator('[data-btp-field="checks.dbHeight"]').innerText()).includes("Die Board Height"));
await tr.locator('[data-bte-section="electrical"] [data-bte-add-open]').click();
await tr.locator('[data-bte-section="electrical"] input[aria-label="New field name"]').fill("Earth leakage");
await tr.locator('[data-bte-section="electrical"] [data-bte-add-btn]').click(); await p.waitForTimeout(150);
ok("+ Add field: tiny form adds a custom field, preview shows it", (await tr.locator('[data-btp-section="electrical"]').innerText()).includes("Earth leakage"));
await tr.locator("[data-bte-reset]").click(); await p.waitForTimeout(150);
ok("Reset to full form brings Bhakhri back and drops the custom field", await tr.locator('[data-btp-section="bhakhri"]').count() === 1 && !(await tr.locator('[data-btp-section="electrical"]').innerText()).includes("Earth leakage"));
const sbd = await p.getByRole("button", { name: /Save BOM/ }).boundingBox();
ok("Save BOM is right-sized on desktop (44-56px tall, not full width)", sbd && sbd.height >= 44 && sbd.height <= 56 && sbd.width < 400, JSON.stringify(sbd));
ok("one Save BOM + Discard Changes", await p.getByRole("button", { name: /Save BOM/ }).count() === 1 && await p.getByRole("button", { name: "Discard Changes" }).count() === 1);
// The tab is remembered while the drawer is open (leave edit mode and come back).
await tab("photo");
await p.getByRole("button", { name: "Discard Changes" }).click(); await p.waitForTimeout(300);
await p.getByRole("button", { name: /Edit BOM/ }).first().click(); await p.waitForTimeout(400);
ok("tab remembered while the drawer is open (Photo)", JSON.stringify(await shown()) === JSON.stringify(["photo"]));
// Checklists tab
await tab("checklists");
const glance = p.locator("[data-org-checklist-glance] button");
ok("checklist glance shows 4 departments", await glance.count() === 4);
// Checklist editor: Enter adds the next step, buttons are big, Must do visible.
await glance.first().click(); await p.waitForTimeout(300);
await p.locator('[data-cl-dept="Assembly"] button').first().click(); await p.waitForTimeout(300);
const in0 = p.locator("[data-cl-step-input]").first(); await in0.fill("Check bolts"); await in0.press("Enter"); await p.waitForTimeout(200);
ok("Enter adds a new step and focuses it", await p.locator("[data-cl-step-input]").count() === 2 && await p.evaluate(() => document.activeElement?.getAttribute("data-cl-step-input")) === "1");
ok("Must do toggle visible on each step", await p.locator("[data-cl-step-row]").getByText("Must do").count() === 2);
const rb = await p.getByRole("button", { name: "Remove step" }).first().boundingBox();
ok("move / remove buttons >= 44px", rb && rb.width >= 44 && rb.height >= 44, JSON.stringify(rb));
await p.keyboard.type("Oil level");
await p.getByRole("button", { name: /Save Checklist/ }).click(); await p.waitForTimeout(500);
ok("saved checklist shows ✓ for Assembly at a glance", (await p.locator('[data-org-checklist-glance] button[data-dept="Assembly"]').getAttribute("data-has-checklist")) === "1");
await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
ok("phone: tab bar scrolls sideways inside itself", await p.locator("[data-bom-edit-tabs]").evaluate((n) => n.scrollWidth > n.clientWidth));
await tab("links");
const lb = await p.locator('[data-bom-edit-tab="links"]').boundingBox();
ok("phone: the chosen last tab is scrolled into view, 44px tall", lb && lb.x >= 0 && lb.x + lb.width <= 390 + 1 && lb.height >= 44, JSON.stringify(lb));
ok("phone: only Linked machines shown", JSON.stringify(await shown()) === JSON.stringify(["links"]));
await tab("trial");
const pv = await p.locator("[data-bte-preview]").boundingBox(); const fb = await p.locator('[data-bte-section="details"]').boundingBox();
ok("phone: certificate preview sits ABOVE the switches", pv && fb && pv.y < fb.y, JSON.stringify([pv, fb]));
ok("BOM edit: no sideways scroll at 390px", await p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
const sb = await p.getByRole("button", { name: /Save BOM/ }).boundingBox();
ok("BOM edit: Save BOM 44-56px tall and not full width on phone", sb && sb.height >= 44 && sb.height <= 56 && sb.width < 390 - 32, JSON.stringify(sb));
ok("no page errors", errs.length === 0, errs.join(" | "));
await done(b);

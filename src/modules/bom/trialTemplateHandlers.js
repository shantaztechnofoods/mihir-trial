// src/modules/bom/trialTemplateHandlers.js — 2026-12-14 (owner 14:04 / 14:07 IST: "कस्टमाइज मैं अपने
// BOM से ही कर सकूँ ट्रायल रिपोर्ट"). BOM edit → "Trial report" and "Linked machines".
// handleSaveBomTrialTemplate(key, template) — the template goes to key AND every BOM of its Trial
//   link group (one shared template: editing it in M-10 or R-10 edits the same thing).
// handleSetBomTrialLinks(key, partnerKeys) — key's link group becomes {key} + partners (max 3);
//   every member gets key's template; BOMs left alone are unlinked.
// Supabase: bom_save_trial_template / bom_set_trial_links (migration 105) are the authority and
// write the audit row (bom_trial_template_updated / bom_link_updated) in the same transaction.
// Local mode: the app's bomDefs copy changes and the audit row is written here.
// Permission: outward.editBOM (Admin / Super Admin by default), same as the rest of BOM edit.
import { isSupabaseEnabled } from "../../config/env.js";
import { saveBomTrialTemplate, setBomTrialLinks } from "../../stores/bomsStore.js";
import { isDefaultTrialTemplate, normalizeTrialTemplate, ttApplyLinks, ttApplyTemplate, ttLinkGroupKeys, ttLinkProblem } from "../../utils/trialTemplate.js";

const newLocalLinkId = () => `tl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

export function createBomTrialTemplateHandlers(shell) {
  const { bomDefs, setBomDefs, logAudit, canDo } = shell;
  const allowed = () => typeof canDo === "function" && !!canDo("outward", "editBOM");

  const handleSaveBomTrialTemplate = async (key, template) => {
    if (!allowed()) return { success: false, error: "Only an admin with BOM edit permission can change the trial report." };
    if (!bomDefs || !bomDefs[key]) return { success: false, error: "BOM not found" };
    const stored = isDefaultTrialTemplate(template) ? null : normalizeTrialTemplate(template);
    const keys = ttLinkGroupKeys(bomDefs, key);
    if (isSupabaseEnabled()) {
      const r = await saveBomTrialTemplate(key, stored);
      if (!r.success) return { success: false, error: r.error || "Could not save the trial report" };
    }
    setBomDefs((prev) => ttApplyTemplate(prev, key, stored));
    if (!isSupabaseEnabled()) {
      logAudit({
        type: "bom_trial_template_updated", module: "BOM",
        action: `Trial report template updated: ${keys.join(" + ")}${stored ? "" : " (full standard form)"}`,
        ref: key, newValue: { custom: !!stored }, details: { keys, default: !stored },
      });
    }
    return { success: true, keys };
  };

  const handleSetBomTrialLinks = async (key, partners) => {
    if (!allowed()) return { success: false, error: "Only an admin with BOM edit permission can link BOMs." };
    if (!bomDefs || !bomDefs[key]) return { success: false, error: "BOM not found" };
    const list = [...new Set((partners || []).filter(Boolean))];
    const problem = ttLinkProblem(key, list);
    if (problem) return { success: false, error: problem };
    for (const k of list) if (!bomDefs[k] || bomDefs[k].retiredAt) return { success: false, error: `BOM ${k} was not found or is archived.` };
    let gid = list.length ? (bomDefs[key].trialLinkGroup || newLocalLinkId()) : null;
    if (isSupabaseEnabled()) {
      const r = await setBomTrialLinks(key, list);
      if (!r.success) return { success: false, error: r.error || "Could not save the links" };
      gid = r.linkGroup || null;
    }
    setBomDefs((prev) => ttApplyLinks(prev, key, list, gid));
    if (!isSupabaseEnabled()) {
      logAudit({
        type: "bom_link_updated", module: "BOM",
        action: list.length ? `BOMs linked for Trial: ${[key, ...list.slice().sort()].join(" + ")}` : `Trial link removed: ${key}`,
        ref: key, oldValue: { linkGroup: bomDefs[key].trialLinkGroup || null }, newValue: { linkGroup: gid, keys: [key, ...list] },
        details: { partners: list, templateShared: !!gid },
      });
    }
    return { success: true, linkGroup: gid };
  };

  return { handleSaveBomTrialTemplate, handleSetBomTrialLinks };
}

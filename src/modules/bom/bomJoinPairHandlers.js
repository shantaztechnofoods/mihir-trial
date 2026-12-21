// src/modules/bom/bomJoinPairHandlers.js — 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST):
// "बाद में जाके एक ही मशीन बनते, TM और TR". BOM Create / Edit → "Always joins with BOM".
// handleSetBomJoinPair(key, partner, { afterCreate }) — key and partner get the same pair id (mirrored on
//   both BOMs); "" removes the pairing. Old pairs of both BOMs are dissolved.
// Local write first (the app's bomDefs copy, persisted to localStorage by the app), then the Supabase
// mirror bom_set_join_pair (migration 115; it writes the audit row bom_join_pair_updated in the same
// transaction). If the database refuses, the local change is put back and the error is returned.
// A BOM just created is inserted fire-and-forget, so afterCreate retries "BOM not found" a few times.
// Permission: outward.editBOM (Admin / Super Admin by default), same as the rest of BOM edit.
import { isSupabaseEnabled } from "../../config/env.js";
import { setBomJoinPair } from "../../stores/machineJoinStore.js";
import { applyBomJoinPair, bomJoinPairProblem, bomJoinPartnerKey } from "../../utils/bomJoinPair.js";

const newLocalPairId = () => `bp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function createBomJoinPairHandlers(shell) {
  const { bomDefs, setBomDefs, logAudit, canDo } = shell;
  const allowed = () => typeof canDo === "function" && !!canDo("outward", "editBOM");

  const handleSetBomJoinPair = async (key, partner, { afterCreate = false } = {}) => {
    if (!allowed()) return { success: false, error: "Only an admin with BOM edit permission can pair BOMs." };
    const p = String(partner || "").trim();
    const defs = bomDefs || {};
    if (!afterCreate || defs[key]) {
      const problem = bomJoinPairProblem(defs, key, p);
      if (problem) return { success: false, error: problem };
    }
    const before = defs[key] ? bomJoinPartnerKey(defs, key) : "";
    const touched = [key, p, before, p ? bomJoinPartnerKey(defs, p) : ""].filter(Boolean);
    const snapshot = Object.fromEntries(touched.map((k) => [k, defs[k] ? defs[k].joinPairGroup || null : null]));
    let gid = p ? newLocalPairId() : null;
    setBomDefs((prev) => applyBomJoinPair(prev, key, p, gid));   // local write first
    if (isSupabaseEnabled()) {
      let r = await setBomJoinPair(key, p);
      for (let i = 0; afterCreate && !r.success && /not found/i.test(r.error || "") && i < 4; i++) { await wait(900); r = await setBomJoinPair(key, p); }
      if (!r.success) {
        setBomDefs((prev) => {   // put the old pairing back
          const next = { ...prev };
          for (const [k, g] of Object.entries(snapshot)) if (next[k]) next[k] = { ...next[k], joinPairGroup: g };
          return next;
        });
        return { success: false, error: r.error || "Could not save the pairing", code: r.code };
      }
      const dbGid = r.pairGroup || null;
      if (dbGid !== gid) { const g0 = gid; setBomDefs((prev) => { const next = { ...prev }; for (const k of [key, p]) if (k && next[k] && next[k].joinPairGroup === g0) next[k] = { ...next[k], joinPairGroup: dbGid }; return next; }); gid = dbGid; }
    } else {
      logAudit({
        type: "bom_join_pair_updated", module: "BOM",
        action: p ? `BOMs always join: ${key} + ${p}` : `BOM join pairing removed: ${key}${before ? ` (was with ${before})` : ""}`,
        ref: key, oldValue: { partner: before || null }, newValue: { partner: p || null, pairGroup: gid },
        details: { key, partner: p || null, previousPartner: before || null },
      });
    }
    return { success: true, pairGroup: gid, partner: p || null };
  };

  return { handleSetBomJoinPair };
}

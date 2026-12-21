// src/utils/bomJoinPair.js — 2026-12-21 (owner 2026-12-18 19:08 + 2026-12-21 11:38 IST):
// "बाद में जाके एक ही मशीन बनते, TM और TR" — two BOMs (TM15 + TR15) that always become ONE machine.
// BOM edit → "Always joins with BOM": the two BOMs carry the SAME pair id (bom_definitions.join_pair_group,
// migration 115), so the pairing is mirrored on both sides by construction and survives a BOM rename.
// Machines of a paired BOM with the same serial are joined automatically (machineJoinRules.js).
// Pure helpers only (no React, no store) — tests/mtBomJoin115.test.mjs.

/** The BOM that `key` always joins with (same join pair id, not archived), or "" when unpaired. */
export function bomJoinPartnerKey(bomDefs, key) {
  const defs = bomDefs || {};
  const me = key ? defs[key] : null;
  const gid = me && typeof me.joinPairGroup === "string" ? me.joinPairGroup : "";
  if (!gid) return "";
  const other = Object.keys(defs).find((k) => k !== key && defs[k] && defs[k].joinPairGroup === gid && !defs[k].retiredAt);
  return other || "";
}

/** Is this BOM paired ("Always joins with" set and the partner still exists)? */
export const isPairedBom = (bomDefs, key) => !!bomJoinPartnerKey(bomDefs, key);

/** BOMs that may be picked in "Always joins with BOM": every other BOM that is not archived. */
export function bomJoinPairOptions(bomDefs, key) {
  const defs = bomDefs || {};
  return Object.keys(defs).filter((k) => k !== key && defs[k] && !defs[k].retiredAt).sort();
}

/** Text of a problem with the picked pair, or "" when it is fine. `partner` "" = remove the pairing. */
export function bomJoinPairProblem(bomDefs, key, partner) {
  const defs = bomDefs || {};
  if (!key || !defs[key]) return "BOM not found.";
  if (!partner) return "";
  if (partner === key) return "A BOM cannot join with itself.";
  if (!defs[partner] || defs[partner].retiredAt) return `BOM ${partner} was not found or is archived.`;
  return "";
}

/**
 * bomDefs after `key` is paired with `partner` under pair id `gid` (partner "" / gid null = unpair).
 * Both BOMs leave their old pairs first; an old partner left alone is unpaired too (same as the
 * database function bom_set_join_pair). Returns a new object; the input is not changed.
 */
export function applyBomJoinPair(bomDefs, key, partner, gid) {
  const next = { ...(bomDefs || {}) };
  const old = new Set([next[key] && next[key].joinPairGroup, partner && next[partner] && next[partner].joinPairGroup].filter(Boolean));
  for (const k of Object.keys(next)) {
    if (next[k] && old.has(next[k].joinPairGroup)) next[k] = { ...next[k], joinPairGroup: null };
  }
  if (partner && gid) {
    if (next[key]) next[key] = { ...next[key], joinPairGroup: gid };
    if (next[partner]) next[partner] = { ...next[partner], joinPairGroup: gid };
  }
  return next;
}

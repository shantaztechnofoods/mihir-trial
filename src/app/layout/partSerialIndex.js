// src/app/layout/partSerialIndex.js — 2026-12-10 (owner 17:46 IST: "5 नंबर वाला भी सही है ...
// वो भी कर सकते हो"). Find a machine by a critical part's serial (motor, PLC, controller,
// AC drive …) from the global search. Admin only (see GlobalSearch.jsx).
//
// Pure and read-only. The rows come from rptCriticalItems (modules/reports) — the same
// reader the machine report and the rack's Critical Serials view use — so a serial is
// found exactly where the report shows it: BOM Outward criticalInput serials, parts given
// later from Pending Stock (audit rows), and critical parts received on a pending job
// (receipts[].verification.serials + partSerialNo). No database call, no state change.
import { rptCriticalItems } from "../../modules/reports/index.js";

// Matching ignores letter case, spaces and dashes: "km3 240917" finds "KM3-240917".
export const normSerial = (s) => String(s == null ? "" : s).toLowerCase().replace(/[\s\-‐-―−]+/g, "");

// The reader's "via" words → a short source key + the words shown in search.
const SOURCE = [
  [/^Issued with BOM/i, "bom", "Issued with BOM"],
  [/Pending Stock/i, "pending_stock", "Given later from Pending Stock"],
  [/^Received on a pending job/i, "pending_job", "Received on a pending job"],
  [/pending job/i, "pending_job", "Pending job"],
];
const sourceOf = (via) => {
  const hit = SOURCE.find(([re]) => re.test(String(via || "")));
  return hit ? { source: hit[1], sourceLabel: hit[2] } : { source: "other", sourceLabel: String(via || "Recorded") };
};

const push = (map, k, v) => { if (k == null || k === "") return; const key = String(k); const a = map.get(key); if (a) a.push(v); else map.set(key, [v]); };

// Every critical-part serial of every machine →
//   { serial, key, itemCode, itemName, machineId, machineSerial, bomKey, bomLabel, stage,
//     status, source, sourceLabel, date, by }
// One entry per (machine, part, serial): the same serial written twice for one part of
// one machine (e.g. partSerialNo repeated in its receipt) is listed once. The same serial
// on two different machines stays two entries, so a double use is visible.
export function buildPartSerialIndex({ machineLog = [], outwardLog = [], auditLog = [], items = {}, pendingItems = [], allUsers = [] } = {}) {
  const machines = (Array.isArray(machineLog) ? machineLog : []).filter(Boolean);
  if (!machines.length) return [];
  // Bucket the records per machine first so each reader call sees only its own
  // rows (same result as passing the full lists; O(records) instead of O(machines × records)).
  const outById = new Map(), outByRefSn = new Map();
  for (const e of outwardLog || []) { if (!e) continue; push(outById, e.id, e); if (e.serialNo) push(outByRefSn, `${e.ref}\u0000${e.serialNo}`, e); }
  const auditBySn = new Map();
  for (const a of auditLog || []) { if (a && (a.type === "pending_fulfilled" || a.type === "outward_bom") && a.serialNo) push(auditBySn, a.serialNo, a); }
  const pendByMachine = new Map();
  for (const p of pendingItems || []) if (p) push(pendByMachine, p.machineId, p);

  const out = [];
  const seen = new Set();
  for (const m of machines) {
    const sn = String(m.serialNo || "");
    const outRows = [...new Set([...(m.issueId != null ? outById.get(String(m.issueId)) || [] : []), ...(sn ? outByRefSn.get(`${m.bomKey}\u0000${sn}`) || [] : [])])];
    const rows = rptCriticalItems({ machine: m, outwardLog: outRows, auditLog: sn ? auditBySn.get(sn) || [] : [], items, pendingItems: pendByMachine.get(String(m.id)) || [], allUsers });
    for (const r of rows) {
      const { source, sourceLabel } = sourceOf(r.via);
      for (const s of r.serials || []) {
        const serial = String(s).trim();
        const key = normSerial(serial);
        if (!key) continue;
        const dedupe = `${m.id}\u0000${r.code}\u0000${key}`;
        if (seen.has(dedupe)) continue;
        seen.add(dedupe);
        out.push({ serial, key, itemCode: r.code || "", itemName: r.name || r.code || "Part",
          machineId: m.id, machineSerial: sn, bomKey: m.bomKey || "", bomLabel: m.bomLabel || "",
          stage: m.stage || m.currentDepartment || "", status: m.status || "",
          source, sourceLabel, date: r.when || "", by: r.by || "" });
      }
    }
  }
  return out;
}

// Prefix match on the normalised serial (case, spaces and dashes ignored); needs 2+
// letters or digits. Exact matches first, then by serial, then machine serial.
export function searchPartSerials(index = [], q = "") {
  const t = normSerial(q);
  if (t.length < 2) return [];
  return (index || []).filter((e) => e && e.key.startsWith(t))
    .sort((a, b) => (a.key === t ? 0 : 1) - (b.key === t ? 0 : 1) || a.key.localeCompare(b.key) || a.machineSerial.localeCompare(b.machineSerial));
}

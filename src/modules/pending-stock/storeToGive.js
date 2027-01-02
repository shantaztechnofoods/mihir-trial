// src/modules/pending-stock/storeToGive.js — the store's "To give" list (owner 2026-12-31 10:16: "इफ कोई मशीन में
// उसको बात देना बाकी है तो उसको शो होना चाहिए" — if the store still owes something to a machine, show it).
//
// READ-ONLY and pure: every open part owed by Stores on a machine (the jobs BOM Outward raises for parts not
// issued, owner rule 7), oldest first, with whether the store can give it now. Same rows and the same
// oldest-first stock share as partsArrivedForIssue: a part is "ready" only when stock covers the FULL owed
// qty after every older job for the same item; a younger job never jumps the queue. Nothing is issued here:
// the screen offers the EXISTING Issue now (handleIssuePendingPart, gate canDo("outward","bom")).
import { isIssuableOwedJob } from "./partsArrivedIssue.js";

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const time = (v) => { const x = v ? new Date(v).getTime() : NaN; return Number.isFinite(x) ? x : Number.MAX_SAFE_INTEGER; };
const sameId = (a, b) => a != null && b != null && String(a) === String(b);
const holdingDept = (m) => { const d = (m && (m.currentDepartment || m.stage)) || ""; return d === "BOM Issued" ? "Assembly" : d; };

function stockLookup(items) {
  const map = new Map();
  const cats = items && typeof items === "object" && !Array.isArray(items) ? items : {};
  for (const cat of Object.keys(cats)) {
    for (const i of Array.isArray(cats[cat]) ? cats[cat] : []) {
      if (i && i.code != null && !map.has(i.code)) map.set(i.code, i);
    }
  }
  return map;
}

// [{ key, jobId, job, machine, code, name, unit, qty, stock, ready, department }] oldest first.
export function storeToGiveList({ jobs = [], machines = [], items = {} } = {}) {
  const ms = Array.isArray(machines) ? machines : [];
  const inv = stockLookup(items);
  const owed = (Array.isArray(jobs) ? jobs : [])
    .filter(isIssuableOwedJob)
    .map((p) => ({ p, m: ms.find((x) => x && sameId(x.id, p.machineId)) || null }))
    .filter((x) => x.m)
    .sort((a, b) => time(a.p.raisedAt) - time(b.p.raisedAt) || String(a.p.id).localeCompare(String(b.p.id)));
  const left = new Map();
  return owed.map(({ p, m }) => {
    const it = inv.get(p.itemCode) || null;
    const qty = num(p.qty);
    const have = !it ? 0 : left.has(p.itemCode) ? left.get(p.itemCode) : num(it.stock);
    const ready = !!it && have >= qty;
    if (it) left.set(p.itemCode, ready ? have - qty : 0);
    return {
      key: `give-${p.id}`, jobId: p.id, job: p, machine: m, code: p.itemCode,
      name: p.itemName || (it && it.name) || p.itemCode, unit: (it && it.unit) || p.unit || "", qty,
      stock: it ? num(it.stock) : 0, ready, department: holdingDept(m),
    };
  });
}

// 2026-12-31 (bug hunt B): the empty line says "Nothing is owed to any machine" ONLY when no part is owed at all.
// When open owed-part jobs exist but none of their machines is in this screen's machine list (a machine not
// loaded or not visible to this login), it says so instead of claiming nothing is owed.
// fix/scout-bugs-0102 (scout B item 3): on Pending Stock the tiles below count the BOM shortfall rows
// ("Missing Items 1", "Issue All Available (1)"); "Nothing is owed to any machine" above them read as the
// opposite. With shortfallN > 0 the line points at those rows instead (same counts as the tiles).
export function toGiveEmptyText(jobs = [], rows = [], shortfallN = 0) {
  if (Array.isArray(rows) && rows.length > 0) return "";
  const owed = (Array.isArray(jobs) ? jobs : []).filter(isIssuableOwedJob).length;
  const short = Math.max(0, Math.floor(Number(shortfallN) || 0));
  if (owed === 0 && short > 0) return `No hand-over part to give. ${short} missing item${short === 1 ? " is" : "s are"} listed below.`;
  if (owed === 0) return "Nothing is owed to any machine. Parts not issued at BOM Outward show here.";
  return `${owed} part${owed === 1 ? " is" : "s are"} owed to machines not shown on this screen.`;
}

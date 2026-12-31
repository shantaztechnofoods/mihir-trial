// src/modules/pending-stock/partsArrivedIssue.js — "Parts arrived for machines — Issue now".
//
// 2026-12-16 (owner: "आपको जो भी करने जो एक्चुअल में जो नीड है वो कर ही दो आप"). Since 2026-12-07 a BOM part
// not issued at Outward becomes a job owed by Stores on that machine (owner rule 7), not a Pending
// Stock row, so Inward / PO receive never tell anyone when that part arrives. This file finds the
// owed-part jobs whose part is now in stock, so the people who can issue parts see them and can
// press the EXISTING "Issue now" (handleIssuePendingPart, gate canDo("outward","bom")).
//
// READ-ONLY and pure: no React, no DOM, no database, no writes. Nothing is ever issued by itself.
//
// A row is listed only when handleIssuePendingPart would accept it, using its own checks:
//   * job is open (status "open"), not received, nothing received yet (receivedQty 0);
//   * it is a part owed by Stores: source "not_issued", or the "Part not issued at BOM Outward"
//     description, or kind "owed" assigned to Stores;
//   * it has an item code and a qty > 0, and its machine is in the machine list;
//   * the item code is in the Item Master (first category that has it, exact code — as the handler)
//     and stock covers the FULL owed qty.
// One item owed to several machines: stock is shared out oldest job first, and a younger job never
// jumps the queue (same rule as the "Part arrived" bell in pending-jobs/partArrived.js).
// The existing "Part arrived — collect from Store" bell (part_arrived) is untouched; this one is for
// the issuer side and opens Pending Stock, a page the store keeper can open (rule 44: no Machine Tracker).
import { pendingItemIsOpen } from "../../stores/pendingItemsStore.js";

const NOT_ISSUED_RE = /^Part not issued at BOM Outward/;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const time = (v) => { const x = v ? new Date(v).getTime() : NaN; return Number.isFinite(x) ? x : Number.MAX_SAFE_INTEGER; };
const sameId = (a, b) => a != null && b != null && String(a) === String(b);

// A job owed by Stores for a part (the jobs Outward raises for parts not issued).
export function isStoresOwedPart(p) {
  if (!p || !String(p.itemCode || "").trim()) return false;
  if (p.source === "not_issued" || NOT_ISSUED_RE.test(String(p.description || ""))) return true;
  // 2026-12-31 (owner 17:23 "पतरा है नहीं, स्टोर के पास ही जाना चाहिए"): a Report Issue call (kind fault) assigned
  // to Stores with an Item Master code is a part owed by Stores too, so it shows in To give with Issue now.
  return (p.kind === "owed" || p.kind === "fault") && p.assignedDepartment === "Stores";
}

// 2026-12-31 — an open job assigned to Stores WITHOUT an item code (free text such as "sheet missing"): the
// store sees it in To give under "Part missing — no item code". Pure.
export function isStoresFreeTextJob(p) {
  return !!p && p.assignedDepartment === "Stores" && !String(p.itemCode || "").trim()
    && p.status === "open" && pendingItemIsOpen(p) && !p.receivedAt;
}

// Open, never received, has an item and a qty: what handleIssuePendingPart will try to issue.
export function isIssuableOwedJob(p) {
  return isStoresOwedPart(p) && p.status === "open" && pendingItemIsOpen(p)
    && !p.receivedAt && num(p.receivedQty) <= 0 && num(p.qty) > 0;
}

// The department holding a machine now (BOM Issued sits on the rack, Assembly's).
const holdingDept = (m) => { const d = (m && (m.currentDepartment || m.stage)) || ""; return d === "BOM Issued" ? "Assembly" : d; };

// Item Master lookup by exact code, first category that has it (same as handleIssuePendingPart).
function stockLookup(items) {
  const map = new Map();
  const cats = items && typeof items === "object" && !Array.isArray(items) ? items : {};
  for (const cat of Object.keys(cats)) {
    for (const i of Array.isArray(cats[cat]) ? cats[cat] : []) {
      if (i && i.code != null && !map.has(i.code)) map.set(i.code, { ...i, category: cat });
    }
  }
  return map;
}

// The list. Returns { rows, waiting }:
//   rows    — [{ key, jobId, job, machine, code, name, unit, qty, stock, category, department }] oldest first;
//   waiting — open owed-part jobs whose part is NOT covered by stock yet (for the empty state).
export function partsArrivedForIssue({ jobs = [], machines = [], items = {} } = {}) {
  const ms = Array.isArray(machines) ? machines : [];
  const inv = stockLookup(items);
  const owed = (Array.isArray(jobs) ? jobs : [])
    .filter(isIssuableOwedJob)
    .map((p) => ({ p, m: ms.find((x) => x && sameId(x.id, p.machineId)) || null }))
    .filter((x) => x.m)
    .sort((a, b) => time(a.p.raisedAt) - time(b.p.raisedAt) || String(a.p.id).localeCompare(String(b.p.id)));
  const left = new Map();
  const rows = [];
  let waiting = 0;
  for (const { p, m } of owed) {
    const it = inv.get(p.itemCode);
    const qty = num(p.qty);
    if (!it) { waiting++; continue; }
    const have = left.has(p.itemCode) ? left.get(p.itemCode) : num(it.stock);
    if (have >= qty) {
      rows.push({
        key: `issue-${p.id}`, jobId: p.id, job: p, machine: m, code: p.itemCode,
        name: p.itemName || it.name || p.itemCode, unit: it.unit || "", qty, stock: num(it.stock),
        category: it.category, department: holdingDept(m),
      });
      left.set(p.itemCode, have - qty);
    } else {
      waiting++;
      left.set(p.itemCode, 0);   // what is left stays for this older job; a younger one never jumps the queue
    }
  }
  return { rows, waiting };
}

// 2026-12-31 (bug hunt B): Pending Stock shows a Stores-owed part ONCE. The "To give" list (StoreToGive) is the
// single home for parts owed to machines, so Parts arrived leaves out every job To give already lists (its row,
// its "Issue now" and its waiting count): the same stock units are never offered as "ready" in two places.
// Every other row stays. Stock is still shared out over ALL jobs first (oldest first, partsArrivedForIssue), so
// leaving rows out never lets a younger job jump the queue. excludeIds: job ids (compared as strings).
export function partsArrivedExcept({ jobs = [], machines = [], items = {} } = {}, excludeIds = null) {
  const all = partsArrivedForIssue({ jobs, machines, items });
  const skip = new Set((excludeIds ? [...excludeIds] : []).map((x) => String(x)));
  if (!skip.size) return all;
  const ms = Array.isArray(machines) ? machines : [];
  const listed = new Set(all.rows.map((r) => String(r.jobId)));
  // Every owed job with a known machine is either a row or waiting (partsArrivedForIssue).
  const waiting = (Array.isArray(jobs) ? jobs : [])
    .filter((p) => isIssuableOwedJob(p) && ms.some((x) => x && sameId(x.id, p.machineId)))
    .filter((p) => !listed.has(String(p.id)) && !skip.has(String(p.id))).length;
  return { rows: all.rows.filter((r) => !skip.has(String(r.jobId))), waiting };
}

const shortHash = (str) => {
  let h = 5381;
  for (let i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

// Main bell rows, one per item: "Bearing 6204 arrived · 2 machines waiting". Only for a login that
// can already issue parts (canIssue = canDo("outward","bom"), the Issue now gate). The id carries the
// jobs and their qty, so a dismissal hides only what was seen; a new job or a new arrival shows again.
export function partsArrivedIssueBell({ jobs, machines, items, canIssue = false } = {}) {
  if (!canIssue) return [];
  const { rows } = partsArrivedForIssue({ jobs, machines, items });
  const byCode = new Map();
  for (const r of rows) { if (!byCode.has(r.code)) byCode.set(r.code, []); byCode.get(r.code).push(r); }
  return [...byCode.entries()].map(([code, list]) => {
    const first = list[0];
    const n = list.length;
    const sig = list.map((r) => `${r.jobId}:${r.qty}`).sort().join(",");
    const serials = list.map((r) => r.machine.serialNo || r.machine.bomKey).filter(Boolean);
    return {
      id: `parts_arrived_issue-${code}@${shortHash(sig)}`, type: "parts_arrived_issue",
      title: `${first.name} arrived · ${n} machine${n === 1 ? "" : "s"} waiting`,
      desc: `Issue now from Pending Stock · ${first.stock}${first.unit ? ` ${first.unit}` : ""} in store · ${code}${serials.length ? ` · ${serials.slice(0, 3).join(", ")}${serials.length > 3 ? "…" : ""}` : ""}`,
    };
  });
}

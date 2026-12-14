// src/modules/pending-jobs/partArrived.js — "Part arrived" bell alerts.
//
// Owner 2026-12-14 17:56 / 17:58 IST: when a part owed to a machine arrives in stock, the
// department holding that machine (and Admin / Super Admin) gets a bell alert
// "Part arrived for <BOM> <serial>: <item> × qty — collect from Store". Dismissible per alert.
//
// Derived from data every device already has (no table, no write), so it is the same on every
// phone and updates with realtime:
//   owed  = an OPEN pending job with a part (item code) on a machine that is not finished —
//           Stores owed / not issued at BOM Outward, or any job that names a part — still
//           pending qty − received (null qty = 1);
//         + a BOM-short line of Pending Materials (pending_log) whose serial is a machine
//           still in production, unless a pending job already covers that machine + item.
//   arrived = Item Master stock covers it. One item owed to several machines is shared out
//           oldest first, so an alert never promises stock that another machine will take.
// Who sees it: Admin / Super Admin always; anyone else when the machine's holding department
// (current department; BOM Issued counts as Assembly) is one of their departments
// (assigned + headed — the same rule as "Department called").
// Display only. Pure — no React, no DOM, no database.
import { pendingItemIsOpen, pendingItemRemaining } from "../../stores/pendingItemsStore.js";
import { callDepartmentsFor, isCallAdmin } from "./calledJobs.js";
import { sameId } from "../../utils/sameId.js";

const norm = (s) => String(s ?? "").trim().toUpperCase();
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const t = (v) => { const x = v ? new Date(v).getTime() : NaN; return Number.isFinite(x) ? x : Number.MAX_SAFE_INTEGER; };

// The department that has the machine now. BOM Issued (on the rack) belongs to Assembly.
export function holdingDepartment(m) {
  const d = (m && (m.currentDepartment || m.stage)) || "";
  return d === "BOM Issued" ? "Assembly" : d;
}

const inProduction = (m) => !!m && m.status !== "completed" && m.stage !== "Ready";

// Every owed part line, oldest first: { key, machine, code, name, qty, at }.
export function owedPartLines({ items = [], pendingLog = [], machines = [] } = {}) {
  const ms = (Array.isArray(machines) ? machines : []).filter(inProduction);
  const byId = (id) => ms.find((m) => sameId(m.id, id)) || null;
  const out = [];
  const covered = new Set();
  for (const p of Array.isArray(items) ? items : []) {
    if (!pendingItemIsOpen(p) || !String(p.itemCode || "").trim()) continue;
    const m = byId(p.machineId);
    if (!m) continue;
    const rem = pendingItemRemaining(p);
    const qty = rem == null ? 1 : num(rem);
    if (qty <= 0) continue;
    covered.add(`${m.id}|${norm(p.itemCode)}`);
    out.push({ key: `job-${p.id}`, machine: m, code: String(p.itemCode).trim(), name: p.itemName || "", qty, at: t(p.raisedAt) });
  }
  for (const r of Array.isArray(pendingLog) ? pendingLog : []) {
    if (!r || !String(r.code || "").trim() || num(r.pendingQty) <= 0 || !norm(r.serialNo)) continue;
    const m = ms.find((x) => norm(x.serialNo) === norm(r.serialNo) && (!r.bomKey || norm(x.bomKey) === norm(r.bomKey)));
    if (!m || covered.has(`${m.id}|${norm(r.code)}`)) continue;
    out.push({ key: `short-${r.id}`, machine: m, code: String(r.code).trim(), name: r.name || "", qty: num(r.pendingQty), at: t(r.date) });
  }
  return out.sort((a, b) => a.at - b.at || String(a.key).localeCompare(String(b.key)));
}

// Lines whose part is in stock now (stock shared out oldest first).
export function arrivedPartLines({ items, pendingLog, machines, stockItems = [] } = {}) {
  const stock = new Map();
  for (const i of Array.isArray(stockItems) ? stockItems : []) if (i && i.code != null) stock.set(norm(i.code), i);
  const left = new Map();
  const out = [];
  for (const l of owedPartLines({ items, pendingLog, machines })) {
    const it = stock.get(norm(l.code));
    if (!it) continue;
    const k = norm(l.code);
    const have = left.has(k) ? left.get(k) : num(it.stock);
    if (have >= l.qty) { out.push({ ...l, item: it }); left.set(k, have - l.qty); }
    else left.set(k, 0);      // oldest first: what is left is kept for this older line, a younger one never jumps the queue
  }
  return out;
}

// Main app bell rows. The id carries the job and its owed qty, so a dismissal hides only that alert.
export function partArrivedBellNotifications({ items, pendingLog, machines, stockItems, user, settings } = {}) {
  if (!user) return [];
  const admin = isCallAdmin(user);
  const mine = new Set(callDepartmentsFor(user, settings));
  return arrivedPartLines({ items, pendingLog, machines, stockItems })
    .filter((l) => admin || mine.has(holdingDepartment(l.machine)))
    .map((l) => {
      const m = l.machine;
      const name = l.name || (l.item && l.item.name) || l.code;
      const unit = (l.item && l.item.unit) || "";
      return {
        id: `part_arrived-${l.key}@${l.qty}`, type: "part_arrived",
        title: `Part arrived for ${m.bomKey || "Machine"}${m.serialNo ? ` ${m.serialNo}` : ""}: ${name} × ${l.qty} — collect from Store`,
        desc: `${holdingDepartment(m) || "—"} · ${num(l.item && l.item.stock)}${unit ? ` ${unit}` : ""} in store · ${l.code}`,
      };
    });
}

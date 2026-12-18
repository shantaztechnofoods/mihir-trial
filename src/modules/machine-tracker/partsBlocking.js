// src/modules/machine-tracker/partsBlocking.js — "Which part matters most" (owner 2026-12-18 11:14,
// finder item 7). Parts that machines are waiting for, grouped by part:
//   "Bearing 6205 — 4 machines waiting · 1 in stock".
// Source: owedPartLines() of Pending Jobs (the SAME open owed / not-issued lines the "Part arrived"
// bell uses), so this list and the bell never disagree. Stock = Item Master stock for that code.
// The caller passes those lines (owedPartLines from ../pending-jobs/index.js) so this file stays pure.
// Read only. Pure: no React, no DOM, no database.

const norm = (s) => String(s ?? "").trim().toUpperCase();
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

// Flat Item Master list from the items map ({ category: [item, …] }) or an array.
export function flatStockItems(items) {
  if (Array.isArray(items)) return items.filter(Boolean);
  if (!items || typeof items !== "object") return [];
  return Object.values(items).flatMap((l) => (Array.isArray(l) ? l.filter(Boolean) : []));
}

// → [{ code, name, machines: [machine…], machineCount, qty, inStock }] — most machines first,
//   then the most qty owed, then the code (stable order).
export function partsBlocking({ lines = [], items = {} } = {}) {
  const stock = new Map();
  for (const i of flatStockItems(items)) if (i.code != null) stock.set(norm(i.code), i);
  const groups = new Map();
  for (const l of Array.isArray(lines) ? lines : []) {
    if (!l || !l.machine || !String(l.code || "").trim()) continue;
    const k = norm(l.code);
    let g = groups.get(k);
    if (!g) { g = { code: l.code, name: "", ids: new Set(), machines: [], qty: 0 }; groups.set(k, g); }
    if (!g.name && l.name) g.name = l.name;
    g.qty += num(l.qty);
    const id = String(l.machine.id);
    if (!g.ids.has(id)) { g.ids.add(id); g.machines.push(l.machine); }
  }
  return [...groups.entries()].map(([k, g]) => {
    const it = stock.get(k);
    return { code: g.code, name: g.name || (it && it.name) || g.code, machines: g.machines,
      machineCount: g.machines.length, qty: g.qty, inStock: it ? Math.max(0, num(it.stock)) : 0 };
  }).sort((a, b) => b.machineCount - a.machineCount || b.qty - a.qty || String(a.code).localeCompare(String(b.code)));
}

// "4 machines waiting · 1 in stock"
export function partsBlockingText(g) {
  const n = g.machineCount;
  return `${n} machine${n === 1 ? "" : "s"} waiting · ${g.inStock} in stock`;
}

// Who sees the panel: admin, a department head / production head, or Stores (can receive parts).
export function canSeePartsBlocking({ isAdmin = false, isHead = false, canReceiveParts = false } = {}) {
  return !!(isAdmin || isHead || canReceiveParts);
}

// src/modules/bom/pickList.js — picture pick list for a BOM issue (idea 6, 2026-12-11).
// READ-ONLY: builds the list the storeman walks with. It never changes stock,
// the BOM or the issue; it only reads the BOM lines, the item master and units.
//
// Walking order: rack first, then the place on the rack, then item code. Items
// without a storage location go last so the walk is not broken by them.

// "Rack M-2, Bin 4" → { rack: "Rack M-2", place: "Bin 4" }. The first comma,
// slash, pipe or " - " splits rack from place; no separator = rack only.
export function splitLocation(location) {
  const s = String(location == null ? "" : location).trim().replace(/\s+/g, " ");
  if (!s) return { rack: "", place: "" };
  const m = s.match(/^(.*?)\s*(?:,|\/|\||\s-\s)\s*(.*)$/);
  if (!m || !m[1]) return { rack: s, place: "" };
  return { rack: m[1].trim(), place: m[2].trim() };
}

// Natural compare: "R2" < "R10", case-insensitive. Empty sorts last.
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
export function compareNatural(a, b) {
  const x = String(a || ""), y = String(b || "");
  if (!x && !y) return 0;
  if (!x) return 1;
  if (!y) return -1;
  return collator.compare(x, y);
}

export function comparePickLines(a, b) {
  return compareNatural(a.rack, b.rack)
      || compareNatural(a.place, b.place)
      || compareNatural(a.code, b.code);
}

// bomLines: [{ code, qty }] (qty per machine); items: { [category]: [item] };
// units: machines being issued. Lines with qty 0 are left out.
export function buildPickList(bomLines, items, units = 1) {
  const byCode = new Map();
  for (const [category, list] of Object.entries(items || {})) {
    for (const it of Array.isArray(list) ? list : []) {
      if (it && it.code != null && !byCode.has(it.code)) byCode.set(it.code, { ...it, category });
    }
  }
  const u = Number(units) > 0 ? Number(units) : 1;
  const lines = [];
  for (const line of Array.isArray(bomLines) ? bomLines : []) {
    if (!line || line.code == null) continue;
    const per = Number(line.qty) || 0;
    if (per <= 0) continue;
    const inv = byCode.get(line.code);
    const location = (inv && inv.location) ? String(inv.location).trim() : "";
    const { rack, place } = splitLocation(location);
    lines.push({
      code: String(line.code),
      name: (inv && inv.name) || String(line.code),
      unit: (inv && inv.unit) || "",
      qty: Math.round(per * u * 1000) / 1000,
      stock: inv ? Number(inv.stock) || 0 : 0,
      photo: (inv && inv.photo) || "",
      location, rack, place,
      known: !!inv,
    });
  }
  return lines.sort(comparePickLines);
}

// Groups consecutive lines by rack for the on-screen headings ("No location" last).
export function groupByRack(lines) {
  const groups = [];
  for (const l of lines || []) {
    const key = l.rack || "";
    const last = groups[groups.length - 1];
    if (last && last.rack === key) last.lines.push(l);
    else groups.push({ rack: key, lines: [l] });
  }
  return groups;
}

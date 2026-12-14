// SHANTAZ ERP — Trial Certificate on a phone: one small step per screen (2026-12-14).
// Owner (12:16 / 12:18, layout only): on a 360–430 px phone the Speed 1 / Speed 2 / Speed 3
// table did not fit and would not swipe, so workers could not fill the Trial Report.
// On a phone the SAME form is shown as steps: Details → Speed 1 → Speed 2 → Speed 3 →
// Bhakhri → Check points → Electrical → (Inspection, SRM) → Sign, with Back / Next.
// Pure helpers only: which step shows, how full each step is. The certificate object,
// its field names (paths), validation and signatures are unchanged — the phone boxes
// write the very same paths through the modal's existing upd(path, value).

export const TC_PHONE_MAX = 639.98;

export const TC_PHONE_STEPS_STD = [
  ["details", "Details"], ["speed1", "Speed 1"], ["speed2", "Speed 2"], ["speed3", "Speed 3"],
  ["bhakhri", "Bhakhri"], ["checks", "Check points"], ["electrical", "Electrical"], ["sign", "Sign"],
];
export const TC_PHONE_STEPS_SRM = [
  ["details", "Details"], ["speed1", "Speed 1"], ["speed2", "Speed 2"], ["speed3", "Speed 3"],
  ["bhakhri", "Bhakhri"], ["checks", "Check points"], ["electrical", "Electrical"], ["inspection", "Inspection"], ["sign", "Sign"],
];

export const tcPhoneSteps = (isSrm) => (isSrm ? TC_PHONE_STEPS_SRM : TC_PHONE_STEPS_STD);

// Cylinder groups from the timing rows ([["cutter","onTm","CUTTER — ON TM"], …]):
// [["cutter","CUTTER",[["onTm","ON TM"],["onDly","ON DLY"]]], …] — same order, same keys.
export function tcCylinderGroups(timingFields = []) {
  const out = [];
  for (const [p, sf, label] of timingFields) {
    const [name, sub] = String(label).split(" — ");
    let g = out.find((x) => x[0] === p);
    if (!g) { g = [p, name || p, []]; out.push(g); }
    g[2].push([sf, sub || sf]);
  }
  return out;
}

// Every path one speed (or Bhakhri, base "bakhriMode") is made of.
export function tcModePaths(base, frqFields = [], timingFields = []) {
  return [...frqFields.map(([f]) => `${base}.${f}`), ...timingFields.map(([p, sf]) => `${base}.${p}.${sf}`)];
}

export function tcGetPath(obj, path) {
  let cur = obj;
  for (const k of String(path).split(".")) { if (cur == null) return undefined; cur = cur[k]; }
  return cur;
}

const filled = (v) => v === true || (typeof v === "string" ? v.trim() !== "" : (v != null && v !== false && v !== ""));

// { done, total } for a list of paths.
export function tcFill(cert, paths = []) {
  let done = 0;
  for (const p of paths) if (filled(tcGetPath(cert, p))) done++;
  return { done, total: paths.length };
}

// Dot colour for the step bar: "empty" grey, "part" amber, "done" green.
export function tcDotState({ done = 0, total = 0 } = {}) {
  if (!total || !done) return "empty";
  return done >= total ? "done" : "part";
}

export const tcClampStep = (i, n) => Math.max(0, Math.min(n - 1, Number(i) || 0));

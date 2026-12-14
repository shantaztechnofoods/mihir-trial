// src/modules/machine-tracker/rackSerials.js — 2026-12-10 (owner, 11:04 IST):
// "a machine kept on the rack must show its critical items and their serial
// numbers". Owner's yes to the preview 2026-12-10 14:23 IST.
// Read-only view model over rptCriticalItems (modules/reports), the same rows
// the machine report prints: BOM Outward criticalInput serials, parts handed
// out later from Pending Stock, and critical parts received on a pending job
// (receipts[].verification.serials + partSerialNo). Nothing here writes.

// One status → the words and colour shown on the rack. Same meaning as the
// machine report's "Serial number" column.
import { sameId } from "../../utils/sameId.js";   // 2026-12-14 (owner 17:58): one safe id compare — number vs string match, null never matches
export const RACK_SERIAL_STATUS = {
  serial:         { label: "Serials recorded", tone: "ok" },
  serial_partial: { label: "Serials missing",  tone: "warn" },
  verified:       { label: "Confirmed",        tone: "ok" },
  unconfirmed:    { label: "Not verified",     tone: "warn" },
  none:           { label: "Not verified",     tone: "warn" },
  not_issued:     { label: "To be fitted",     tone: "warn" },
};

const TONE_RANK = { warn: 1, ok: 0 };

// rows: rptCriticalItems(...) output. One card per part: rows of the same
// item code (e.g. one motor issued with the BOM, the second received later on
// a pending job) are joined, serials in record order, and each record keeps
// its own "how / who / when" line with the serial numbers it covers.
// Returns the cards plus the counts for the summary, the tab and the chip.
export function rackCriticalView(rows = []) {
  const groups = [];
  const byCode = new Map();
  (rows || []).filter(Boolean).forEach((r, i) => {
    const serials = (Array.isArray(r.serials) ? r.serials : []).map((s) => String(s).trim()).filter(Boolean);
    const st = RACK_SERIAL_STATUS[r.status] || RACK_SERIAL_STATUS.none;
    const rec = { status: RACK_SERIAL_STATUS[r.status] ? r.status : "none", tone: st.tone, qty: Number(r.qty) || 0, serials,
      via: r.via || "", by: r.by || "", when: r.when || "", remark: r.remark || "" };
    const k = r.code ? `code:${r.code}` : `row:${i}`;
    let g = byCode.get(k);
    if (!g) { g = { key: `${r.code || "item"}-${i}`, code: r.code || "", name: r.name || r.code || "Part", unit: r.unit || "", records: [] }; byCode.set(k, g); groups.push(g); }
    if (!g.unit && r.unit) g.unit = r.unit;
    g.records.push(rec);
  });
  const list = groups.map((g) => {
    const qty = g.records.reduce((n, x) => n + x.qty, 0);
    let from = 0;
    const sources = g.records.map((x) => { const s = { ...x, first: from + 1, last: from + x.serials.length }; from += x.serials.length; return s; });
    const serials = sources.flatMap((x) => x.serials);
    const worst = sources.slice().sort((a, b) => (TONE_RANK[b.tone] || 0) - (TONE_RANK[a.tone] || 0))[0];
    const status = worst.tone !== "ok" ? worst.status : serials.length ? "serial" : "verified";
    const st = RACK_SERIAL_STATUS[status];
    const missing = sources.reduce((n, x) => n + (x.status === "serial_partial" ? Math.max(0, x.qty - x.serials.length) : 0), 0);
    return {
      key: g.key, code: g.code, name: g.name, unit: g.unit, qty, serials, status, tone: st.tone,
      label: missing ? `${serials.length} of ${serials.length + missing} serials` : st.label,
      missing, sources, remark: (sources.find((x) => x.remark) || {}).remark || "",
      verifyOnly: !serials.length && (status === "verified" || status === "unconfirmed" || status === "none"),
    };
  });
  const serialCount = list.reduce((n, r) => n + r.serials.length, 0);
  const done = list.filter((r) => r.tone === "ok").length;
  return { rows: list, items: list.length, serialCount, done, open: list.length - done };
}

// Find-a-serial box: keeps the cards whose name, code or any serial contains
// the text. When only serials matched, `match` lists their positions so the
// card shows just those serials, still with their own numbers (1–32).
export function filterRackCritical(rows = [], q = "") {
  const t = String(q || "").trim().toLowerCase();
  if (!t) return rows;
  return (rows || []).map((r) => {
    if (r.name.toLowerCase().includes(t) || r.code.toLowerCase().includes(t)) return r;
    const match = r.serials.map((s, i) => (s.toLowerCase().includes(t) ? i : -1)).filter((i) => i >= 0);
    return match.length ? { ...r, match } : null;
  }).filter(Boolean);
}

// "Serial 2" / "Serials 3–32" for one record of a joined card ("" when the
// card has a single record or the record carries no serial).
export function sourceRangeLabel(src, multi) {
  if (!multi || !src || !src.serials || !src.serials.length) return "";
  return src.first === src.last ? `Serial ${src.first}` : `Serials ${src.first}–${src.last}`;
}

// ── 2026-12-10 14:35 IST (owner) — Super Admin corrects a wrong serial ──────
// "सुपर एडमिन के पास अथॉरिटी रहनी चाहिए ... किसी ने स्टाफ ने गलती कर दी सीरियल नंबर
// लिखने में तो ... सुपर एडमिन ये चेंज कर सकता है". Pure helpers for the correction:
// where a serial was written, whether the new one is already used, and the
// one-serial change applied to the app's copy of that record. The database
// function correct_critical_serial (migration 084) is the authority.
const norm = (s) => String(s == null ? "" : s).trim().toLowerCase();
const serialsOf = (ci) => (ci && Array.isArray(ci.serials) ? ci.serials : []);

// The BOM issue rows of one machine — the same match rptCriticalItems uses.
export function machineIssueRows(machine, outwardLog = []) {
  if (!machine) return [];
  const sn = String(machine.serialNo || "");
  return (outwardLog || []).filter((e) => e && ((machine.issueId && sameId(e.id, machine.issueId)) || (e.ref === machine.bomKey && sn && e.serialNo === sn)));
}

// Where serial `serial` of part `code` on `machine` was written:
//   { source: "outward", recordId }              BOM issue row (outward_log)
//   { source: "receipt", recordId, pendingItemId } part received later on a pending job
//   { source: "part_serial", recordId }           a pending job's part serial
//   { source: "stock_audit" }                     handed out from Pending Stock: the serial
//                                                 lives only in the append-only audit trail
// `editable` is false for stock_audit. null when it is not found.
export function locateSerial({ machine, outwardLog = [], pendingItems = [], auditLog = [] }, code, serial) {
  if (!machine || !code || !String(serial || "").trim()) return null;
  const t = String(serial).trim();
  for (const e of machineIssueRows(machine, outwardLog)) {
    for (const it of e.items || []) if (it && it.code === code && serialsOf(it.criticalInput).some((s) => String(s).trim() === t)) return { source: "outward", recordId: e.id, editable: true };
  }
  const sn = String(machine.serialNo || "");
  if (sn && (auditLog || []).some((a) => a && a.type === "pending_fulfilled" && String(a.serialNo || "") === sn && a.itemCode === code && serialsOf(a.details && a.details.criticalInput).some((s) => String(s).trim() === t))) return { source: "stock_audit", editable: false };
  for (const p of pendingItems || []) {
    if (!p || !sameId(p.machineId, machine.id) || p.itemCode !== code) continue;
    for (const r of p.receipts || []) if (r && serialsOf(r.verification).some((s) => String(s).trim() === t)) return { source: "receipt", recordId: r.id, pendingItemId: p.id, editable: true };
    if (String(p.partSerialNo || "").trim() === t) return { source: "part_serial", recordId: p.id, editable: true };
  }
  return null;
}

// Is serial `serial` already recorded for part `code` anywhere (any machine,
// any record)? Returns { label } naming the machine, or null. A change of
// letter case only (oldSerial ≈ serial) is not a duplicate.
export function findSerialElsewhere({ machineLog = [], outwardLog = [], pendingItems = [], auditLog = [] }, code, serial, oldSerial = "") {
  const t = norm(serial);
  if (!t || !code || t === norm(oldSerial)) return null;
  const machineName = (id) => { const m = (machineLog || []).find((x) => x && sameId(x.id, id)); return m ? (m.serialNo || m.bomKey || `machine ${id}`) : `machine ${id}`; };
  for (const e of outwardLog || []) {
    for (const it of (e && e.items) || []) if (it && it.code === code && serialsOf(it.criticalInput).some((s) => norm(s) === t)) return { label: e.serialNo || e.ref || "another machine" };
  }
  for (const p of pendingItems || []) {
    if (!p || p.itemCode !== code) continue;
    if ((p.receipts || []).some((r) => r && serialsOf(r.verification).some((s) => norm(s) === t)) || norm(p.partSerialNo) === t) return { label: machineName(p.machineId) };
  }
  for (const a of auditLog || []) {
    if (a && a.type === "pending_fulfilled" && a.itemCode === code && serialsOf(a.details && a.details.criticalInput).some((s) => norm(s) === t)) return { label: a.serialNo || a.ref || "a Pending Stock hand-out" };
  }
  return null;
}

// The form check (same rules as the database): new serial typed, not the
// same, not too long; a reason of 3+ letters or digits. "" when fine.
export function serialCorrectionError({ oldSerial, newSerial, reason }) {
  const n = String(newSerial == null ? "" : newSerial).trim();
  if (!n) return "Type the correct serial number";
  if (n.length > 80) return "Serial number is too long (80 characters at most)";
  if (n === String(oldSerial == null ? "" : oldSerial).trim()) return "The new serial number is the same as the old one";
  if (String(reason || "").replace(/[^\p{L}\p{N}]/gu, "").length < 3) return "Write the reason for the correction (3 letters or more)";
  return "";
}

const swapFirst = (list, oldS, newS) => {
  const i = list.findIndex((s) => String(s).trim() === oldS);
  if (i < 0) return null;
  const out = list.slice(); out[i] = newS; return out;
};

// The app's copy of the BOM issue row with that one serial changed (every
// other field, line and serial kept). Returns the same array when not found.
export function applyOutwardSerialFix(outwardLog = [], recordId, code, oldSerial, newSerial) {
  const o = String(oldSerial).trim(), n = String(newSerial).trim();
  let done = false;
  return (outwardLog || []).map((e) => {
    if (done || !e || !sameId(e.id, recordId)) return e;
    const items = (e.items || []).map((it) => {
      if (done || !it || it.code !== code) return it;
      const next = swapFirst(serialsOf(it.criticalInput), o, n);
      if (!next) return it;
      done = true;
      return { ...it, criticalInput: { ...it.criticalInput, serials: next } };
    });
    return done ? { ...e, items } : e;
  });
}

// The app's copy of a pending job with the receipt serial / part serial changed.
export function applyPendingSerialFix(pendingItems = [], loc, oldSerial, newSerial) {
  const o = String(oldSerial).trim(), n = String(newSerial).trim();
  return (pendingItems || []).map((p) => {
    if (!p || !loc) return p;
    if (loc.source === "part_serial" && sameId(p.id, loc.recordId) && String(p.partSerialNo || "").trim() === o) return { ...p, partSerialNo: n };
    if (loc.source === "receipt" && sameId(p.id, loc.pendingItemId)) {
      let done = false;
      const receipts = (p.receipts || []).map((r) => {
        if (done || !r || !sameId(r.id, loc.recordId)) return r;
        const next = swapFirst(serialsOf(r.verification), o, n);
        if (!next) return r;
        done = true;
        return { ...r, verification: { ...r.verification, serials: next } };
      });
      return done ? { ...p, receipts } : p;
    }
    return p;
  });
}

// 2026-12-10 15:09 IST (owner) — quick reasons for a serial correction, plus the
// Super Admin's own words: "ये हटा दिया है, दूसरा सीरियल नंबर का ये माल लगा रहा हूँ".
export const SERIAL_FIX_REASONS = [
  { key: "typo",     label: "Typing mistake" },
  { key: "replaced", label: "Part replaced (new part fitted)" },
];
// The reason saved in the audit trail: "<quick reason> — <own words>", either part optional.
export function composeSerialReason(kind, text) {
  const k = SERIAL_FIX_REASONS.find((r) => r.key === kind);
  return [k ? k.label : "", String(text || "").trim()].filter(Boolean).join(" — ");
}

// ── 2026-12-14 11:49 IST (owner) — Admin too; add a missing serial; change the MAIN serial ──
// "मैं रेडी मशीन में भी सीरियल नंबर डाल सकता हूँ या फिर चेंज कर सकता हूँ, एडमिन, राइट। एडमिन मेन
// सीरियल नंबर जो है ना मशीन का, वो भी चेंज कर सकना चाहिए". Same rules as the database
// functions add_critical_serial / change_machine_serial (migration 103).
export const canEditMachineSerials = (user) => !!user && ["super_admin", "Admin"].includes(user.role);

// Where a MISSING serial of part `code` can be written on `machine`: the first BOM
// issue line of that part with fewer serials than its issued qty, not a part left
// out, not a "Confirmed" (checkbox) part; a line without criticalInput only when
// the Item Master marks the part critical. null when every serial is recorded.
export function serialAddTarget({ machine, outwardLog = [], items = {} }, code) {
  if (!machine || !code) return null;
  const flat = Object.values(items || {}).flatMap((l) => (Array.isArray(l) ? l : []));
  const critical = flat.some((i) => i && i.code === code && i.isCritical);
  for (const e of machineIssueRows(machine, outwardLog)) {
    for (const it of e.items || []) {
      if (!it || it.code !== code) continue;
      const ci = it.criticalInput && typeof it.criticalInput === "object" ? it.criticalInput : null;
      if (ci && (ci.notIssued || ci.type === "checkbox")) continue;
      if (!ci && !critical) continue;
      const have = serialsOf(ci).filter((s) => String(s).trim()).length;
      if ((Number(it.issueQty) || 0) > have) return { source: "outward", recordId: e.id, have, qty: Number(it.issueQty) || 0 };
    }
  }
  return null;
}

// The app's copy of the BOM issue row with serial `newSerial` added to part `code`.
export function applyOutwardSerialAdd(outwardLog = [], recordId, code, newSerial, items = {}) {
  const n = String(newSerial).trim();
  let done = false;
  return (outwardLog || []).map((e) => {
    if (done || !e || !sameId(e.id, recordId)) return e;
    const lines = (e.items || []).map((it) => {
      if (done || !it || it.code !== code) return it;
      const t = serialAddTarget({ machine: { issueId: e.id }, outwardLog: [{ ...e, items: [it] }], items }, code);
      if (!t) return it;
      done = true;
      const ci = it.criticalInput && typeof it.criticalInput === "object" ? it.criticalInput : {};
      return { ...it, criticalInput: { ...ci, type: "serial", serials: [...serialsOf(ci).filter((s) => String(s).trim()), n] } };
    });
    return done ? { ...e, items: lines } : e;
  });
}

// Add-a-serial form: typed, ≤ 80, a reason of 3+ letters or digits. "" when fine.
export function serialAddError({ newSerial, reason }) {
  const n = String(newSerial == null ? "" : newSerial).trim();
  if (!n) return "Type the serial number";
  if (n.length > 80) return "Serial number is too long (80 characters at most)";
  if (String(reason || "").replace(/[^\p{L}\p{N}]/gu, "").length < 3) return "Write the reason (3 letters or more)";
  return "";
}

// Main machine serial: the form rules, then the clash with another machine of the
// same model (any stage, any status) or the other rack set of the same size.
export function machineSerialError({ oldSerial, newSerial, reason }) {
  const n = String(newSerial == null ? "" : newSerial).trim();
  if (!n) return "Type the new machine serial number";
  if (n.length > 80) return "Serial number is too long (80 characters at most)";
  if (n === String(oldSerial == null ? "" : oldSerial).trim()) return "The new serial number is the same as the old one";
  if (String(reason || "").replace(/[^\p{L}\p{N}]/gu, "").length < 3) return "Write the reason for the change (3 letters or more)";
  return "";
}
export function machineSerialClash(machineLog = [], machine, newSerial) {
  const t = norm(newSerial);
  if (!machine || !t || t === norm(machine.serialNo)) return null;
  const size = (slot) => (String(slot || "").match(/^[MR]-(\d+)-/) || [])[1] || "";
  for (const m of machineLog || []) {
    if (!m || sameId(m.id, machine.id)) continue;
    if (m.bomKey === machine.bomKey && (m.formerSerials || []).some((f) => norm(f) === t)) return { label: `another ${m.bomKey} machine (its earlier serial)` };
    if (norm(m.serialNo) !== t) continue;
    if (m.bomKey === machine.bomKey) return { label: `another ${m.bomKey} machine (${m.status === "completed" || m.stage === "Ready" ? "Ready" : m.stage || "—"})` };
    if (machine.rackSlot && m.rackSlot && size(m.rackSlot) === size(machine.rackSlot) && m.status !== "completed" && ["BOM Issued", "Assembly"].includes(m.stage)) return { label: `the machine on rack set ${String(m.rackSlot).replace(/^R-/, "M-")}` };
  }
  return null;
}

// The app's copies after a main-serial change: the machine row, its BOM issue rows
// and its Pending Stock rows (the links that use the serial). formerSerials lets the
// reports (rptMachineSerials) still find rows written under the old serial (Pending
// Stock hand-outs in the audit trail); the DB re-links those in migration 103.
export function applyMachineSerialChange({ machineLog = [], outwardLog = [], pendingLog = [] }, machine, newSerial) {
  const n = String(newSerial).trim(), o = String((machine && machine.serialNo) || "").trim();
  const mine = new Set(machineIssueRows(machine, outwardLog).map((e) => String(e.id)));
  return {
    machineLog: (machineLog || []).map((m) => (m && sameId(m.id, machine.id) ? { ...m, serialNo: n, formerSerials: [...(Array.isArray(m.formerSerials) ? m.formerSerials : []), o].filter((x, i, l) => x && x !== n && l.indexOf(x) === i) } : m)),
    outwardLog: (outwardLog || []).map((e) => (e && mine.has(String(e.id)) && String(e.serialNo || "").trim() === o ? { ...e, serialNo: n } : e)),
    pendingLog: (pendingLog || []).map((p) => (p && String(p.serialNo || "").trim() === o && o && ((machine.issueId && sameId(p.issueId, machine.issueId)) || (!p.issueId && p.bomKey === machine.bomKey)) ? { ...p, serialNo: n } : p)),
  };
}

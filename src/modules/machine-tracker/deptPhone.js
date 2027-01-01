// src/modules/machine-tracker/deptPhone.js — department phone screens (owner 2026-12-31 11:30–11:41). DISPLAY ONLY.
// Owner 11:32: "उसको उसके डिपार्टमेंट का ही दिखेगा कि मेरे में कितने ऑन होल्ड है, मैंने कितने ट्रांसफर किए हैं और मेरे कितने पर काम चल
// रहा है। जिस पे क्लिक करेगा उसका वो देख पाएगा। उसको अगर कमेंट देखना है कि मशीन में क्या हो गया है ... तो वो अच्छे से देख रखना चाहिए".
//
// Pure helpers (no React, no store): which machines each "my department" tile holds, the plain-words
// "Remarks / Problems" rows of one machine card, and the CSS that filters the board to one tile.
// Every list here is built ONLY from the lists the department board already shows (myWorking, To accept,
// Sent on, On the rack for you), so a tile's number always equals the cards its tap shows, and the
// counting rules (owner rule 53: a sent machine is the receiver's; rule 33: a late accept is ON HOLD)
// stay exactly where they are. Tested by tests/deptPhone.test.mjs.

const sid = (x) => (x == null ? "" : String(x));
const uniq = (a) => [...new Set(a.map(sid).filter(Boolean))];

export const TILE_KEYS = Object.freeze(["hold", "work", "sent", "accept", "rack"]);
export const TILE_WORD = Object.freeze({ hold: "On hold", work: "Working", sent: "Sent by me", accept: "To accept", rack: "Rack" });   // rack: "Rack" since 2027-01-01 (owner 11:35: a 4th tile named Rack)
// Which board sections a filtered tile keeps (data-staff-section titles in MachinePage).
export const TILE_SECTIONS = Object.freeze({
  hold: ["In your department", "To accept", "On the rack for you"],
  work: ["In your department"],
  sent: ["Sent on"],
  accept: ["To accept"],
  rack: ["On the rack for you"],
});

/**
 * Machine ids per tile, from the board's own lists.
 *   working  — myWorking (machines in my department, rule 53 already applied)
 *   toAccept — hand-overs waiting for my department (askable only)
 *   sentOn   — machines my department sent, waiting for the receiver
 *   rack     — rack hand-overs waiting for my department
 *   isLate(h) — the accept window passed (rule 33: shown ON HOLD)
 */
export function deptTileSets({ working = [], toAccept = [], sentOn = [], rack = [], machineOf = () => null, isLate = () => false } = {}) {
  const midOfH = (h) => { const m = machineOf(h); return sid((m && m.id) ?? (h && h.machineId)); };
  const heldH = (h) => { const m = machineOf(h); return !!(m && m.holdActive) || !!isLate(h); };
  const hold = uniq([
    ...working.filter((m) => m && m.holdActive).map((m) => m.id),
    ...toAccept.filter(heldH).map(midOfH),
    ...rack.filter((h) => { const m = machineOf(h); return !!(m && m.holdActive); }).map(midOfH),
  ]);
  return {
    hold,
    work: uniq(working.filter((m) => m && !m.holdActive).map((m) => m.id)),
    sent: uniq(sentOn.filter(Boolean).map((m) => m.id)),
    accept: uniq(toAccept.map(midOfH)),
    rack: uniq(rack.map(midOfH)),
  };
}

const esc = (v) => sid(v).replace(/["\\]/g, "\\$&");

/**
 * The CSS that shows only one tile's machines on the board (phone and desktop alike; the tiles are phone-only).
 * Scoped to a flow element carrying data-dpx-f="<key>". Empty string when no filter.
 */
export function filterCss(key, ids = []) {
  if (!key || !TILE_SECTIONS[key]) return "";
  const root = `.mtf-flow[data-dpx-f="${key}"]`;
  const keep = TILE_SECTIONS[key].map((t) => `:not([data-staff-section="${esc(t)}"])`).join("");
  const mids = (ids || []).map((id) => `:not([data-mt-mid="${esc(id)}"])`).join("");
  // 2027-01-01 (owner 11:35): Rack shows the whole rack view (every crate, empty ones too), not only its machines
  // 2027-01-01 (owner 12:13): it is the SAME Production Rack View (a page section outside the board), so the board's
  // own sections all rest and the rack view stays
  if (key === "rack") return [
    `${root} > :not(:has(.wu-staff)):not(.wu-staff):not([data-mt-rack-section]){display:none!important}`,
    `${root} .wu-staff > :not([data-staff-hero]):not(.wu-staff-hero):not(.dpx-keep){display:none!important}`,
    `${root} [data-mt-rack-section]{display:block!important}`,
  ].join("\n");
  return [
    // everything that is not the board itself (My work today, Today line, near-limit strip, Factory line…)
    `${root} > :not(:has(.wu-staff)):not(.wu-staff){display:none!important}`,
    // board sections that do not belong to this tile (Pending jobs, Called in, Ready…)
    `${root} .wu-staff > :not([data-staff-hero]):not(.wu-staff-hero):not([data-staff-section]):not(.dpx-keep){display:none!important}`,
    `${root} [data-staff-section]${keep}{display:none!important}`,
    // cards of other machines inside the kept sections
    `${root} [data-staff-section] .wu-card${mids},${root} [data-staff-section] .wu-sent${mids},${root} [data-staff-section] .dtk-crate${mids}{display:none!important}`,
    `${root} [data-staff-section] .wu-empty{display:none!important}`,
    // the "Showing … · N" bar names the list, so section headings (with their full counts) rest, and a kept section
    // with none of these machines is not drawn at all
    `${root} [data-staff-section] .wu-section-head{display:none!important}`,
    ids && ids.length
      ? `${root} [data-staff-section]:not(:has(${ids.map((id) => `[data-mt-mid="${esc(id)}"]`).join(",")})){display:none!important}`
      : `${root} [data-staff-section]{display:none!important}`,
  ].join("\n");
}

/** "30m ago" · "3h ago" · "2 days ago" — or "" (no time known / no formatter). fmt = formatDuration (utils/handoverLogic.js),
 *  passed in by the page so this chunk never imports from the tracker chunk and durations keep their one format. */
export function agoText(iso, now = Date.now(), fmt = null) {
  const t = iso ? new Date(iso).getTime() : NaN;
  if (!Number.isFinite(t) || typeof fmt !== "function") return "";
  const min = Math.max(0, Math.round((now - t) / 60000));
  return min < 1 ? "just now" : `${fmt(min)} ago`;
}

const nameOf = (users, id) => { const u = (users || []).find((x) => x && sid(x.id) === sid(id)); return (u && (u.fullName || u.username)) || ""; };

/**
 * Plain-words rows for a card's "Remarks / Problems" block, newest first.
 *   hold    — holdInfo(machine) or null
 *   jobs    — the machine's OPEN pending items (Report Issue calls, owed work, missing parts)
 *   remarks — machineRemarks(...) rows (checklist remarks); those already listed as a job are skipped
 * Row: { key, kind: "hold"|"problem"|"part"|"job"|"remark", tone: "bad"|"wait"|"info", what, who, when, at }
 */
export function deptRemarkRows({ hold = null, jobs = [], remarks = [], users = [], now = Date.now(), fmt = null } = {}) {
  const rows = [];
  if (hold) {
    rows.push({ key: "hold", kind: "hold", tone: "bad", what: `On hold: ${hold.reason || "no reason written"}`,
      who: [hold.byName, hold.department].filter(Boolean).join(" · "), when: agoText(hold.at, now, fmt), at: hold.at || "" });
  }
  const jobIds = new Set();
  for (const p of jobs || []) {
    if (!p) continue;
    jobIds.add(sid(p.id));
    const isPart = !!(p.itemCode || p.itemName);
    const kind = p.kind === "fault" ? "problem" : isPart ? "part" : "job";
    const label = kind === "problem" ? "Problem" : kind === "part" ? "Part missing" : "Work to do";
    const text = isPart ? `${p.itemName || p.itemCode}${p.qty != null ? ` × ${p.qty}` : ""}` : sid(p.description) || "—";
    const by = p.raisedByName || nameOf(users, p.raisedBy);
    const from = sid(p.raisedInDepartment);
    const to = sid(p.assignedDepartment);
    rows.push({ key: `job-${p.id}`, kind, tone: kind === "problem" ? "bad" : "wait",
      what: `${label}: ${text}${p.reason ? ` — ${p.reason}` : ""}`,
      who: [by, from ? `from ${from}` : "", to && to !== from ? `for ${to}` : ""].filter(Boolean).join(" · "),
      when: agoText(p.raisedAt, now, fmt), at: p.raisedAt || "" });
  }
  for (const r of remarks || []) {
    if (!r || !r.open || (r.jobId != null && jobIds.has(sid(r.jobId)))) continue;
    rows.push({ key: `rem-${r.key}`, kind: "remark", tone: "info", what: `Remark: ${r.label}${r.remark ? ` — ${r.remark}` : ""}`,
      who: r.department ? `from ${r.department}` : "", when: agoText(r.at, now, fmt), at: r.at || "" });
  }
  const [first, ...rest] = rows;
  if (first && first.kind === "hold") return [first, ...rest.sort((a, b) => sid(b.at).localeCompare(sid(a.at)))];
  return rows.sort((a, b) => sid(b.at).localeCompare(sid(a.at)));
}

/** The card's state in one word + icon key: hold (also a late accept), accept, rack, late, work. */
export function cardStateOf({ kind, held = false, lateAccept = false, overrun = false } = {}) {
  if (held) return { key: "hold", word: "On hold", tone: "bad" };
  if (kind === "accept") return lateAccept ? { key: "hold", word: "On hold · accept late", tone: "bad" } : { key: "accept", word: "To accept", tone: "wait" };
  if (kind === "rack") return { key: "rack", word: "On rack", tone: "rack" };
  if (overrun) return { key: "late", word: "Working · late", tone: "bad" };
  return { key: "work", word: "Working", tone: "ok" };
}

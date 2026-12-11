// Order status of a short item, for read-only chips on Pending Stock lines.
// Owner, 5 Dec 2026: "Show only, never block anything. Everyone should know
// when the part will come, so nobody has to ask."
//
// Pure: no React, no stores. Given an item code and the PO list, says whether
// the item is on an open PO (and when it is due), late, only in a draft PO,
// or not ordered at all. Received, rejected and cancelled POs never count.
import { localIsoDate } from "../stores/localDate.js";
import { parseDisplayDate } from "./parseDate.js";

// Status values used by the Order Pipeline (OrderPipelinePage coveredByActivePO).
// "partial" (owner yes 2026-12-11): a partly received PO is still on order for what has not come yet.
const OPEN_STATUSES = ["pending", "review", "approved", "ordered", "overdue", "partial"];
const DRAFT_STATUSES = ["draft"];

// "12 Dec 2026" (what Confirm Order stores) or "2026-12-12" → "2026-12-12"; else null.
export function etaToIso(eta) {
  const s = String(eta ?? "").trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const d = parseDisplayDate(s);
  return d && !isNaN(d.getTime()) ? localIsoDate(d) : null;
}

const dayNumber = (iso) => {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
};

const poTime = (po) => {
  const iso = etaToIso(po?.date);
  return iso ? dayNumber(iso) : -Infinity;
};

// Newest first: by PO date, then by list order (new POs are added to the front).
function newest(list) {
  return list
    .map((po, i) => ({ po, i }))
    .sort((a, b) => (poTime(b.po) - poTime(a.po)) || (a.i - b.i))[0]?.po || null;
}

const hasCode = (po, code) => (po?.lineItems || []).some((li) => li && li.code === code);

/**
 * @param {string} code   item code of the short line
 * @param {Array}  pos    the PO list from App state
 * @param {string} [today] "YYYY-MM-DD"; defaults to today's local (IST) date
 * @returns {{state:"ordered",poId,eta}|{state:"late",poId,eta,daysLate}|{state:"draft",poId}|{state:"not_ordered"}}
 */
export function pendingOrderStatus(code, pos, today = localIsoDate()) {
  if (!code || !Array.isArray(pos)) return { state: "not_ordered" };
  const withCode = pos.filter((po) => po && hasCode(po, code));
  const open = newest(withCode.filter((po) => OPEN_STATUSES.includes(po.status)));
  if (open) {
    const eta = open.eta || null;
    const etaIso = etaToIso(eta);
    if (etaIso && today && etaIso < today) {
      return { state: "late", poId: open.id, eta, daysLate: dayNumber(today) - dayNumber(etaIso) };
    }
    return { state: "ordered", poId: open.id, eta };
  }
  const draft = newest(withCode.filter((po) => DRAFT_STATUSES.includes(po.status)));
  if (draft) return { state: "draft", poId: draft.id };
  return { state: "not_ordered" };
}

// Short English label for the chip, plus a tone the screen maps to a colour.
export function pendingOrderLabel(st) {
  const shortDate = (eta) => {
    const iso = etaToIso(eta);
    if (!iso) return null;
    const [y, m, d] = iso.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
  };
  switch (st?.state) {
    case "ordered": {
      const due = shortDate(st.eta);
      return { tone: "ok", text: due ? `On ${st.poId} · due ${due}` : `On ${st.poId} · no date` };
    }
    case "late":
      return { tone: "bad", text: `${st.poId} · ${st.daysLate} day${st.daysLate === 1 ? "" : "s"} late` };
    case "draft":
      return { tone: "warn", text: `In draft ${st.poId}` };
    default:
      return { tone: "bad", text: "Not ordered yet" };
  }
}

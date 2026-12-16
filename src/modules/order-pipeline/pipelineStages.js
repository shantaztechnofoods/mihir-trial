// src/modules/order-pipeline/pipelineStages.js — the phone stage switcher of the Order Pipeline board.
// DISPLAY ONLY: no PO, stock or permission logic. No React, so tests/dashboardPolish.test.mjs runs it in node.
//
// 2026-12-16 (premium-polish #11) — on a 390 px phone the board is a row of 5 columns, about 1½ of
// them on screen and nothing saying 3½ more exist to the right. Under 768 px a segmented control above
// the board names the 5 stages with their counts; a tap scrolls the board to that column (same columns,
// same cards, same buttons — nothing is hidden, the board still scrolls sideways by finger too).

// The 5 columns, left → right, as the board draws them. `short` is the phone label.
export const PIPELINE_STAGES = [
  { id: "low",      title: "Low Stock",   short: "Low" },
  { id: "approval", title: "PO Approval", short: "Approve" },
  { id: "order",    title: "Make Order",  short: "Order" },
  { id: "followup", title: "Follow Up",   short: "Follow" },
  { id: "received", title: "Received",    short: "Received" },
];

// counts: { low, approval, order, followup, received } → the 5 stages with a safe whole-number count.
export function pipelineStageTabs(counts) {
  const c = counts && typeof counts === "object" ? counts : {};
  return PIPELINE_STAGES.map((s) => {
    const n = Number(c[s.id]);
    return { ...s, count: Number.isFinite(n) && n > 0 ? Math.floor(n) : 0 };
  });
}

// Which column is in view: the column whose left edge is nearest the board's scroll position.
// lefts = each column's offsetLeft (px, board coordinates), scrollLeft = the board's scroll, pad = the
// board's left padding (the first column sits at `pad` when scrollLeft is 0).
export function activeStageIndex(scrollLeft, lefts, pad = 0) {
  const list = Array.isArray(lefts) ? lefts.map(Number).filter(Number.isFinite) : [];
  if (!list.length) return 0;
  const x = (Number(scrollLeft) || 0) + (Number(pad) || 0);
  let best = 0, bestD = Infinity;
  list.forEach((l, i) => { const d = Math.abs(l - x); if (d < bestD) { bestD = d; best = i; } });
  return best;
}

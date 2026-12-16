// 2026-12-16 (owner 10:26, power-5 video ideas 1/2/4/5) — fast entry in the "Parameter Set Value"
// grid: Enter moves DOWN the same Speed column; at the column end, to the top of the next column.
// Shift+Enter goes back up (to the bottom of the previous column at the top). Enter never submits.
// UI only: no value, handler or data change.

/**
 * Pure: the next cell in column-major order.
 * cells: [{ row, col }] (any order), cur: { row, col }, back: Shift+Enter.
 * Returns the index into `cells` of the target, or -1 (no move: first / last cell, or cur unknown).
 */
export function tcGridNextIndex(cells, cur, back = false) {
  if (!Array.isArray(cells) || !cur) return -1;
  const order = cells.map((c, i) => ({ ...c, i })).sort((a, b) => (a.col - b.col) || (a.row - b.row));
  const at = order.findIndex((c) => c.row === cur.row && c.col === cur.col);
  if (at < 0) return -1;
  const to = at + (back ? -1 : 1);
  return to >= 0 && to < order.length ? order[to].i : -1;
}

const isGridInput = (el) => !!el && el.tagName === "INPUT" && !["checkbox", "radio", "date", "hidden"].includes(el.type) && !el.disabled;

/** onKeyDown for a parameter <table> (or the box that holds one table): Enter / Shift+Enter move focus along the columns. */
export function tcGridKeyDown(e) {
  if (e.key !== "Enter" || e.altKey || e.ctrlKey || e.metaKey || e.nativeEvent?.isComposing) return;
  const el = e.target;
  if (!isGridInput(el)) return;
  e.preventDefault(); // Enter never submits from the grid
  const table = e.currentTarget;
  const td = el.closest("td");
  const tr = td && td.parentElement;
  if (!table || !td || !tr) return;
  const inputs = [];
  const cells = [];
  table.querySelectorAll("tbody td").forEach((cell) => {
    const r = cell.parentElement.rowIndex;
    cell.querySelectorAll("input").forEach((inp, k) => {
      if (!isGridInput(inp)) return;
      inputs.push(inp);
      cells.push({ row: r * 10 + k, col: cell.cellIndex });
    });
  });
  const k = Array.from(td.querySelectorAll("input")).filter(isGridInput).indexOf(el);
  const next = tcGridNextIndex(cells, { row: tr.rowIndex * 10 + k, col: td.cellIndex }, e.shiftKey);
  if (next < 0) return;
  const target = inputs[next];
  target.focus();
  try { target.select(); } catch { /* some input types cannot select */ }
}

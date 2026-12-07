// PR #524 watcher blocker — handleUpdateStock must never loop on the C-8 live re-check.
// actualDelta is rounded to 4 decimals; with a stock of more than 4 decimals (7.12345, possible
// via Add Item opening stock or an Excel import) an issue of 2 gave actualDelta -1.9999 ≠ -2, so
// the old guard re-read the live stock and recursed for ever. These tests run the REAL
// handleUpdateStock source cut out of src/app/App.jsx, with stubbed dependencies, in Supabase
// mode. A bounded fetch stub throws after 5 reads so the old infinite loop fails instead of hanging.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync(new URL("../src/app/App.jsx", import.meta.url), "utf8");
const start = app.indexOf("const handleUpdateStock = async");
const end = app.indexOf("// ── BOM / Outward handlers ──", start);
assert.ok(start > 0 && end > start, "handleUpdateStock found in App.jsx");
const SRC = app.slice(start, end);

const { roundQty, recomputeStatus } = await import("../src/shared/format.js");
const { needsLiveCheck, planAfterLiveRead } = await import("../src/utils/stockClampGuard.js");

function make({ stock, live = stock, supabase = true }) {
  const state = { items: { Mech: [{ code: "B1", name: "Bolt", stock, min: 1, trend: [stock], history: [] }] } };
  const itemsRef = { current: state.items };
  const rpc = [], errors = [];
  let reads = 0, reconciles = 0;
  const deps = {
    flashStockError: (m) => errors.push(m),
    fmtDate: () => "07 Dec 2026",
    itemsRef,
    roundQty, recomputeStatus,
    setItems: (fn) => { state.items = typeof fn === "function" ? fn(state.items) : fn; },
    isSupabaseEnabled: () => supabase,
    needsLiveCheck, planAfterLiveRead,
    fetchItemStock: async () => { reads += 1; if (reads > 5) throw new Error("live re-check loop: more than 5 reads"); return { ok: true, stock: typeof live === "function" ? live() : live }; },
    reconcileItems: () => { reconciles += 1; },
    updateStockAndHistory: async (cat, code, d) => { rpc.push(d); return { success: true }; },
    saveFailed: () => {},
    logAudit: () => {},
  };
  const names = Object.keys(deps);
  // eslint-disable-next-line no-new-func
  const handleUpdateStock = new Function(...names, `${SRC}\nreturn handleUpdateStock;`)(...names.map((n) => deps[n]));
  return { handleUpdateStock, state, rpc, errors, reads: () => reads, reconciles: () => reconciles };
}
const stockOf = (h) => h.state.items.Mech[0].stock;

for (const stock of [7.12345, 3.33333, 0.66667]) {
  test(`[GUARD] stock ${stock}: BOM short-line issue of what is on hand → no loop, at most one live read, one RPC`, async () => {
    const h = make({ stock });
    const issue = roundQty(Math.min(2, stock));          // BOM issues what is on hand for a short line
    const r = await h.handleUpdateStock("Mech", "B1", -issue, "BOM: M-10");
    assert.equal(r.success, true);
    assert.ok(h.reads() <= 1, `live reads ${h.reads()}`);
    assert.equal(h.rpc.length, 1);
    assert.ok(Math.abs(h.rpc[0] + issue) <= 0.00011, `RPC delta ${h.rpc[0]} for ${issue}`);
  });

  test(`[GUARD] stock ${stock}: pending give-all (two lines sharing the stock) → no loop, one RPC per line`, async () => {
    const h = make({ stock });
    const a = roundQty(stock / 2), b = roundQty(stock - a);
    const r1 = await h.handleUpdateStock("Mech", "B1", -a, "Fulfill: M-10");
    const r2 = await h.handleUpdateStock("Mech", "B1", -b, "Fulfill: M-10");
    assert.equal(r1.success && r2.success, true);
    assert.ok(h.reads() <= 2, `live reads ${h.reads()}`);
    assert.equal(h.rpc.length, 2);
  });

  for (const qty of [2, 5]) {
    test(`[GUARD] stock ${stock}: manual outward of ${qty} → terminates; full qty moved or refused, never a shrunk move`, async () => {
      const h = make({ stock });
      const r = await h.handleUpdateStock("Mech", "B1", -qty, "Manual Out");
      assert.ok(h.reads() <= 1, `live reads ${h.reads()}`);
      if (roundQty(stock - qty) < 0) {
        // genuinely short: one live read, refused, nothing sent
        assert.equal(r.success, false);
        assert.equal(h.rpc.length, 0);
        assert.match(h.errors[0], /in stock, \d+ requested — nothing was changed/);
        assert.equal(stockOf(h), stock, "screen stock untouched");
      } else {
        assert.equal(r.success, true);
        assert.equal(h.reads(), 0, "enough on screen: no extra read");
        assert.equal(h.rpc.length, 1);
        assert.ok(Math.abs(h.rpc[0] + qty) <= 0.00011, `RPC delta ${h.rpc[0]}`);
      }
    });
  }
}

test("[GUARD] another device added stock: exactly ONE live re-check, then the FULL qty moves", async () => {
  const h = make({ stock: 3.33333, live: 9.12345 });
  const r = await h.handleUpdateStock("Mech", "B1", -5, "Manual Out");
  assert.equal(r.success, true);
  assert.equal(h.reads(), 1);
  assert.equal(h.rpc.length, 1);
  // within the existing 4-decimal rounding of handleUpdateStock (pre-existing on main: a 5-decimal
  // stock rounds the applied delta by at most 0.0001) — never the old clamp to -3.33333.
  assert.ok(Math.abs(h.rpc[0] + 5) <= 0.00011, `RPC delta ${h.rpc[0]}`);
  assert.ok(Math.abs(stockOf(h) - 4.12345) <= 0.0002, `screen stock ${stockOf(h)}`);
});

test("[GUARD] the re-check is bounded even if the screen keeps disagreeing with the live read", async () => {
  // live answers "enough" but the item is not in the patched category (stale caller) — the recursive
  // call carries the rechecked flag, so it never reads again.
  const h = make({ stock: 0.66667, live: 50 });
  h.state.items = { Other: h.state.items.Mech };   // React state lost the category; itemsRef still has it
  const r = await h.handleUpdateStock("Mech", "B1", -2, "Manual Out");
  assert.ok(h.reads() <= 1, `live reads ${h.reads()}`);
  assert.equal(h.rpc.length, 1);
  assert.equal(typeof r.success, "boolean");
});

test("[LOCK] local mode: no live read, the clamp behaves as before", async () => {
  const h = make({ stock: 3.33333, supabase: false });
  const r = await h.handleUpdateStock("Mech", "B1", -5, "Manual Out");
  assert.equal(r.success, true);
  assert.equal(h.reads(), 0);
  assert.equal(h.rpc.length, 0);
  assert.equal(stockOf(h), 0);
});

test("[GUARD] stockClampGuard.js stays inside its layer (utils ↛ shared)", () => {
  const src = fs.readFileSync(new URL("../src/utils/stockClampGuard.js", import.meta.url), "utf8");
  assert.ok(!/from\s+["']\.\.\/shared\//.test(src));
});

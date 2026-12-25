// src/modules/inventory/PendingPage.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useRef, useMemo, useEffect } from "react";
import { LeadIcon, Glyph } from "../../shared/components/LeadIcon.jsx";
import { roundQty, countOf } from "../../shared/format.js";
import { STAGE_COLORS } from "../../shared/machineStages.js";
import { Topbar } from "../../shared/ui/Topbar.jsx";
import { pendingOrderStatus, pendingOrderLabel } from "../../utils/pendingOrderStatus.js";
import { allocateStock, pendingLineKey, wholeUnitsForSerial } from "./pendingAllocation.js";
import { cleanRows } from "../../utils/safeList.js";
import { displayDay } from "../../shared/displayDay.js";
import "./pending-stock.css";
import "./flow-pending-stock.css";   // Flow redesign (2026-12-24): layout, hierarchy and motion for this page
import { PartsArrivedPanel } from "./PartsArrivedPanel.jsx";   // 2026-12-16: Parts arrived for machines — Issue now
import { PageToastLive } from "../../shared/ui/PageToast.jsx";
import { toastIsBad } from "./toastTone.js";   // 2026-12-21 (owner 17:53, sweep fix 3)   // 2026-12-17: toast announced (aria-live) + above the phone bottom bar

// Read-only "when will it come" chip on a short line (owner, 5 Dec 2026:
// show only, never block). Colours: ok = green, warn = amber, bad = red.
const ORDER_TONE = { ok: "var(--fl-ok, #0B5D44)", warn: "var(--fl-warn, #8A5A00)", bad: "var(--fl-stuck, #B93420)" };
function OrderChip({ st }) {
  const { tone, text } = pendingOrderLabel(st);
  const c = ORDER_TONE[tone];
  return (
    <div className="mt-1">
      <span className="text-[9px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
            data-order-state={st.state}
            style={{ background: `color-mix(in srgb, ${c} 11%, transparent)`, color: c, border: `1px solid color-mix(in srgb, ${c} 29%, transparent)` }}>
        {text}
      </span>
    </div>
  );
}

// ─── PENDING PAGE ────────────────────────────────────────────────────────────

export function PendingPage({ pendingLog, onClearPending, onFulfillPending, onFulfillGroup, items, bomDefs, machineLog = [], handleUpdateStock, onNavigate = () => {}, canDo = () => true, outwardLog = [], pos = [], pendingJobs = [], onIssuePendingPart = null }) {
  const [viewBOM,  setViewBOM]  = useState(null);
  const [toast,    setToast]    = useState(null);
  // Pending-fulfill confirmation modal (2026-10-20). All three issue actions
  // — single row's "Give Material", a group's "Give All", and the global
  // "Issue All Available" — now route through this modal:
  //   { mode: "single" | "group" | "all",
  //     entries: [{ code, name, qty (= canIssue), unit, inv, category, bomKey, serialNo, issueId, pendingQty }, ...],
  //     title, criticalInputs: { [code]: {confirmed} | {serials[]} }, err }
  // Non-critical pending items still work exactly like before — the operator
  // just sees a one-click confirm. Critical items (migration 026, inv.isCritical)
  // get their configured input (Checkbox Confirmation / Serial Number Entry)
  // right in the same modal, and the main Confirm button stays disabled until
  // every critical row is ready. Partial availability is already baked into
  // each entry's `qty` (= min(pendingQty, liveStock)).
  const [confirmFulfill, setConfirmFulfill] = useState(null);

  // 2b71bbc — duplicate-submit guard for Give Material / Give All / Fulfill All.
  // Rapid double-clicks previously double-deducted stock; a sync-set ref blocks
  // re-entrance before React schedules the next render.
  const busyRef = useRef(false);
  const [issuing, setIssuing] = useState(false);
  // Held until the issue really finishes (the handlers are async), not a fixed delay.
  const guardedFulfill = (fn) => async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setIssuing(true);
    try { await fn(); } finally { busyRef.current = false; setIssuing(false); }
  };

  // perf/smooth-ops (2026-12-14): built once per `items`, not on every render (typing in the
  // confirm modal re-ran this for every pending line x every item). Same first-match lookup.
  const allFlat  = useMemo(() => Object.entries(items).flatMap(([cat, list]) => list.map((i) => ({ ...i, category: cat }))), [items]);
  const pendingItemByCode = useMemo(() => {
    const m = new Map();
    for (const i of allFlat) if (!m.has(i.code)) m.set(i.code, i);
    return m;
  }, [allFlat]);
  const findItem = (code) => pendingItemByCode.get(code);

  // 2026-12-15 — Esc closes the top popup: the confirmation first, then View BOM. The app
  // shell leaves Esc to each popup ("modals/drawers have their own Esc handlers", App.jsx);
  // these two had none, so a keyboard user was stuck behind the backdrop. Never while an
  // issue is saving (busyRef), so the confirm popup cannot vanish mid-issue.
  useEffect(() => {
    if (!confirmFulfill && !viewBOM) return undefined;
    const h = (e) => {
      if (e.key !== "Escape") return;
      if (confirmFulfill) { if (!busyRef.current) setConfirmFulfill(null); return; }
      setViewBOM(null);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [confirmFulfill, viewBOM]);

  const showToast = (text, sub, type = "success") => {
    setToast({ text, sub, type });
    setTimeout(() => setToast(null), 3200);
  };

  // Enrich with live stock + propagate critical-item metadata from Item Master
  // so the confirmation modal can render the right input per line without a
  // second lookup. inv may be null for soft-deleted items — treat them as
  // non-critical so the operator isn't blocked on a stale master-data row.
  const { enriched, groups } = useMemo(() => {
  const base = pendingLog.map((p) => {
    const inv       = findItem(p.code);
    const liveStock = inv?.stock ?? 0;
    return {
      ...p, liveStock,
      unit: p.unit || inv?.unit || "—",
      category: inv?.category || p.category || "Other",
      inv,
      isCritical:       !!(inv && inv.isCritical),
      outwardInputType: inv?.outwardInputType || "checkbox",
    };
  });

  // Display order = machines in order of first appearance, lines within each.
  // Live stock is shared across the lines in that order (allocateStock), so a
  // part short for two machines is "Ready" only for the first one it covers.
  const orderMap = {};
  base.forEach((e) => {
    const key = String(e.issueId ?? `${e.bomKey}-${e.date}`);
    (orderMap[key] = orderMap[key] || []).push(e);
  });
  const enriched = allocateStock(Object.values(orderMap).flat());

  // Group by issueId, carry serialNo from the entry
  const groupMap = {};
  enriched.forEach((e) => {
    const key = String(e.issueId ?? `${e.bomKey}-${e.date}`);
    if (!groupMap[key]) {
      groupMap[key] = {
        key, bomKey: e.bomKey, bomLabel: e.bomLabel || e.bomKey,
        serialNo: e.serialNo || "", date: e.date,
        issueId: e.issueId, items: [],
      };
    }
    groupMap[key].items.push(e);
  });
  const groups = Object.values(groupMap);
  return { enriched, groups };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingLog, pendingItemByCode]);

  // Machine Tracker lookup by issueId for stage info
  const machineByIssue = useMemo(() => Object.fromEntries(
    machineLog.filter((m) => m.issueId).map((m) => [String(m.issueId), m])
  ), [machineLog]);

  const totalPending = roundQty(enriched.reduce((s, e) => s + (Number(e.pendingQty) || 0), 0));
  const availN       = enriched.filter((e) => e.canIssue > 0).length;

  const getGroupStatus = (g) => {
    if (g.items.every((e) => e.avail === "none")) return "waiting";
    if (g.items.every((e) => e.avail === "full"))  return "ready";
    return "partial";
  };

  // ─── Build the modal payload for each of the three issue actions ──────────
  // Every action goes through the same confirmation modal; the only difference
  // is what sits in `entries`. The modal does the critical-item gating; the
  // underlying commit is a plain call to onFulfillPending / onFulfillGroup (so
  // existing stock-movement, partial-qty, auto-complete, and audit paths are
  // reused verbatim).
  // Serial-entry items are issued in whole units only: floor the qty, drop a
  // line that has less than one whole unit, and tell the operator why.
  const prepEntries = (list) => {
    const notes = [];
    const out = [];
    (list || []).forEach((e) => {
      const r = wholeUnitsForSerial(e);
      if (r.note) notes.push(r.note);
      if (r.entry.canIssue > 0) out.push(r.entry);
    });
    return { entries: out, notes };
  };
  const openGiveMaterial = (rawEntry) => {
    if (rawEntry.canIssue <= 0) return;
    const { entries: [entry], notes } = prepEntries([rawEntry]);
    if (!entry) { showToast("Nothing to issue", notes[0] || "", "error"); return; }
    setConfirmFulfill({
      mode: "single",
      entries: [entry],
      notes,
      title: `Issue ${entry.canIssue} ${entry.unit} — ${entry.name}`,
      subtitle: `${entry.bomKey}${entry.serialNo ? ` · S/N ${entry.serialNo}` : ""}`,
      criticalInputs: {},
      err: "",
    });
  };
  const openGiveAllForGroup = (group) => {
    const { entries: available, notes } = prepEntries(group.items.filter((e) => e.canIssue > 0));
    if (available.length === 0) { if (notes.length) showToast("Nothing to issue", notes[0], "error"); return; }
    setConfirmFulfill({
      mode: "group",
      entries: available,
      notes,
      group,
      title: `Issue ${available.length} item${available.length > 1 ? "s" : ""} for ${group.bomKey}`,
      subtitle: group.serialNo ? `S/N ${group.serialNo} · ${group.bomLabel}` : group.bomLabel,
      criticalInputs: {},
      err: "",
    });
  };
  const openFulfillAll = () => {
    // canIssue is already shared out per code in display order (allocateStock),
    // so Issue All never gives the same stock to two machines.
    const { entries: available, notes } = prepEntries(enriched.filter((e) => e.canIssue > 0));
    if (available.length === 0) { if (notes.length) showToast("Nothing to issue", notes[0], "error"); return; }
    setConfirmFulfill({
      mode: "all",
      entries: available,
      notes,
      title: `Issue All Available (${available.length})`,
      subtitle: `${groups.length} machine${groups.length !== 1 ? "s" : ""} affected`,
      criticalInputs: {},
      err: "",
    });
  };

  // Feature 2 — set of all serial numbers already issued historically.
  const usedSerialsInHistory = useMemo(() => {
    const set = new Set();
    (outwardLog || []).forEach((rec) => {
      (rec.items || []).forEach((line) => {
        if (line?.criticalInput?.type === "serial") {
          (line.criticalInput.serials || []).forEach((s) => { if (s) set.add(String(s).toLowerCase().trim()); });
        }
      });
    });
    return set;
  }, [outwardLog]);

  // Validate a single critical row in the modal.
  const isCriticalRowReady = (entry, state) => {
    const type = entry.outwardInputType === "serial" ? "serial" : "checkbox";
    const s = state || {};
    if (type === "checkbox") return !!s.confirmed;
    const serials = (s.serials || []).map((x) => (x || "").trim()).filter(Boolean);
    const unique  = new Set(serials.map((x) => x.toLowerCase()));
    if (serials.length !== entry.canIssue || unique.size !== serials.length) return false;
    // Feature 2 — block serials already used in outward history.
    if (serials.some((x) => usedSerialsInHistory.has(x.toLowerCase()))) return false;
    return true;
  };
  const criticalRowsOf = (cf) => (cf?.entries || []).filter((e) => e.isCritical);
  const allCriticalReady = (cf) => criticalRowsOf(cf).every((e) => isCriticalRowReady(e, (cf.criticalInputs || {})[pendingLineKey(e)]));

  // ─── Commit the fulfillment after modal confirm ───────────────────────────
  // Reuses onFulfillPending / onFulfillGroup — the authoritative handlers that
  // own stock movement, pending-row reduction (partial-safe), auto-complete,
  // and audit emission. criticalInput travels along for the audit trail.
  const commitConfirm = guardedFulfill(async () => {
    if (!confirmFulfill) return;
    const { mode, entries, group, criticalInputs } = confirmFulfill;
    if (!allCriticalReady(confirmFulfill)) {
      const missing = criticalRowsOf(confirmFulfill)
        .filter((e) => !isCriticalRowReady(e, (criticalInputs || {})[pendingLineKey(e)]))
        .map((e) => e.name).join(", ");
      setConfirmFulfill((prev) => prev ? { ...prev, err: `Confirm each critical item: ${missing}` } : prev);
      return;
    }
    const buildCriticalInput = (entry) => {
      if (!entry.isCritical) return null;
      const type  = entry.outwardInputType === "serial" ? "serial" : "checkbox";
      const state = (criticalInputs || {})[pendingLineKey(entry)] || {};
      if (type === "checkbox") return { type, confirmed: !!state.confirmed };
      const serials = (state.serials || []).map((x) => (x || "").trim()).filter(Boolean);
      return { type, serials };
    };

    // Wait for each issue and report what really happened (issued qty or
    // failure) — never a "Fully fulfilled" the handler did not confirm.
    const run = async (fn) => {
      try { return (await fn()) || { success: false, issuedQty: 0 }; }
      catch (err) { return { success: false, issuedQty: 0, error: err?.message }; }
    };
    const unitOf = (list) => { const u = [...new Set(list.map((e) => e.unit))]; return u.length === 1 ? ` ${u[0]}` : ""; };
    if (mode === "single") {
      const e = entries[0];
      const r = await run(() => onFulfillPending(e, e.canIssue, buildCriticalInput(e)));
      if (!r.success) {
        showToast(`Could not issue ${e.name}`, r.error || "Stock was not moved. The line is still pending.", "error");
      } else if (r.duplicate) {
        // 2026-12-23 (fix/atomic-retry-key): an earlier press already gave it (its answer was lost).
        showToast(`Already saved — ${e.name}`, "No stock moved again");
      } else {
        const rem = roundQty((Number(r.remaining ?? (e.pendingQty - r.issuedQty))) || 0);
        showToast(
          `Issued ${roundQty(r.issuedQty)} ${e.unit} — ${e.name}`,
          rem > 0 ? `${rem} ${e.unit} still pending` : "Fully fulfilled"
        );
      }
    } else {
      // Fan out per machine so the group handler batches by issueId correctly.
      const byIssue = {};
      const list = mode === "group"
        ? [{ issueId: group?.issueId, items: entries.map((e) => ({ ...e, criticalInput: buildCriticalInput(e) })) }]
        : (() => {
            entries.forEach((e) => {
              const key = String(e.issueId || `${e.bomKey}::${e.date}`);
              if (!byIssue[key]) byIssue[key] = { issueId: e.issueId, bomKey: e.bomKey, items: [] };
              byIssue[key].items.push({ ...e, criticalInput: buildCriticalInput(e) });
            });
            return Object.values(byIssue);
          })();
      let okLines = 0, failedLines = 0, qty = 0, dup = false;
      for (const g of list) {
        if (onFulfillGroup && g.issueId) {
          const r = await run(() => onFulfillGroup(g.issueId, g.items));
          const n = r.issuedLines ?? (r.success ? g.items.length : 0);
          okLines += n; failedLines += g.items.length - n; qty += Number(r.issuedQty) || 0; dup = dup || !!r.duplicate;
        } else {
          for (const e of g.items) {
            const r = await run(() => onFulfillPending(e, e.canIssue, e.criticalInput));
            if (r.success) { okLines += 1; qty += Number(r.issuedQty) || 0; if (r.duplicate) dup = true; } else failedLines += 1;
          }
        }
      }
      const where = mode === "group"
        ? (group?.serialNo ? `${group.bomKey} · S/N: ${group.serialNo}` : (group?.bomKey || ""))
        : `${list.length} machine${list.length !== 1 ? "s" : ""}`;
      if (okLines === 0) {
        showToast("Nothing was issued", `${failedLines} line${failedLines !== 1 ? "s" : ""} failed — still pending`, "error");
      } else {
        showToast(
          `Issued ${okLines} line${okLines !== 1 ? "s" : ""} (${roundQty(qty)}${unitOf(entries)}) — ${where}`,
          (failedLines > 0 ? `${failedLines} line${failedLines !== 1 ? "s" : ""} failed — still pending` : "All selected lines issued")
            + (dup ? " · Some lines were already saved — no stock moved again" : ""),
          failedLines > 0 ? "error" : "success"
        );
      }
    }
    setConfirmFulfill(null);
  });

  const AC = { full: "var(--fl-ok, #0B5D44)", partial: "var(--fl-warn, #8A5A00)", none: "var(--fl-stuck, #B93420)" };
  const AL = { full: "Ready",   partial: "Partial Stock", none: "Waiting" };

  // BOM View Modal
  const BOMModal = viewBOM && bomDefs?.[viewBOM] ? (() => {
    const bom = bomDefs[viewBOM];
    const bomItems = cleanRows(bom.items).map(({ code, qty }) => {   // 2026-12-09 (H2): null-safe
      const inv = findItem(code); const ok = inv && inv.stock >= qty;
      return { code, qty, inv, ok };
    });
    return (
      <div className="modal-backdrop fk fixed inset-0 z-[80] flex items-center justify-center" style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}>
        <div role="dialog" aria-modal="true" aria-label={`BOM ${viewBOM}`} className="bg-white rounded-2xl w-full max-w-lg mx-4 overflow-hidden" style={{ border: "1px solid var(--border-rim)", boxShadow: "0 32px 80px rgb(var(--fl-shade, 16 35 28) / 0.18)", animation: "slideUp 0.25s ease both" }}>
          <div className="flex items-center justify-between px-6 py-4" style={{ borderBottom: "1px solid var(--fl-line, #C3CFC7)", background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)" }}>
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-lg flex items-center justify-center text-[10px] font-black text-slate-900 flex-shrink-0"
                   style={{ background: `color-mix(in srgb, ${bom.color} 19%, transparent)`, border: `1px solid color-mix(in srgb, ${bom.color} 47%, transparent)` }}>{viewBOM}</div>
              <div>
                <div className="text-sm font-bold text-slate-900">{viewBOM} — {bom.label}</div>
                <div className="text-[11px] text-slate-500">{countOf(bomItems.length, "component")}</div>
              </div>
            </div>
            <button onClick={() => setViewBOM(null)} aria-label="Close" className="text-slate-500 hover:text-slate-900 text-base transition-colors">✕</button>
          </div>
          <div className="p-5 max-h-[65vh] overflow-y-auto space-y-2">
            <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide mb-3">Components — live stock</div>
            {bomItems.map(({ code, qty, inv, ok }) => (
              <div key={code} className="flex items-center gap-3 px-3 py-2.5 rounded-lg"
                   style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: `1px solid ${ok ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)" : "color-mix(in srgb, var(--fl-stuck, #B93420) 30%, transparent)"}` }}>
                <div className="flex-1 min-w-0">
                  <div className="text-[11px] font-semibold text-slate-900 truncate">{inv?.name || code}</div>
                  <div className="text-[9px] font-mono text-slate-500 mt-0.5">{code} · {qty} {inv?.unit || "—"} / unit</div>
                </div>
                <div className="text-right flex-shrink-0 mr-2">
                  <div className="text-[11px] font-bold font-mono tabular-nums" style={{ color: ok ? "var(--fl-ok, #0B5D44)" : "var(--fl-stuck, #B93420)" }}>{inv?.stock ?? 0} {inv?.unit || ""}</div>
                  <div className="text-[9px] text-slate-600">in stock</div>
                </div>
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                      style={{ background: ok ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 18%, transparent)" : "color-mix(in srgb, var(--fl-stuck, #B93420) 18%, transparent)", color: ok ? "var(--fl-ok, #0B5D44)" : "var(--fl-stuck, #B93420)", border: `1px solid ${ok ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)" : "color-mix(in srgb, var(--fl-stuck, #B93420) 30%, transparent)"}` }}>
                  {ok ? "OK" : "Low"}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  })() : null;

  return (
    <div className="fk fk-pending flex-1 overflow-y-auto">
      <PageToastLive>{toast && (
        <div className="page-toast fixed bottom-6 right-6 z-[60] flex items-center gap-3 px-5 py-3.5 rounded-2xl"
             style={{ background: "var(--surface-raised)", border: `1px solid ${toastIsBad(toast.type) ? "color-mix(in srgb, var(--fl-stuck, #B93420) 59%, transparent)" : "color-mix(in srgb, var(--fl-ok, #0B5D44) 59%, transparent)"}`, boxShadow: "0 20px 60px rgb(var(--fl-shade, 16 35 28) / 0.14)", animation: "slideUp 0.3s ease both" }}
             data-toast-tone={toastIsBad(toast.type) ? "error" : "success"}>{/* 2026-12-21 (owner 17:53, sweep fix 3): "urgent" / "warning" are errors too (toastTone.js) */}
          <span className="text-lg">{toastIsBad(toast.type) ? "⚠️" : "✅"}</span>
          <div>
            <div className="text-xs font-bold text-slate-900">{toast.text}</div>
            <div className="text-xs text-slate-500 mt-0.5">{toast.sub}</div>
          </div>
          <button onClick={() => setToast(null)} aria-label="Close message" className="ml-2 text-slate-600 hover:text-slate-500 text-xs">✕</button>
        </div>
      )}</PageToastLive>

      {BOMModal}

      {/* ── Pending Stock Confirmation popup (2026-10-20) ──────────────────
          Confirms every issue action from Pending Stock. Non-critical rows
          need just a click; critical rows (migration 026) require the
          operator's configured Checkbox Confirmation or Serial Number Entry
          per unit before the Confirm button enables. Partial-availability
          is baked in: entry.canIssue == min(pendingQty, liveStock). Any
          unissued qty remains in pendingLog (handled by onFulfillPending).
          Reuses onFulfillPending / onFulfillGroup — the same engine used by
          BOM Outward — so stock, item_history, audit, and auto-complete
          all go through one proven code path. */}
      {confirmFulfill && (() => {
        const cf = confirmFulfill;
        const criticalRows = criticalRowsOf(cf);
        const nonCriticalRows = (cf.entries || []).filter((e) => !e.isCritical);
        const ready = allCriticalReady(cf);
        // Keyed per pending line (pendingLineKey), not per item code, so two
        // machines short of the same part each get their own serials / checkbox.
        const setLine = (lineKey, patch) => setConfirmFulfill((prev) => prev ? {
          ...prev,
          err: "",
          criticalInputs: { ...(prev.criticalInputs || {}), [lineKey]: { ...((prev.criticalInputs || {})[lineKey] || {}), ...patch } },
        } : prev);
        return (
          <div className="modal-backdrop fk fixed inset-0 z-[85] flex items-center justify-center p-4"
               style={{ background: "rgb(var(--fl-shade, 16 35 28) / .55)", backdropFilter: "none" }}
               onClick={(e) => e.target === e.currentTarget && setConfirmFulfill(null)}>
            <div role="dialog" aria-modal="true" aria-label="Pending Stock Confirmation" className="w-full max-w-2xl rounded-2xl overflow-hidden flex flex-col"
                 style={{ maxHeight: "90vh", background: "var(--surface-elevated)",
                          border: `1px solid ${criticalRows.length ? "color-mix(in srgb, var(--fl-amber, #FFB31A) 65%, transparent)" : "color-mix(in srgb, var(--fl-ok, #0B5D44) 52%, transparent)"}`,
                          boxShadow: "0 40px 100px rgb(var(--fl-shade, 16 35 28) / 0.22)" }}>
              {/* Header */}
              <div className="px-6 py-4 border-b border-slate-200 flex items-start justify-between flex-shrink-0"
                   style={{ background: criticalRows.length
                     ? "color-mix(in srgb, var(--fl-amber, #FFB31A) 25%, transparent)"
                     : "color-mix(in srgb, var(--fl-ok, #0B5D44) 22%, transparent)" }}>
                <div>
                  <div className="text-sm font-black text-slate-900 flex items-center gap-2">
                    {criticalRows.length ? "🔒" : "✅"} Pending Stock Confirmation
                  </div>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {cf.title}{cf.subtitle ? ` · ${cf.subtitle}` : ""}
                  </div>
                </div>
                <button onClick={() => setConfirmFulfill(null)} aria-label="Close"
                        className="w-7 h-7 rounded-lg bg-slate-50 hover:bg-red-500/20 hover:text-red-400 text-slate-500 transition-all flex items-center justify-center text-xs font-bold">
                  ✕
                </button>
              </div>

              {/* Body */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {(cf.notes || []).length > 0 && (
                  <div className="rounded-lg px-3 py-2 text-[11px] font-semibold space-y-1" data-testid="pending-serial-note"
                       style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 14%, transparent)", color: "var(--fl-warn, #8A5A00)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 39%, transparent)" }}>
                    {cf.notes.map((n, i) => <div key={i}>{n}</div>)}
                  </div>
                )}
                {/* Critical items — require configured input */}
                {criticalRows.length > 0 && (
                  <div className="space-y-2">
                    <div className="text-[10px] font-black uppercase tracking-wider" style={{ color: "var(--fl-warn, #8A5A00)" }}>
                      Critical items — {criticalRows.length} line{criticalRows.length === 1 ? "" : "s"} need confirmation
                    </div>
                    {criticalRows.map((entry) => {
                      const type   = entry.outwardInputType === "serial" ? "serial" : "checkbox";
                      const lineKey = pendingLineKey(entry);
                      const state  = (cf.criticalInputs || {})[lineKey] || {};
                      const rowReady = isCriticalRowReady(entry, state);
                      return (
                        <div key={`crit-${lineKey}`}
                             className="rounded-xl px-4 py-3"
                             style={{ background: rowReady ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 11%, transparent)" : "color-mix(in srgb, var(--fl-amber, #FFB31A) 8%, transparent)",
                                      border: `1px solid ${rowReady ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 46%, transparent)" : "color-mix(in srgb, var(--fl-amber, #FFB31A) 36%, transparent)"}` }}>
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-[12px] font-bold text-slate-900">{entry.name}</span>
                            <span className="text-[10px] font-mono text-slate-500">{entry.code}</span>
                            <span className="text-[10px] font-bold" style={{ color: rowReady ? "var(--fl-ok, #0B5D44)" : "var(--fl-warn, #8A5A00)" }}>
                              {entry.canIssue} {entry.unit}
                            </span>
                            {entry.canIssue < entry.pendingQty && (
                              <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                                    style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 22%, transparent)", color: "var(--fl-warn, #8A5A00)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 39%, transparent)" }}>
                                partial · {roundQty(entry.pendingQty - entry.canIssue)} {entry.unit} will stay pending
                              </span>
                            )}
                            <span className="ml-auto text-[9px] font-black uppercase tracking-wider"
                                  style={{ color: rowReady ? "var(--fl-ok, #0B5D44)" : "var(--fl-warn, #8A5A00)" }}>
                              {rowReady ? "✓ Confirmed" : type === "serial" ? "Serial Number Entry" : "Checkbox Confirmation"}
                            </span>
                          </div>
                          {type === "checkbox" ? (
                            <label className="mt-2.5 flex items-start gap-2 cursor-pointer">
                              <input type="checkbox" checked={!!state.confirmed}
                                     onChange={(e) => setLine(lineKey, { confirmed: e.target.checked })}
                                     className="accent-emerald-500 w-4 h-4 mt-0.5" />
                              <span className="text-[11px] text-slate-500 leading-relaxed">
                                I confirm this critical item has been physically verified for all {entry.canIssue} unit(s).
                              </span>
                            </label>
                          ) : (
                            <>
                              <div className="text-[10px] text-slate-500 mt-2 mb-1.5">
                                Enter one unique serial number per unit ({entry.canIssue} required):
                              </div>
                              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                                {Array.from({ length: entry.canIssue }).map((_, idx) => {
                                  const val = (state.serials && state.serials[idx]) || "";
                                  const alreadyUsed = val.trim() && usedSerialsInHistory.has(val.toLowerCase().trim());
                                  const dupeInBatch = val.trim() && (state.serials || []).filter((s, i) => i !== idx && s && s.toLowerCase().trim() === val.toLowerCase().trim()).length > 0;
                                  return (
                                    <div key={idx} className="flex flex-col gap-0.5">
                                      <input value={val}
                                             onChange={(e) => {
                                               const next = (state.serials || []).slice();
                                               next[idx] = e.target.value;
                                               setLine(lineKey, { serials: next });
                                             }}
                                             placeholder={`Serial no. ${idx + 1}`}
                                             className="bg-slate-50 rounded-md px-2 py-1.5 text-[11px] text-slate-900 outline-none modal-input"
                                             style={{ fontFamily: "'Inter',system-ui,sans-serif",
                                                      border: (alreadyUsed || dupeInBatch) ? "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 70%, transparent)" : "1px solid var(--fl-line, #C3CFC7)" }} />
                                      {alreadyUsed && <span className="text-[9px] text-red-400 font-semibold">Already issued</span>}
                                      {dupeInBatch && !alreadyUsed && <span className="text-[9px] text-amber-700 font-semibold">Duplicate in list</span>}
                                    </div>
                                  );
                                })}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Non-critical items — plain confirmation list */}
                {nonCriticalRows.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">
                      {criticalRows.length ? "Also issuing" : "Items to issue"} — {nonCriticalRows.length} line{nonCriticalRows.length === 1 ? "" : "s"}
                    </div>
                    {nonCriticalRows.map((entry) => (
                      <div key={`nc-${pendingLineKey(entry)}`}
                           className="rounded-lg px-3 py-2 flex items-center gap-2 flex-wrap"
                           style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", border: "1px solid var(--fl-line, #C3CFC7)" }}>
                        <span className="text-[11px] font-semibold text-slate-900">{entry.name}</span>
                        <span className="text-[9px] font-mono text-slate-600">{entry.code}</span>
                        {cf.mode === "all" && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                                style={{ background: "color-mix(in srgb, var(--fl-action, #0B5D44) 18%, transparent)", color: "var(--fl-action-ink, #0B5D44)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 33%, transparent)" }}>
                            {entry.bomKey}{entry.serialNo ? ` · ${entry.serialNo}` : ""}
                          </span>
                        )}
                        <span className="ml-auto text-[10px] font-bold font-mono text-green-400">
                          {entry.canIssue} {entry.unit}
                        </span>
                        {entry.canIssue < entry.pendingQty && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full"
                                style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 18%, transparent)", color: "var(--fl-warn, #8A5A00)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 39%, transparent)" }}>
                            partial
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {cf.err && (
                  <div className="text-[11px] font-bold px-3 py-2 rounded-md"
                       style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 14%, transparent)", color: "var(--fl-stuck, #B93420)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 39%, transparent)" }}>
                    <LeadIcon e="⚠" />{cf.err}
                  </div>
                )}
              </div>

              {/* Footer */}
              <div className="px-5 py-3 border-t border-slate-200 flex items-center justify-between flex-shrink-0"
                   style={{ background: "var(--fl-bg, #E9EEEA)" }}>
                <div className="text-[10px] text-slate-500">
                  {criticalRows.length
                    ? "Non-critical items in this list are issued automatically on confirm."
                    : "Stock, item history, and audit log update on confirm."}
                </div>
                <div className="flex gap-2">
                  <button onClick={() => setConfirmFulfill(null)}
                          className="text-[11px] font-bold px-3 py-1.5 rounded-lg text-slate-400 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all">
                    Cancel
                  </button>
                  <button onClick={commitConfirm} disabled={!ready || issuing}
                          className="text-xs font-black text-slate-900 px-4 py-1.5 rounded-lg transition-all disabled:opacity-50 disabled:cursor-not-allowed"
                          style={{ background: !ready ? "var(--fl-muted, #4C6057)" : "var(--fl-action, #0B5D44)",
                                   boxShadow: !ready ? "none" : "none", color: "var(--fl-on-action, #FFFFFF)" }}>
                    {!ready ? "🔒 Complete Confirmations" : issuing ? "Issuing…" : "✓ Confirm & Issue"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      <Topbar title="Pending Stock" subtitle="BOM shortfall tracking — linked with Machine Tracker and Item Master" />

      <div className="fk-body p-6 space-y-5">
        <p className="fk-help fk-rise">Parts that machines are still waiting for. When stock arrives, press Give Material to hand it over.</p>

        {/* 2026-12-16 — Stores-owed parts that are in stock again, with the existing Issue now (read-only list) */}
        <PartsArrivedPanel jobs={pendingJobs} machines={machineLog} items={items} onIssue={onIssuePendingPart} canDo={canDo} onToast={showToast} />

        {/* Summary */}
        <div className="fk-pkpis grid grid-cols-3 gap-4">
          <div className="pending-kpi p-5 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-amber, #FFB31A) 11%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-amber, #FFB31A) 30%, transparent)" }}>
            <div className="text-[9px] font-bold text-amber-600 uppercase tracking-[0.08em] mb-1">Pending Machines</div>
            <div className="text-4xl font-black text-amber-700 mb-1">{groups.length}</div>
            <div className="text-[10px] text-slate-500">builds with shortfalls</div>
          </div>
          <div className="pending-kpi p-5 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-stuck, #B93420) 11%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-stuck, #B93420) 30%, transparent)" }}>
            <div className="text-[9px] font-bold text-red-500 uppercase tracking-[0.08em] mb-1">Missing Items</div>
            <div className="text-4xl font-black text-red-400 mb-1">{enriched.length}</div>
            <div className="text-[10px] text-slate-500">{totalPending} total units pending</div>
          </div>
          <div className="pending-kpi p-5 rounded-xl" style={{ background: "color-mix(in srgb, var(--fl-ok, #0B5D44) 11%, transparent)", border: "1px solid color-mix(in srgb, var(--fl-ok, #0B5D44) 30%, transparent)" }}>
            <div className="text-[9px] font-bold text-green-500 uppercase tracking-[0.08em] mb-1">Can Issue Now</div>
            <div className="text-4xl font-black text-green-400 mb-1">{availN}</div>
            <div className="text-[10px] text-slate-500">items with stock available</div>
          </div>
        </div>

        {groups.length === 0 ? (
          <div className="fk-empty fk-rise bg-white border border-slate-200 rounded-xl py-20 text-center">
            <div className="empty-glyph text-5xl mb-4" data-tone="ok"><Glyph e="✅" size={30} /></div>
            <div className="text-sm font-bold text-slate-900 mb-2">No Pending Materials</div>
            <div className="text-[11px] text-slate-500">All BOM issues are fully fulfilled. Issue a BOM from Outward to track shortfalls here.</div>
          </div>
        ) : (
          <>
            <div className="fk-bar fk-rise flex items-center justify-between" style={{ "--n": 2 }}>
              <div className="text-[11px] text-slate-500">
                <span className="font-bold text-slate-900">{groups.length}</span> machine{groups.length !== 1 ? "s" : ""} waiting ·{" "}
                <span className="font-bold text-amber-700">{countOf(enriched.length, "item")}</span> pending
              </div>
              <div className="flex items-center gap-2">
                {availN > 0 && canDo("pending","fulfill") && (
                  <button onClick={openFulfillAll}
                          className="fk-primary text-[11px] font-bold text-slate-900 px-4 py-1.5 rounded-lg transition-all"
                          style={{ background: "var(--fl-action, #0B5D44)", boxShadow: "0 1px 2px rgb(var(--fl-shade, 16 35 28) / 0.14)", color: "var(--fl-on-action, #FFFFFF)" }}>
                    ✓ Issue All Available ({availN})
                  </button>
                )}
                {canDo("pending","clear") && (
                  <button onClick={onClearPending}
                          className="text-[10px] font-bold text-slate-500 hover:text-red-400 transition-colors px-2 py-1.5">
                    Clear All
                  </button>
                )}
              </div>
            </div>

            <div className="space-y-4">
              {groups.map((group) => {
                const gStatus   = getGroupStatus(group);
                const gCanN     = group.items.filter((e) => e.canIssue > 0).length;
                const gSC       = gStatus === "ready" ? "var(--fl-ok, #0B5D44)" : gStatus === "partial" ? "var(--fl-warn, #8A5A00)" : "var(--fl-stuck, #B93420)";
                const gLabel    = gStatus === "ready" ? "All Ready" : gStatus === "partial" ? "Partially Available" : "Awaiting Stock";
                const machine   = machineByIssue[String(group.issueId)] || null;
                const stageColor = machine ? (STAGE_COLORS[machine.stage] || "var(--fl-info, #0F4C5C)") : "var(--fl-info, #0F4C5C)";
                const bom        = bomDefs?.[group.bomKey];

                return (
                  <div key={group.key} className="fk-group fk-rise bg-white border border-slate-200 rounded-xl overflow-hidden" style={{ "--n": 3 }}>

                    {/* Group header */}
                    <div className="px-5 py-4" style={{ background: "color-mix(in srgb, var(--fl-ink, #10231C) 3%, transparent)", borderBottom: "1px solid var(--fl-line, #C3CFC7)" }}>
                      <div className="flex items-center gap-4 flex-wrap">
                        {/* BOM badge */}
                        <div className="fk-tile w-11 h-11 rounded-xl flex items-center justify-center text-[11px] font-black text-slate-900 flex-shrink-0"
                             style={{ background: `color-mix(in srgb, ${(bom?.color || "var(--fl-amber, #FFB31A)")} 19%, transparent)`, border: `1px solid color-mix(in srgb, ${(bom?.color || "var(--fl-amber, #FFB31A)")} 44%, transparent)` }}>
                          {group.bomKey}
                        </div>

                        {/* Machine identity */}
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold text-slate-900">{group.bomLabel}</span>
                            {group.serialNo && (
                              <span className="text-[10px] font-bold font-mono px-2 py-0.5 rounded-full"
                                    style={{ background: "color-mix(in srgb, var(--fl-action, #0B5D44) 22%, transparent)", color: "var(--fl-action-ink, #0B5D44)", border: "1px solid color-mix(in srgb, var(--fl-action, #0B5D44) 33%, transparent)" }}>
                                S/N: {group.serialNo}
                              </span>
                            )}
                            <span className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                                  style={{ background: `color-mix(in srgb, ${gSC} 13%, transparent)`, color: gSC, border: `1px solid color-mix(in srgb, ${gSC} 29%, transparent)` }}>
                              {gLabel}
                            </span>
                            {machine && (
                              <span className="text-[9px] font-bold px-2 py-0.5 rounded-full"
                                    style={{ background: `color-mix(in srgb, ${stageColor} 13%, transparent)`, color: stageColor, border: `1px solid color-mix(in srgb, ${stageColor} 29%, transparent)` }}>
                                <LeadIcon e="🔧" />{machine.stage}
                              </span>
                            )}
                          </div>
                          <div className="text-[10px] text-slate-500 mt-0.5">
                            Issued {displayDay(group.date)} · {group.items.length} item{group.items.length !== 1 ? "s" : ""} pending
                          </div>
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-2 flex-shrink-0">
                          {gCanN > 0 && canDo("pending","fulfill") && (
                            <button onClick={() => openGiveAllForGroup(group)}
                                    className="text-[10px] font-bold text-slate-900 px-3 py-1.5 rounded-lg border transition-all whitespace-nowrap"
                                    style={{ background: "var(--fl-action, #0B5D44)", borderColor: "color-mix(in srgb, var(--fl-ok, #0B5D44) 39%, transparent)", color: "var(--fl-on-action, #FFFFFF)" }}>
                              Give All ({gCanN})
                            </button>
                          )}
                          <button onClick={() => setViewBOM(group.bomKey)}
                                  className="text-[10px] font-bold text-blue-400 px-3 py-1.5 rounded-lg border border-blue-500/20 hover:bg-blue-500/[0.08] transition-all whitespace-nowrap">
                            View BOM
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Items table */}
                    <div className="overflow-x-auto">
                      <table className="fk-table fk-stack w-full">
                        <thead>
                          <tr className="border-b border-slate-200">
                            {["Code", "Missing Item", "Required", "Available", "Pending Qty", "Status", "Action"].map((h) => (
                              <th key={h} className="text-left text-[10px] font-bold text-slate-600 uppercase tracking-wide px-4 py-2.5">{h}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {group.items.map((entry, idx) => (
                            <tr key={idx} className="border-b border-slate-200 last:border-0 hover:bg-transparent transition-colors">
                              <td className="px-4 py-3 text-[10px] font-mono font-bold text-blue-400 whitespace-nowrap">{entry.code}</td>
                              <td className="px-4 py-3">
                                <div className="text-xs font-semibold text-slate-900">{entry.name}</div>
                                <div className="text-[9px] text-slate-600 mt-0.5 font-mono">{entry.category}</div>
                              </td>
                              <td className="px-4 py-3 text-[10px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
                                {entry.required} <span className="text-slate-600">{entry.unit}</span>
                              </td>
                              <td className="px-4 py-3">
                                <span className="text-[10px] font-bold font-mono tabular-nums whitespace-nowrap" style={{ color: AC[entry.avail] }}>
                                  {entry.liveStock} <span style={{ color: `color-mix(in srgb, ${AC[entry.avail]} 84%, transparent)`, fontWeight: 400 }}>{entry.unit}</span>
                                </span>
                              </td>
                              <td className="px-4 py-3 text-[10px] font-bold font-mono tabular-nums text-amber-700 whitespace-nowrap">
                                {entry.pendingQty} <span className="text-amber-700 font-normal">{entry.unit}</span>
                              </td>
                              <td className="px-4 py-3">
                                <span className="text-[9px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap"
                                      style={{ background: `color-mix(in srgb, ${AC[entry.avail]} 13%, transparent)`, color: AC[entry.avail], border: `1px solid color-mix(in srgb, ${AC[entry.avail]} 29%, transparent)` }}>
                                  {AL[entry.avail]}
                                </span>
                                {entry.avail !== "full" && <OrderChip st={pendingOrderStatus(entry.code, pos)} />}
                              </td>
                              <td className="px-4 py-3">
                                {(entry.ownCanIssue ?? entry.canIssue) > 0 && canDo("pending","fulfill") ? (
                                  <button onClick={() => openGiveMaterial({ ...entry, canIssue: entry.ownCanIssue ?? entry.canIssue })}
                                          title={entry.avail === "none" ? "This stock is first in line for an earlier machine. Issue it to this machine instead." : undefined}
                                          className="text-[10px] font-bold text-slate-900 px-3 py-1.5 rounded-lg border whitespace-nowrap transition-all flex items-center gap-1"
                                          style={{ background: entry.avail === "full" ? "var(--fl-action, #0B5D44)" : "var(--fl-amber, #FFB31A)", borderColor: entry.avail === "full" ? "color-mix(in srgb, var(--fl-ok, #0B5D44) 39%, transparent)" : "color-mix(in srgb, var(--fl-amber, #FFB31A) 39%, transparent)", boxShadow: entry.avail === "full" ? "none" : "none", color: "var(--fl-on-action, #FFFFFF)" }}>
                                    {entry.isCritical && <span title="Critical item — confirmation required">🔒</span>}
                                    {entry.avail === "full" ? "✓ Give Material" : `Issue ${entry.ownCanIssue ?? entry.canIssue} ${entry.unit}`}
                                  </button>
                                ) : (entry.ownCanIssue ?? entry.canIssue) <= 0 ? (
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <span className="text-[10px] text-slate-600 font-bold">Awaiting Inward</span>
                                    {canDo("pipeline","create") && (
                                      <button onClick={() => onNavigate("pipeline")}
                                              className="text-[10px] text-blue-400 underline hover:text-blue-300 transition-colors whitespace-nowrap">
                                        → Pipeline
                                      </button>
                                    )}
                                  </div>
                                ) : (
                                  <span className="text-[10px] text-slate-600 font-bold">No Permission</span>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

      </div>
    </div>
  );
}

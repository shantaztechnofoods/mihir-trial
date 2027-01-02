// src/modules/machine-tracker/dispatchLazy.jsx — 2026-12-18 (owner 11:18 IST, item 11): the light entry of the Dispatch
// feature that MachinePage imports. The Dispatch sheet, the Dispatched section and the gate pass print load on demand
// (React.lazy), so the Machine Tracker page chunk stays inside its size budget (speed guard, owner 2026-12-17 16:32).
import React, { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
import { canBeDispatched, canDispatch, canUndoDispatch, isDispatched } from "./dispatch.js";
import { toast } from "../../shared/ui/toast.js";
import { importWithReload } from "../../utils/lazyImport.js";
import SafeBoundary from "../../shared/components/SafeBoundary.jsx";
import { failText } from "./failText.js";

// The on-demand chunks get toast / failText from here (they live in the page chunk; importing them inside a lazy
// chunk would make the page chunk lose its own name and its size budget).
const UI = Object.freeze({ toast, failText });

// importWithReload: a tab left open across a deploy reloads once instead of failing on a gone chunk; every lazy part
// renders inside SafeBoundary, so a broken chunk never takes the Machine Tracker page down.
const LazySheet = lazy(() => importWithReload(() => import("./DispatchSheet.jsx")).then((m) => ({ default: m.DispatchSheet })));
// 2027-01-02 (owner 13:32): the "Ready to dispatch" sheet (tap a machine in Ready to dispatch) — same host as the Dispatch sheet.
const LazyInfo = lazy(() => importWithReload(() => import("./ReadyInfoSheet.jsx")).then((m) => ({ default: m.ReadyInfoSheet })));
const LazyPanel = lazy(() => importWithReload(() => import("./DispatchControls.jsx")).then((m) => ({ default: m.DispatchPanel })));
// 2026-12-26 (MT CLS, owner 2026-12-25 16:49): the Dispatched list is warmed up in the first idle moment after the
// Machine Tracker chunk loads, so it is drawn with the page's first paint instead of pushing the Rack View down a beat
// later. A failed warm-up is silent; the on-demand path above (reload-once guard) still runs.
let ReadyPanel = null;
const warmPanel = () => { import("./DispatchControls.jsx").then((m) => { ReadyPanel = m.DispatchPanel; }).catch(() => {}); };
try { if (typeof window !== "undefined") (window.requestIdleCallback || ((f) => setTimeout(f, 200)))(warmPanel, { timeout: 2000 }); } catch { /* ignore */ }

// The open Dispatch sheet lives OUTSIDE the card: after Confirm the machine leaves the Ready list (its card unmounts),
// and the sheet must stay open to show the gate pass number and "Print gate pass". DispatchPanel hosts it.
const sheet = { v: null, subs: new Set(), hosts: 0 };
const setSheet = (v) => { sheet.v = v; sheet.subs.forEach((f) => f()); };
const subscribe = (cb) => { sheet.subs.add(cb); return () => sheet.subs.delete(cb); };
const useSheet = () => useSyncExternalStore(subscribe, () => sheet.v, () => null);

/** "🚚 Dispatch" on a Ready card — only for a login with canDo("machines","dispatch"). */
export function DispatchButton({ machine, api }) {
  const [own, setOwn] = useState(false);   // fallback when no DispatchPanel is mounted
  if (!api || !api.onDispatch || !machine || !canBeDispatched(machine) || !canDispatch(api.canDo)) return null;
  const open = () => { if (sheet.hosts > 0) setSheet({ machine }); else setOwn(true); };
  return (
    <>
      <button type="button" data-needs-net data-dispatch-btn={machine.id} onClick={open}
              className="min-h-[44px] px-3.5 rounded-xl text-[13px] font-black border transition-all inline-flex items-center gap-1.5"
              style={{ background: "#15803d", border: "1px solid #15803d", color: "#ffffff" }}
              title="Send this Ready machine out: vehicle, date, photo, signature — prints a gate pass">
        <span aria-hidden="true">🚚</span>Dispatch
      </button>
      {own && <SafeBoundary name="dispatch-sheet" label="the Dispatch sheet" render={() => <Suspense fallback={null}><LazySheet machine={machine} api={api} ui={UI} onClose={() => setOwn(false)} /></Suspense>} />}
    </>
  );
}

/** Ready to dispatch (staff board) + Dispatched section — only for a login that may dispatch or undo. Hosts the sheet. */
export function DispatchPanel(props) {
  const { api } = props;
  const allowed = !!(api && api.onDispatch && (canDispatch(api.canDo) || canUndoDispatch(api.currentUser)));
  const open = useSheet();
  const [P] = useState(() => ReadyPanel || LazyPanel);   // 2026-12-26: chosen once per mount, so the list never remounts mid-visit
  useEffect(() => { if (!allowed) return undefined; sheet.hosts += 1; return () => { sheet.hosts -= 1; if (sheet.hosts === 0) setSheet(null); }; }, [allowed]);
  if (!allowed) return null;
  return (
    <>
      <SafeBoundary name="dispatch-panel" label="the Dispatched list" render={() => <Suspense fallback={null}><P {...props} ui={UI} openSheet={(machine, info) => setSheet({ machine, info: !!info })} /></Suspense>} />
      {open && open.info && <SafeBoundary name="ready-info-sheet" label="the Ready to dispatch sheet" render={() => <Suspense fallback={null}><LazyInfo machine={open.machine} machineLog={props.machineLog} api={api} openSheet={(machine) => setSheet({ machine })} onReport={props.onReport} onCertificate={props.onCertificate} onClose={() => setSheet(null)} /></Suspense>} />}
      {open && !open.info && <SafeBoundary name="dispatch-sheet" label="the Dispatch sheet" render={() => <Suspense fallback={null}><LazySheet machine={open.machine} api={api} ui={UI} onClose={() => setSheet(null)} /></Suspense>} />}
    </>
  );
}

export { isDispatched };

// 2026-12-24 16:30 (owner, MT world-class P1): the Needs action row's "Dispatch" opens the SAME sheet as the Ready card's
// button, behind the SAME gate. false when no DispatchPanel is mounted (the row then shows the card instead).
export const mayDispatch = (machine, api) => !!(api && api.onDispatch && machine && canBeDispatched(machine) && canDispatch(api.canDo));
export function openDispatchSheet(machine) { if (sheet.hosts > 0 && machine) { setSheet({ machine }); return true; } return false; }

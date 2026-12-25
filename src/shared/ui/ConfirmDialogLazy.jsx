// src/shared/ui/ConfirmDialogLazy.jsx — 2026-12-25 (hunt A7). The in-app confirm
// (ConfirmDialog.jsx) is its own small chunk, loaded the first time a page asks, so
// no page chunk grows (speed guard). If that chunk cannot load (offline after a new
// build), the browser's own confirm is used once, so the action is never lost.
import React, { Suspense, lazy, useEffect } from "react";
import { importWithReload } from "../../utils/lazyImport.js";

function NativeConfirmFallback({ ask, onClose }) {
  useEffect(() => {
    let ok = false;
    try { ok = window.confirm([ask.title, ask.message].filter(Boolean).join("\n\n")); } catch { ok = false; }
    onClose();
    if (ok && typeof ask.run === "function") ask.run();
  }, []);   // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

const ConfirmDialogImpl = lazy(() => importWithReload(() => import("./ConfirmDialog.jsx"))
  .catch((e) => { try { console.warn("[confirm] in-app dialog unavailable:", e?.message || e); } catch {} return { default: NativeConfirmFallback }; }));

/** ask = null (closed) or { title, message, confirmLabel, danger, run } — see ConfirmDialog.jsx. */
export function ConfirmDialogLazy({ ask, onClose }) {
  if (!ask) return null;
  return <Suspense fallback={null}><ConfirmDialogImpl ask={ask} onClose={onClose} /></Suspense>;
}
export default ConfirmDialogLazy;

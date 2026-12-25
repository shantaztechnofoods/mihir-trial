// src/shared/ui/ConfirmDialog.jsx — 2026-12-25 (fix/erp-hunt-a-1225, hunt A7)
// The in-app "Are you sure?" pop-up that replaces the browser's window.confirm.
// Why: the browser box shows the site address, is unstyled, and Android Chrome can
// silently stop showing it after a few uses ("Prevent this page from creating
// additional dialogs"), so the action did nothing. Same pattern as the Reset /
// Delete role pop-ups in users-roles/RoleManagementPage.jsx.
// UI only: the caller keeps the SAME condition and runs the SAME handler on confirm.
//   * names the thing in the title ("Remove employee 'Ravi'?"), the confirm button
//     says the action ("Remove employee"), red when it takes something away;
//   * Cancel is first, so it gets the focus (useDialogFocus); Esc and the backdrop cancel;
//   * focus is trapped inside and goes back to the button that opened it.
import React, { useEffect, useRef } from "react";
import { useDialogFocus } from "./useDialogFocus.js";

/**
 * ask = null (closed) or { title, message, confirmLabel, danger, run }.
 * onClose() is called on Cancel / Esc / backdrop and after run().
 */
export function ConfirmDialog({ ask, onClose }) {
  if (!ask) return null;
  return <ConfirmDialogBody ask={ask} onClose={onClose} />;
}

function ConfirmDialogBody({ ask, onClose }) {
  const ref = useRef(null);
  useDialogFocus(ref);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const danger = ask.danger !== false;
  const confirm = () => { onClose(); try { if (typeof ask.run === "function") ask.run(); } catch (e) { try { console.warn("[confirm]", e); } catch { /* ignore */ } } };
  return (
    <div className="modal-backdrop fixed inset-0 z-[80] flex items-center justify-center p-4" data-confirm-dialog
         style={{ background: "rgba(15,20,28,0.32)" }}
         onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} role="alertdialog" aria-modal="true" aria-label={ask.title}
           className="w-full max-w-sm rounded-2xl p-5"
           style={{ background: "var(--surface-elevated, #ffffff)", border: "1px solid var(--border-rim, rgba(17,24,39,0.12))", boxShadow: "0 32px 80px rgba(15,20,28,0.22)" }}>
        <h3 className="text-[16px] font-bold mb-2" style={{ color: "var(--text-strong)" }}>{ask.title}</h3>
        {ask.message && <p className="text-[14px] leading-snug whitespace-pre-line" style={{ color: "var(--text-body, #475569)" }}>{ask.message}</p>}
        <div className="flex gap-2.5 mt-5">
          <button type="button" data-confirm-cancel onClick={onClose}
                  className="flex-1 min-h-[44px] rounded-lg text-[14px] font-semibold"
                  style={{ background: "rgba(26,31,46,0.05)", border: "1px solid rgba(26,31,46,0.14)", color: "var(--text-strong)" }}>
            Cancel
          </button>
          <button type="button" data-confirm-ok onClick={confirm}
                  className="flex-1 min-h-[44px] rounded-lg text-[14px] font-semibold"
                  style={{ background: danger ? "#dc2626" : "#2640b0", color: "#ffffff", boxShadow: "0 1px 2px rgba(17,24,39,0.14)" }}>
            {ask.confirmLabel || "Confirm"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;

// src/modules/pending-jobs/MarkSelectedDoneBar.jsx — the sticky bottom bar of
// the Pending Jobs checklist (owner item 5, 2026-12-15 23:20). Step 1: "Mark
// selected done · N". Step 2: one remark for all ticked rows (today's Work
// completed needs a remark too) and "Mark N done", which calls the existing
// per-job done handler once per row through onRun. No new logic here.
import React, { useState } from "react";
import { flagField } from "./pendingJobs.js";
import { runBulkGuarded } from "./jobChecklist.js";
import "./jobChecklist.css";
import "./flow-pj.css";   // 2026-12-24: FLOW design layer (visual only), loads after jobChecklist.css

export function MarkSelectedDoneBar({ count = 0, total = 0, defaultNote = "", onSelectAll = null, onClear = null, onRun }) {
  const [step, setStep] = useState("idle");          // idle | confirm
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState("");
  if (total <= 0 && step === "idle") return null;
  const allPicked = total > 0 && count >= total;

  const start = () => {
    setError("");
    if (count <= 0) { flagField("[data-check-pick]"); return; }   // owner: no long message — the first tick box shakes
    setNotes(defaultNote || ""); setStep("confirm");
  };
  const run = async () => {
    if (busy) return;
    const text = notes.trim();
    if (!text) { flagField("[data-bulk-remark]"); return; }
    setError(""); setProgress("");
    const r = await runBulkGuarded({ onRun, notes: text, onProgress: (i, n) => setProgress(`${i}/${n}`), setBusy: (on) => { setBusy(on); if (!on) setProgress(""); } });
    if (r && r.failed && r.failed.length) {
      setError(`NOT SAVED: ${r.failed.length} job${r.failed.length === 1 ? "" : "s"} — ${r.failed[0].error}`);
      return;
    }
    setStep("idle"); setNotes("");
  };

  return (
    <div className="pjc-bar" data-bulk-done-bar role="region" aria-label="Mark selected jobs done">
      {step === "idle" ? (
        <>
          {onSelectAll && total > 1 && (
            <button type="button" className="pjc-bar-link" data-bulk-select-all
                    onClick={() => (allPicked ? onClear && onClear() : onSelectAll())}>
              {allPicked ? "Clear ticks" : `Select all · ${total}`}
            </button>
          )}
          <button type="button" data-needs-net data-bulk-done className={`pjc-bar-main${count > 0 ? " is-ready" : ""}`} onClick={start}
                  aria-describedby={count > 0 ? undefined : "pjc-bar-hint"}>
            {count > 0 ? `Mark selected done · ${count}` : "Mark selected done"}
          </button>
          {count <= 0 && <span id="pjc-bar-hint" className="pjc-bar-hint">Tick the jobs that are done</span>}
        </>
      ) : (
        <div className="pjc-bar-confirm">
          <label htmlFor="pjc-bulk-remark" className="pjc-bar-label">What was done? <span aria-hidden="true">*</span></label>
          <textarea id="pjc-bulk-remark" data-bulk-remark rows={2} value={notes} disabled={busy} required
                    onChange={(e) => { setNotes(e.target.value); if (error) setError(""); }}
                    placeholder="e.g. bolts tightened, guard fixed" className="pjc-bar-input" />
          {error && <div className="pjc-bar-err" role="alert" data-bulk-error>{error}</div>}
          <div className="pjc-bar-row">
            <button type="button" className="pjc-bar-cancel" disabled={busy} onClick={() => { setStep("idle"); setError(""); }}>Cancel</button>
            <button type="button" data-needs-net data-bulk-done-submit className="pjc-bar-main is-ready" onClick={run} aria-busy={busy || undefined}>
              {busy ? `Please wait… ${progress}` : `Mark ${count} done`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default MarkSelectedDoneBar;

// SHANTAZ ERP — Item Master "Export sheet" and "Import sheet" (Admin only, owner 2027-01-01 15:16–15:37).
// Loaded lazily (own chunk) from InventoryPage. All rules live in ./itemSheetIO.js (unit-tested);
// the writes are handleApplyItemImport / handleUndoItemImport (./importHandlers.js).
import React, { useEffect, useMemo, useRef, useState } from "react";
import { loadXLSX } from "../../shared/loadXlsx.js";
import { localIsoDate } from "../../stores/localDate.js";
import { listExportTemplates, saveExportTemplate, removeExportTemplate } from "../../stores/itemImportStore.js";
import {
  ITEM_SHEET_FIELDS, IMPORTABLE_FIELDS, FIELD_BY_KEY, MATCH_KEYS, EXPORT_META_SHEET, UNDO_WINDOW_MS,
  exportColumns, buildExportAoa, buildExportMetaAoa, readExportMeta, suggestMapping, detectHeaderRowIndex,
  sheetFromAoa, buildImportPlan, errorRowsAoa, itemKeyOf,
} from "./itemSheetIO.js";
import { sameId } from "../../utils/sameId.js";
import "./item-sheet-io.css";

function useEscape(onClose) {
  useEffect(() => {
    const h = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [onClose]);
}
function Shell({ title, subtitle, onClose, children, footer, wide = false, testId }) {
  useEscape(onClose);
  return (
    <div className="isio-backdrop" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`isio-dialog${wide ? " isio-wide" : ""}`} role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
        <div className="isio-head">
          <div><div className="isio-title">{title}</div>{subtitle && <div className="isio-sub">{subtitle}</div>}</div>
          <button type="button" className="isio-x" onClick={onClose} aria-label="Close">×</button>
        </div>
        <div className="isio-body">{children}</div>
        {footer && <div className="isio-foot">{footer}</div>}
      </div>
    </div>
  );
}
const fmtVal = (v) => (v === true ? "Yes" : v === false ? "No" : v === "" || v == null ? "(blank)" : String(v));
async function downloadAoa(aoa, fileName, sheetName = "Items", meta = null) {
  const XLSX = await loadXLSX();
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), sheetName);
  if (meta) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(meta), EXPORT_META_SHEET);
    if (wb.Workbook == null) wb.Workbook = { Sheets: [] };
    wb.Workbook.Sheets = wb.SheetNames.map((n) => ({ name: n, Hidden: n === EXPORT_META_SHEET ? 1 : 0 }));
  }
  XLSX.writeFile(wb, fileName);
}

// ─── EXPORT ──────────────────────────────────────────────────────────────────
const DEFAULT_EXPORT = ["name", "code", "stock", "unit", "category", "min"];
export function ItemSheetExportDialog({ items, tableItems = null, onClose, onDone = () => {} }) {
  const [keys, setKeys] = useState(DEFAULT_EXPORT);
  const [withData, setWithData] = useState(true);
  const [scope, setScope] = useState("all");
  const [templates, setTemplates] = useState(() => listExportTemplates());
  const [tplName, setTplName] = useState("");
  const [busy, setBusy] = useState(false);
  const toggle = (k) => setKeys((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k]));
  const run = async (ks = keys, wd = withData, label = "") => {
    if (busy) return;
    setBusy(true);
    try {
      const src = scope === "table" && Array.isArray(tableItems) ? tableItems : items;
      const aoa = buildExportAoa(src, ks, { withData: wd });
      const base = label ? label.replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-").toLowerCase() : (wd ? "items" : "item-template");
      await downloadAoa(aoa, `${base}-${localIsoDate()}.xlsx`, "Items", wd ? buildExportMetaAoa(src) : null);
      onDone(wd ? `Exported ${aoa.length - 1} items` : "Blank template downloaded");
      onClose();
    } finally { setBusy(false); }
  };
  const cols = exportColumns(keys);
  return (
    <Shell title="Export sheet" subtitle="Choose the columns. Nickname is always the first column." onClose={onClose} testId="item-export-dialog"
      footer={<>
        <span className="isio-muted">{cols.length} columns{withData ? "" : " · headers only"}</span>
        <div className="isio-row">
          <button type="button" className="isio-btn" onClick={onClose}>Cancel</button>
          <button type="button" className="isio-btn isio-primary" disabled={busy} onClick={() => run()} data-testid="item-export-run">{busy ? "Preparing…" : withData ? "Download with data" : "Download blank template"}</button>
        </div>
      </>}>
      {templates.length > 0 && (
        <section className="isio-section">
          <div className="isio-label">Saved templates</div>
          <div className="isio-chips">
            {templates.map((t) => (
              <span key={t.name} className="isio-chip">
                <button type="button" className="isio-chip-main" onClick={() => run(t.keys, t.withData !== false, t.name)} title={`Export: ${exportColumns(t.keys).map((k) => FIELD_BY_KEY[k]?.label).join(", ")}`}>{t.name}</button>
                <button type="button" className="isio-chip-x" aria-label={`Remove template ${t.name}`} onClick={() => setTemplates(removeExportTemplate(t.name))}>×</button>
              </span>
            ))}
          </div>
        </section>
      )}
      <section className="isio-section">
        <div className="isio-label">What to download</div>
        <label className="isio-radio"><input type="radio" name="isio-wd" checked={withData} onChange={() => setWithData(true)} /> Existing items with their data</label>
        <label className="isio-radio"><input type="radio" name="isio-wd" checked={!withData} onChange={() => setWithData(false)} /> Blank template (headers only)</label>
        {withData && Array.isArray(tableItems) && (
          <div className="isio-row isio-gap">
            <label className="isio-radio"><input type="radio" name="isio-scope" checked={scope === "all"} onChange={() => setScope("all")} /> All items</label>
            <label className="isio-radio"><input type="radio" name="isio-scope" checked={scope === "table"} onChange={() => setScope("table")} /> Only items shown in the table ({tableItems.length})</label>
          </div>
        )}
      </section>
      <section className="isio-section">
        <div className="isio-label">Columns</div>
        <div className="isio-grid">
          {ITEM_SHEET_FIELDS.map((f) => (
            <label key={f.key} className="isio-check">
              <input type="checkbox" checked={f.key === "nickname" || keys.includes(f.key)} disabled={f.key === "nickname"} onChange={() => toggle(f.key)} />
              <span>{f.label}{f.key === "nickname" ? " (always first)" : f.exportOnly ? " (export only)" : ""}</span>
            </label>
          ))}
        </div>
      </section>
      <section className="isio-section">
        <div className="isio-label">Save these columns as a template</div>
        <div className="isio-row">
          <input className="isio-input" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="e.g. Min stock sheet" aria-label="Template name" maxLength={60} />
          <button type="button" className="isio-btn" disabled={!tplName.trim()} onClick={() => { setTemplates(saveExportTemplate(tplName, keys, withData)); setTplName(""); }}>Save template</button>
        </div>
        <div className="isio-muted">Templates are saved on this browser.</div>
      </section>
    </Shell>
  );
}

// ─── IMPORT ──────────────────────────────────────────────────────────────────
const ROW_H = 64;
const TABS = [["all", "All"], ["new", "New"], ["update", "Update"], ["error", "Errors"], ["warning", "Warnings"], ["nochange", "No change"], ["skipped", "Skipped"]];
const STATUS_TEXT = { new: "New", update: "Update", error: "Error", nochange: "No change", skipped: "Skipped" };

export function ItemSheetImportWizard({ items, archivedItems = [], onApply, onUndo, onListImports, onClose, onDone = () => {} }) {
  const [step, setStep] = useState("file");
  const [fileName, setFileName] = useState("");
  const [aoa, setAoa] = useState(null);
  const [meta, setMeta] = useState(null);
  const [headerIdx, setHeaderIdx] = useState(0);
  const [mapping, setMapping] = useState({});
  const [matchKey, setMatchKey] = useState("nickname");
  const [confirmed, setConfirmed] = useState(false);
  const [edits, setEdits] = useState({});
  const [skips, setSkips] = useState(() => new Set());
  const [sameAs, setSameAs] = useState({});
  const [tab, setTab] = useState("all");
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [recent, setRecent] = useState(null);
  const [timing, setTiming] = useState({});
  const fileRef = useRef(null);

  const listRef = useRef(onListImports); listRef.current = onListImports;
  useEffect(() => { let live = true; if (listRef.current) Promise.resolve(listRef.current()).then((r) => { if (live) setRecent(r || []); }); return () => { live = false; }; }, [result]);

  const sheet = useMemo(() => (aoa ? sheetFromAoa(aoa, headerIdx) : null), [aoa, headerIdx]);
  const plan = useMemo(() => {
    if (!sheet || step !== "preview") return null;
    const t0 = performance.now();
    const p = buildImportPlan({ rows: sheet.rows, mapping, items, archived: archivedItems, matchKey, edits, skips, sameAs, meta });
    p.ms = Math.round(performance.now() - t0);
    return p;
  }, [sheet, mapping, items, archivedItems, matchKey, edits, skips, sameAs, meta, step]);

  const readFile = async (file) => {
    setError(""); setFileName(file.name); setBusy(true);
    try {
      const t0 = performance.now();
      const XLSX = await loadXLSX();
      const wb = XLSX.read(await file.arrayBuffer(), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "", blankrows: true, raw: true });
      if (!rows.length) { setError("The file is empty."); return; }
      const metaWs = wb.Sheets[EXPORT_META_SHEET];
      setMeta(metaWs ? readExportMeta(XLSX.utils.sheet_to_json(metaWs, { header: 1, defval: "", raw: true })) : null);
      const hi = Math.max(0, detectHeaderRowIndex(rows));
      setAoa(rows); setHeaderIdx(hi);
      setMapping(suggestMapping(sheetFromAoa(rows, hi).headers));
      setEdits({}); setSkips(new Set()); setSameAs({}); setConfirmed(false);
      setTiming({ parseMs: Math.round(performance.now() - t0), rows: rows.length });
      setStep("map");
    } catch (e) {
      console.error("[item-sheet-import] read failed", e);
      setError("Could not read the file. Use an Excel (.xlsx / .xls) or CSV file.");
    } finally { setBusy(false); }
  };
  const changeHeader = (n) => {
    const hi = Math.max(0, Math.min((aoa?.length || 1) - 1, n));
    setHeaderIdx(hi); setMapping(suggestMapping(sheetFromAoa(aoa, hi).headers)); setConfirmed(false);
  };
  const setColField = (col, key) => {
    setConfirmed(false);
    setMapping((prev) => {
      const next = {};
      for (const [c, k] of Object.entries(prev)) if (k !== key || !key) next[c] = k;
      if (key) next[col] = key; else delete next[col];
      return next;
    });
  };
  const mappedKeys = Object.values(mapping);
  const keyMapped = mappedKeys.includes(matchKey);

  const visible = useMemo(() => {
    if (!plan) return [];
    if (tab === "all") return plan.rows;
    if (tab === "warning") return plan.rows.filter((r) => r.warnings.length && r.status !== "skipped");
    return plan.rows.filter((r) => r.status === tab);
  }, [plan, tab]);
  const [scrollTop, setScrollTop] = useState(0);
  const viewH = 420;
  const first = Math.max(0, Math.floor(scrollTop / ROW_H) - 5);
  const last = Math.min(visible.length, Math.ceil((scrollTop + viewH) / ROW_H) + 5);

  const apply = async () => {
    if (!plan?.canApply || busy) return;
    setBusy(true); setError(""); setProgress({ done: 0, total: plan.counts.new + plan.counts.update });
    const t0 = performance.now();
    try {
      const res = await onApply(plan, { fileName, onProgress: (done, total) => setProgress({ done, total }) });
      if (!res?.success) { setError(res?.stale ? `${res.error} The latest stock was read again — check the preview and apply again.` : (res?.error || "Import failed — nothing was applied.")); return; }
      setTiming((t) => ({ ...t, applyMs: Math.round(performance.now() - t0) }));
      setResult(res); setStep("done");
      onDone(`Import applied: ${res.created || 0} new · ${res.updated || 0} updated`);
    } finally { setBusy(false); setProgress(null); }
  };
  const undo = async (batchId) => {
    if (busy) return;
    if (!window.confirm("Undo this whole import? Every changed value goes back to what it was, and items it created are archived.")) return;
    setBusy(true); setError("");
    try {
      const res = await onUndo(batchId);
      if (!res?.success) { setError(res?.error || "Undo failed — nothing was changed."); return; }
      setResult((r) => (r && sameId(r.batchId, batchId) ? { ...r, undone: true } : r));
      onDone("Import undone");
      if (onListImports) setRecent(await onListImports());
    } finally { setBusy(false); }
  };
  const downloadErrors = () => plan && downloadAoa(errorRowsAoa(sheet.headers, plan), `import-problems-${localIsoDate()}.xlsx`, "Problems");

  // ── steps ──
  if (step === "file") {
    return (
      <Shell title="Import sheet" subtitle="Update or add items from Excel / CSV. You see every change before anything is saved." onClose={onClose} testId="item-import-wizard">
        <div className={`isio-drop${busy ? " is-busy" : ""}`} role="button" tabIndex={0}
             onClick={() => fileRef.current?.click()}
             onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fileRef.current?.click(); } }}
             onDrop={(e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) readFile(f); }} onDragOver={(e) => e.preventDefault()}>
          <input ref={fileRef} type="file" accept=".xlsx,.xls,.csv" hidden data-testid="item-import-file"
                 onChange={(e) => { const f = e.target.files[0]; if (f) readFile(f); e.target.value = ""; }} />
          <div className="isio-drop-title">{busy ? "Reading the file…" : fileName || "Choose a file or drop it here"}</div>
          <div className="isio-muted">.xlsx, .xls or .csv — the first sheet is read. Nickname is the key.</div>
        </div>
        {error && <div className="isio-error" role="alert">{error}</div>}
        <section className="isio-section">
          <div className="isio-label">Recent imports</div>
          {recent == null ? <div className="isio-muted">Loading…</div> : recent.length === 0 ? <div className="isio-muted">No imports yet.</div> : (
            <div className="isio-list" data-testid="item-import-recent">
              {recent.map((b) => {
                const canUndo = b.status === "applied" && Date.now() - new Date(b.appliedAt).getTime() < UNDO_WINDOW_MS;
                return (
                  <div key={b.id} className="isio-recent">
                    <div>
                      <div className="isio-strong">{b.fileName || "Import"} · {b.counts?.created || 0} new · {b.counts?.updated || 0} updated</div>
                      <div className="isio-muted">{b.appliedAt ? new Date(b.appliedAt).toLocaleString("en-IN") : ""}{b.user ? ` · ${b.user}` : ""}{b.status === "undone" ? " · Undone" : ""}</div>
                    </div>
                    {canUndo && <button type="button" className="isio-btn isio-warn" disabled={busy} onClick={() => undo(b.id)}>Undo import</button>}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </Shell>
    );
  }

  if (step === "map" && sheet) {
    return (
      <Shell wide title="Check the column mapping" subtitle={`${fileName} · ${sheet.rows.length} data rows`} onClose={onClose} testId="item-import-mapping"
        footer={<>
          <button type="button" className="isio-btn" onClick={() => setStep("file")}>Back</button>
          <div className="isio-row">
            <label className="isio-check"><input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} data-testid="item-import-confirm-map" /><span>I have checked this mapping</span></label>
            <button type="button" className="isio-btn isio-primary" disabled={!confirmed || !keyMapped} onClick={() => { setStep("preview"); setScrollTop(0); }} data-testid="item-import-to-preview">Preview changes</button>
          </div>
        </>}>
        <div className="isio-row isio-gap">
          <label className="isio-field">Header row
            <input type="number" min={1} max={Math.min(aoa.length, 50)} className="isio-input isio-num" value={headerIdx + 1} onChange={(e) => changeHeader((e.target.valueAsNumber || 1) - 1)} data-testid="item-import-header-row" />
          </label>
          <label className="isio-field">Match items by
            <select className="isio-input" value={matchKey} onChange={(e) => setMatchKey(e.target.value)} data-testid="item-import-match-key">
              {MATCH_KEYS.map((m) => <option key={m.key} value={m.key} disabled={!m.enabled}>{m.label}</option>)}
            </select>
          </label>
        </div>
        {!keyMapped && <div className="isio-error" role="alert">Choose which file column is the Nickname.</div>}
        <div className="isio-muted">Only the columns you map here can change. An empty cell never changes an existing value.</div>
        <div className="isio-map">
          <div className="isio-map-head"><span>File column</span><span>First values</span><span>ERP field</span></div>
          {sheet.headers.map((h, i) => (
            <div key={i} className="isio-map-row">
              <span className="isio-strong">{h || `(column ${i + 1})`}</span>
              <span className="isio-muted isio-ellipsis">{sheet.rows.slice(0, 3).map((r) => String(r.cells?.[i] ?? "")).filter(Boolean).join(" · ") || "(empty)"}</span>
              <select className="isio-input" aria-label={`ERP field for ${h || `column ${i + 1}`}`} value={mapping[i] || ""} onChange={(e) => setColField(i, e.target.value)} data-testid={`item-import-map-${i}`}>
                <option value="">Ignore this column</option>
                {IMPORTABLE_FIELDS.map((f) => <option key={f.key} value={f.key}>{f.label}{f.createOnly ? " (new items only)" : ""}</option>)}
              </select>
            </div>
          ))}
        </div>
      </Shell>
    );
  }

  if (step === "preview" && plan) {
    const c = plan.counts;
    const editRow = editing != null ? plan.rows.find((r) => r.rowNo === editing) : null;
    const mappedCols = Object.entries(mapping).filter(([, k]) => k);
    return (
      <Shell wide title="Preview before import" subtitle={`${fileName} · nothing is saved until you press Apply`} onClose={onClose} testId="item-import-preview"
        footer={<>
          <button type="button" className="isio-btn" onClick={() => setStep("map")} disabled={busy}>Back to mapping</button>
          <div className="isio-row">
            {(c.error > 0 || c.warning > 0) && <button type="button" className="isio-btn" onClick={downloadErrors} data-testid="item-import-download-errors">Download problem rows</button>}
            <button type="button" className="isio-btn isio-primary" disabled={!plan.canApply || busy} onClick={apply} data-testid="item-import-apply">
              {busy ? (progress ? `Applying… ${progress.done}/${progress.total}` : "Applying…") : `Apply ${c.new + c.update} changes`}
            </button>
          </div>
        </>}>
        <div className="isio-summary" data-testid="item-import-summary">
          <span className="isio-pill is-new">New: {c.new}</span>
          <span className="isio-pill is-update">Update: {c.update}</span>
          <span className="isio-pill is-error">Errors: {c.error}</span>
          <span className="isio-pill is-warn">Warnings: {c.warning}</span>
          <span className="isio-pill">No change: {c.nochange}</span>
          {c.skipped > 0 && <span className="isio-pill">Skipped: {c.skipped}</span>}
          {c.stale > 0 && <span className="isio-pill is-warn" data-testid="item-import-stale">Stock changed after export: {c.stale}</span>}
        </div>
        {c.error > 0 && (
          <div className="isio-error isio-row" role="alert">
            <span>Fix or skip the {c.error} error row{c.error === 1 ? "" : "s"} to apply. Nothing is saved until every error is fixed or skipped.</span>
            <button type="button" className="isio-btn" data-testid="item-import-skip-errors"
                    onClick={() => setSkips((prev) => { const n = new Set(prev); for (const r of plan.rows) if (r.status === "error") n.add(r.rowNo); return n; })}>Skip all error rows</button>
          </div>
        )}
        {error && <div className="isio-error" role="alert" data-testid="item-import-error">{error}</div>}
        <div className="isio-tabs" role="tablist">
          {TABS.map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={`isio-tab${tab === k ? " is-on" : ""}`} onClick={() => { setTab(k); setScrollTop(0); }}>
              {label}{k !== "all" ? ` (${k === "warning" ? c.warning : c[k]})` : ` (${c.total})`}
            </button>
          ))}
        </div>
        <div className="isio-vlist" style={{ height: viewH }} onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)} data-testid="item-import-rows">
          <div style={{ height: visible.length * ROW_H, position: "relative" }}>
            {visible.slice(first, last).map((r, i) => (
              <div key={r.rowNo} className={`isio-prow is-${r.status}${r.warnings.length ? " has-warn" : ""}`} style={{ top: (first + i) * ROW_H, height: ROW_H }} data-row={r.rowNo}>
                <div className="isio-prow-main">
                  <span className="isio-rowno">Row {r.rowNo}</span>
                  <span className={`isio-badge is-${r.status}`}>{STATUS_TEXT[r.status]}</span>
                  <span className="isio-strong isio-ellipsis">{r.key || "(no nickname)"}</span>
                  <span className="isio-ellipsis isio-diff">
                    {r.status === "update" && r.diffs.map((d) => `${d.label}: ${fmtVal(d.old)} → ${fmtVal(d.new)}`).join(" · ")}
                    {r.status === "new" && Object.entries(r.changes).filter(([k]) => k !== "nickname").map(([k, v]) => `${FIELD_BY_KEY[k]?.label}: ${fmtVal(v)}`).join(" · ")}
                  </span>
                </div>
                <div className="isio-prow-sub">
                  <span className="isio-ellipsis isio-msg">{[...r.errors.map((e) => e.message), ...r.warnings.map((w) => w.message)].join(" · ")}</span>
                  <span className="isio-row isio-actions">
                    {r.status !== "skipped" && <button type="button" className="isio-link" onClick={() => setEditing(r.rowNo)}>Edit</button>}
                    {r.candidate && !sameAs[r.rowNo] && <button type="button" className="isio-link" onClick={() => setSameAs((p) => ({ ...p, [r.rowNo]: itemKeyOf(r.candidate) }))}>Mark as same</button>}
                    {sameAs[r.rowNo] && <button type="button" className="isio-link" onClick={() => setSameAs((p) => { const n = { ...p }; delete n[r.rowNo]; return n; })}>Keep as new</button>}
                    <button type="button" className="isio-link" onClick={() => setSkips((p) => { const n = new Set(p); if (n.has(r.rowNo)) n.delete(r.rowNo); else n.add(r.rowNo); return n; })}>{r.status === "skipped" ? "Include" : "Skip row"}</button>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="isio-muted">Preview built in {plan.ms} ms{timing.parseMs != null ? ` · file read in ${timing.parseMs} ms` : ""}.</div>
        {editRow && (
          <div className="isio-editor" data-testid="item-import-editor">
            <div className="isio-strong">Edit row {editRow.rowNo}</div>
            <RowEditor key={editRow.rowNo} row={editRow} cols={mappedCols} edits={edits[editRow.rowNo] || {}}
              onSave={(vals) => { setEdits((p) => ({ ...p, [editRow.rowNo]: vals })); setEditing(null); }} onCancel={() => setEditing(null)} />
          </div>
        )}
      </Shell>
    );
  }

  if (step === "done" && result) {
    return (
      <Shell title={result.undone ? "Import undone" : "Import applied"} onClose={onClose} testId="item-import-done"
        footer={<>
          {!result.undone && <button type="button" className="isio-btn isio-warn" disabled={busy} onClick={() => undo(result.batchId)} data-testid="item-import-undo">Undo this import</button>}
          <button type="button" className="isio-btn isio-primary" onClick={onClose}>Close</button>
        </>}>
        <div className="isio-summary" data-testid="item-import-result">
          <span className="isio-pill is-new">Created: {result.created || 0}</span>
          <span className="isio-pill is-update">Updated: {result.updated || 0}</span>
          <span className="isio-pill">Stock changes: {result.stock || 0}</span>
        </div>
        {error && <div className="isio-error" role="alert">{error}</div>}
        <div className="isio-muted">{result.undone ? "Every value is back to what it was; items created by the import are archived." : "Stock changes are in each item's History as Opening stock or Stock correction (import). You can undo the whole import within 24 hours."}</div>
        {timing.applyMs != null && <div className="isio-muted" data-testid="item-import-timing">Applied in {timing.applyMs} ms.</div>}
      </Shell>
    );
  }
  return null;
}

function RowEditor({ row, cols, edits, onSave, onCancel }) {
  const [vals, setVals] = useState(() => {
    const v = {};
    for (const [col, key] of cols) v[key] = Object.prototype.hasOwnProperty.call(edits, key) ? edits[key] : String(row.cells?.[Number(col)] ?? "");
    return v;
  });
  const bad = new Set(row.errors.map((e) => e.field));
  return (
    <div>
      <div className="isio-grid">
        {cols.map(([, key]) => (
          <label key={key} className="isio-field">{FIELD_BY_KEY[key].label}
            <input className={`isio-input${bad.has(key) ? " is-bad" : ""}`} value={vals[key] ?? ""} onChange={(e) => setVals((p) => ({ ...p, [key]: e.target.value }))} data-testid={`item-import-edit-${key}`} />
          </label>
        ))}
      </div>
      <div className="isio-row isio-end">
        <button type="button" className="isio-btn" onClick={onCancel}>Cancel</button>
        <button type="button" className="isio-btn isio-primary" onClick={() => onSave(vals)} data-testid="item-import-edit-save">Save row</button>
      </div>
    </div>
  );
}

// One lazy entry for InventoryPage: mode "export" → Export sheet, otherwise Import sheet.
export default function ItemSheetDialog({ mode, ...props }) {
  return mode === "export" ? <ItemSheetExportDialog {...props} /> : <ItemSheetImportWizard {...props} />;
}

// SHANTAZ ERP — Item Master ONE "Export" (owner 2027-01-01 18:08 "complicated lag raha he thoda", 18:11 "ek import or
// ek export"). Was the Admin "Export sheet" dialog in ./ItemSheetIO.jsx; now its own lazy chunk with preset choices first.
import React, { useMemo, useState } from "react";
import { loadXLSX } from "../../shared/loadXlsx.js";
import { localIsoDate } from "../../stores/localDate.js";
import { listExportTemplates, saveExportTemplate, removeExportTemplate } from "../../stores/itemImportStore.js";
import { ITEM_SHEET_FIELDS, FIELD_BY_KEY, exportColumns, buildExportAoa, buildExportMetaAoa, flattenItems } from "./itemSheetIO.js";
import { exportPresetsFor, fullItemListRows } from "./itemExportPresets.js";
import { Shell, downloadAoa } from "./ItemSheetIO.jsx";
import { sameId } from "../../utils/sameId.js";
import { toast as appToast } from "../../shared/ui/toast.js";
import "./item-export.css";

// ─── EXPORT ──────────────────────────────────────────────────────────────────
// ONE Export (owner 2027-01-01 18:08–18:11): big preset choices first, custom columns folded under "Choose columns",
// one primary "Download Excel". canSheet = Super Admin / Admin (itemSheetAllowed); every other login that had the old
// Export keeps exactly the old "Full item list".
const DEFAULT_EXPORT = ["name", "code", "stock", "unit", "category", "min"];
const slugOf = (s) => String(s || "").replace(/[^A-Za-z0-9 _-]+/g, "").trim().replace(/\s+/g, "-").toLowerCase();
export default function ItemExportDialog({ items, tableItems = null, onClose, onDone = () => {}, canSheet = true }) {
  const presets = exportPresetsFor(canSheet);
  const [choice, setChoice] = useState(canSheet ? "stock" : "full");
  const [keys, setKeys] = useState(DEFAULT_EXPORT);
  const [withData, setWithData] = useState(true);
  const [templates, setTemplates] = useState(() => (canSheet ? listExportTemplates() : []));
  const [tplName, setTplName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const allList = useMemo(() => flattenItems(items), [items]);
  const filtered = Array.isArray(tableItems) && tableItems.length < allList.length;
  // Old Export always used the rows the table shows; keep that as the default.
  const [onlyTable, setOnlyTable] = useState(true);
  const toggle = (k) => { setChoice("custom"); setKeys((prev) => (prev.includes(k) ? prev.filter((x) => x !== k) : [...prev, k])); };
  const tpl = choice.startsWith("tpl:") ? templates.find((t) => `tpl:${t.name}` === choice) : null;
  const preset = presets.find((p) => sameId(p.id, choice)) || null;
  const run = async () => {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const rows = filtered && onlyTable ? tableItems : allList;
      if (choice === "full") {
        // old Export: the table's rows in the table's order (filters + sort applied)
        const rows = filtered && !onlyTable ? allList : (Array.isArray(tableItems) ? tableItems : allList);
        // the old header Export, unchanged
        if (!rows.length) { appToast.info("Nothing to export for current filters."); return; }
        const XLSX = await loadXLSX();
        const ws = XLSX.utils.json_to_sheet(fullItemListRows(rows));
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Items");
        XLSX.writeFile(wb, `item-master-${localIsoDate()}.xlsx`);
        onDone(`Exported ${rows.length} items`);
        onClose();
        return;
      }
      if (!canSheet) return;
      const ks = tpl ? tpl.keys : preset ? preset.keys : keys;
      const wd = tpl ? tpl.withData !== false : preset ? preset.withData : withData;
      const base = tpl ? slugOf(tpl.name) : preset ? preset.file : (wd ? "items" : "item-template");
      const aoa = buildExportAoa(rows, ks, { withData: wd });
      await downloadAoa(aoa, `${base || "items"}-${localIsoDate()}.xlsx`, "Items", wd ? buildExportMetaAoa(rows) : null);
      onDone(wd ? `Exported ${aoa.length - 1} items` : "Blank template downloaded");
      onClose();
    } finally { setBusy(false); }
  };
  const cols = exportColumns(keys);
  return (
    <Shell title="Export" subtitle="Pick what you need and download it as Excel." onClose={onClose} testId="item-export-dialog"
      footer={<>
        <button type="button" className="isio-btn" onClick={onClose}>Cancel</button>
        <button type="button" className="isio-btn isio-primary" disabled={busy} onClick={run} data-testid="item-export-run">{busy ? "Preparing…" : "Download Excel"}</button>
      </>}>
      <div className="isio-presets" role="radiogroup" aria-label="What to export">
        {presets.map((p) => (
          <button key={p.id} type="button" role="radio" aria-checked={choice === p.id} className={`isio-preset${choice === p.id ? " is-on" : ""}`}
                  onClick={() => setChoice(p.id)} data-testid={`item-export-preset-${p.id}`}>
            <span className="isio-preset-title">{p.label}</span>
            <span className="isio-preset-hint">{p.hint}</span>
          </button>
        ))}
        {templates.map((t) => (
          <span key={t.name} className={`isio-preset isio-preset-tpl${choice === `tpl:${t.name}` ? " is-on" : ""}`}>
            <button type="button" role="radio" aria-checked={choice === `tpl:${t.name}`} className="isio-preset-main" onClick={() => setChoice(`tpl:${t.name}`)}>
              <span className="isio-preset-title">{t.name}</span>
              <span className="isio-preset-hint">{exportColumns(t.keys).map((k) => FIELD_BY_KEY[k]?.label).join(", ")}</span>
            </button>
            <button type="button" className="isio-chip-x" aria-label={`Remove template ${t.name}`}
                    onClick={() => { setTemplates(removeExportTemplate(t.name)); if (choice === `tpl:${t.name}`) setChoice("stock"); }}>×</button>
          </span>
        ))}
      </div>
      {filtered && (
        <label className="isio-check"><input type="checkbox" checked={onlyTable} onChange={(e) => setOnlyTable(e.target.checked)} data-testid="item-export-only-table" />
          <span>Only the {tableItems.length} items shown in the table</span></label>
      )}
      {error && <div className="isio-error" role="alert">{error}</div>}
      {canSheet && (
        <details className="isio-more" open={choice === "custom"} onToggle={(e) => { if (e.currentTarget.open) setChoice("custom"); }}>
          <summary className="isio-more-sum" data-testid="item-export-custom" title="Custom Export sheet: pick your own columns">Choose columns</summary>
          <div className="isio-more-body">
            <div className="isio-row isio-gap">
              <label className="isio-radio"><input type="radio" name="isio-wd" checked={withData} onChange={() => { setChoice("custom"); setWithData(true); }} /> With item data</label>
              <label className="isio-radio"><input type="radio" name="isio-wd" checked={!withData} onChange={() => { setChoice("custom"); setWithData(false); }} /> Blank template (headers only)</label>
            </div>
            <div className="isio-grid">
              {ITEM_SHEET_FIELDS.map((f) => (
                <label key={f.key} className="isio-check">
                  <input type="checkbox" checked={f.key === "nickname" || keys.includes(f.key)} disabled={f.key === "nickname"} onChange={() => toggle(f.key)} />
                  <span>{f.label}{f.key === "nickname" ? " (always first)" : f.exportOnly ? " (export only)" : ""}</span>
                </label>
              ))}
            </div>
            <div className="isio-muted">{cols.length} columns. Nickname is always the first column.</div>
            <div className="isio-row">
              <input className="isio-input" value={tplName} onChange={(e) => setTplName(e.target.value)} placeholder="e.g. Min stock sheet" aria-label="Template name" maxLength={60} />
              <button type="button" className="isio-btn" disabled={!tplName.trim()} onClick={() => { setTemplates(saveExportTemplate(tplName, keys, withData)); setTplName(""); }}>Save template</button>
            </div>
            <div className="isio-muted">Saved templates show up above and stay on this browser.</div>
          </div>
        </details>
      )}
    </Shell>
  );
}

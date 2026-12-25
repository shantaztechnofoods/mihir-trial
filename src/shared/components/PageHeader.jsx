// Shared page header (2026-10-31 UI/responsive pass).
//
// MobileNavContext carries the "open navigation drawer" callback from the app
// shell. It lives here (not in App.jsx) so pages in src/pages can use it
// without importing App.jsx. PageHeader is the same header the in-App Topbar
// draws: menu button on phones, title + subtitle, and actions that wrap to a
// second line on narrow screens instead of running off the edge.
import React from "react";
import { Menu } from "lucide-react";
import { ThemeSwitch } from "../ui/ThemeSwitch.jsx";

export const MobileNavContext = React.createContext(null);

// The words inside a title / subtitle (string, number or JSX), for its tooltip: on a phone
// the header cuts both to one line with "…" (world-ui.css), the tooltip keeps the full text.
export const plainText = (n) => (n == null || typeof n === "boolean" ? "" : typeof n === "string" || typeof n === "number" ? String(n)
  : Array.isArray(n) ? n.map(plainText).join("") : n.props ? plainText(n.props.children) : "").replace(/\s+/g, " ");

// 2026-12-24 (Flow): the title is the big plain-English name of the page (Archivo, set in
// shared/ui/flow/shell.css) and it rises in when the page opens. `helper` is one
// short sentence that says what the page is for; it sits under the title (and under the
// subtitle when a page passes both). Every older prop works exactly as before.
export function PageHeader({ title, subtitle, helper, children }) {
  const onMenu = React.useContext(MobileNavContext);
  return (
    <div className="page-header flex-shrink-0 no-print flex flex-wrap items-center gap-x-3 gap-y-2.5 px-4 sm:px-6 py-3.5"
         style={{ background: "var(--surface-card)", borderBottom: "1px solid var(--border-subtle)" }}>
      {onMenu && (
        <button onClick={onMenu} aria-label="Open navigation"
                className="nav-menu-btn flex-shrink-0 w-9 h-9 rounded-lg flex items-center justify-center transition-colors"
                style={{ color: "var(--text-dim)", border: "1px solid var(--border-subtle)" }}>
          <Menu size={18} aria-hidden="true" />
        </button>
      )}
      <div className="flex-1 min-w-[150px]">
        <h1 className="fl-page-title text-[17px] font-extrabold tracking-[-0.02em] leading-tight" style={{ color: "var(--text-strong)" }} title={plainText(title).trim() || undefined}>{title}</h1>
        {subtitle && <div className="fl-page-sub text-[12px] mt-1 leading-snug" style={{ color: "var(--text-dim)" }} title={plainText(subtitle).trim() || undefined}>{subtitle}</div>}
        {helper && <p className="fl-page-helper" title={plainText(helper).trim() || undefined}>{helper}</p>}
      </div>
      <ThemeSwitch className="flex-shrink-0" />
      {children && <div className="page-header-actions flex items-center gap-2 flex-wrap">{children}</div>}
    </div>
  );
}

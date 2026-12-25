// src/app/layout/Sidebar.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React from "react";
import { Search, Bell, ChevronsLeft, ChevronsRight } from "lucide-react";
import ShantazLogoSVG from "../../shared/components/ShantazLogoSVG.jsx";
import BrandLogo from "../../shared/components/BrandLogo.jsx";
import UserProfileMenu from "../../shared/components/UserProfileMenu.jsx";
import { navItems } from "./navItems.js";
import { SETTINGS_DEFAULTS } from "../../shared/settingsDefaults.js";

// ─── SIDEBAR ─────────────────────────────────────────────────────────────────

export function Sidebar({ activePage, setActivePage, collapsed, setCollapsed, badges = {}, canView, onSearchOpen, onNotifsOpen, notifCount = 0, settings = SETTINGS_DEFAULTS, mobileOpen = false, onMobileClose = () => {} }) {
  const visible = navItems.filter((item) => canView ? canView(item.id) : true);
  // perf/inp-nav (2026-11-27): a tap highlights the page (and slides the phone
  // drawer away) in the very next frame — only this sidebar re-renders for that;
  // the page switch itself runs as a React transition, so the old page stays on
  // screen until the new one is ready (no blank frame). Same page, same rules.
  const [pending, setPending] = React.useState(null);
  React.useEffect(() => { setPending(null); }, [activePage, mobileOpen]);
  const shownPage = pending ?? activePage;
  const go = (id) => { setPending(id); React.startTransition(() => setActivePage(id)); };

  // 2026-12-16 (role sweep, phone keyboard / screen reader) — on a phone the closed
  // drawer is only slid off screen (transform), so Tab walked through ~20 invisible
  // controls before the page, and opening it left focus behind the backdrop.
  // Phone only (same 767.98px line as the CSS): closed = inert (out of the Tab order
  // and the screen reader); open = focus the current page's entry, Tab stays inside,
  // closing gives focus back to the button that opened it. Desktop / tablet unchanged.
  const asideRef = React.useRef(null);
  const [isPhone, setIsPhone] = React.useState(() => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia("(max-width: 767.98px)").matches);
  React.useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia("(max-width: 767.98px)");
    const on = () => setIsPhone(mq.matches);
    mq.addEventListener ? mq.addEventListener("change", on) : mq.addListener(on);
    return () => { mq.removeEventListener ? mq.removeEventListener("change", on) : mq.removeListener(on); };
  }, []);
  React.useEffect(() => {
    const el = asideRef.current;
    if (!el) return undefined;
    if (!isPhone) { el.removeAttribute("inert"); return undefined; }
    if (!mobileOpen) { el.setAttribute("inert", ""); return undefined; }
    el.removeAttribute("inert");
    const opener = document.activeElement;
    const items = () => Array.from(el.querySelectorAll("button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex='-1'])")).filter((b) => b.getClientRects().length > 0);
    const first = el.querySelector("button.sb-item[aria-current=page]") || items()[0];
    // perf/lag-fix-1221: the drawer's first focus lands right after the paint that slides it in
    // (focusing inside the commit forced a layout of the whole screen: 60–100 ms at 4x CPU).
    let focusRaf = 0, focusTmo = 0;
    const focusFirst = () => {
      const a = document.activeElement;
      if (!first || !first.isConnected || (a && a !== document.body && a !== opener && !el.contains(a))) return;
      try { first.focus({ preventScroll: true }); } catch { first.focus(); }
    };
    if (first) { try { focusRaf = requestAnimationFrame(() => { focusTmo = setTimeout(focusFirst, 0); }); } catch { focusFirst(); } }
    const onKey = (e) => {
      if (e.key !== "Tab") return;
      const list = items(); if (!list.length) return;
      const a = list[0], b = list[list.length - 1];
      const cur = document.activeElement;
      // a panel opened from the drawer (bell, search, profile menu) keeps its own focus
      if (cur && !el.contains(cur) && cur.closest && cur.closest("[role=dialog], [role=alertdialog], [aria-modal=true], [role=menu], [role=listbox]")) return;
      if (!el.contains(cur)) { e.preventDefault(); a.focus(); }
      else if (e.shiftKey && document.activeElement === a) { e.preventDefault(); b.focus(); }
      else if (!e.shiftKey && document.activeElement === b) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      try { cancelAnimationFrame(focusRaf); clearTimeout(focusTmo); } catch { /* ignore */ }
      document.removeEventListener("keydown", onKey);
      if (opener && opener !== document.body && document.contains(opener) && !el.contains(opener) && typeof opener.focus === "function") {
        // perf/lag-fix-1221: give focus back right AFTER the next paint. Closing the drawer by
        // tapping a page commits the new page in this same pass; focusing then forced Chrome to
        // lay the new page out in the middle of the commit (75–300 ms on a phone at 4x CPU) and
        // again for the frame. After the paint the layout is clean and focus costs nothing.
        // Same target; skipped only if the person already put focus somewhere else meanwhile.
        const back = () => {
          const a = document.activeElement;
          if (!document.contains(opener) || (a && a !== document.body && !el.contains(a))) return;
          try { opener.focus({ preventScroll: true }); } catch { /* gone */ }
        };
        try { requestAnimationFrame(() => setTimeout(back, 0)); } catch { back(); }
      }
    };
  }, [isPhone, mobileOpen]);

  // 2026-12-24 (Flow): ONE pill sits behind the current page's entry and slides to the
  // next one (transform only). Placed from the entry's own box in the same commit as the
  // tap; a resize / collapse re-places it with no animation. Decoration only (aria-hidden).
  const navRef = React.useRef(null);
  const pillRef = React.useRef(null);
  const placePill = React.useCallback((animate) => {
    const nav = navRef.current, pill = pillRef.current;
    if (!nav || !pill) return;
    const on = nav.querySelector("button.sb-item.is-active");
    if (!on) { pill.style.opacity = "0"; return; }
    if (!animate || pill.style.opacity !== "1") pill.classList.add("is-still");
    pill.style.width = `${on.offsetWidth}px`; pill.style.height = `${on.offsetHeight}px`;
    const wrap = on.offsetParent && on.offsetParent !== nav ? on.offsetParent : null;   // the entry's own row (position: relative)
    pill.style.transform = `translate(${on.offsetLeft + (wrap ? wrap.offsetLeft : 0)}px, ${on.offsetTop + (wrap ? wrap.offsetTop : 0)}px)`;
    pill.style.opacity = "1";
    if (pill.classList.contains("is-still")) { void pill.offsetWidth; pill.classList.remove("is-still"); }
  }, []);
  React.useLayoutEffect(() => { placePill(true); }, [shownPage, placePill]);
  React.useLayoutEffect(() => { placePill(false); }, [collapsed, visible.length, isPhone, mobileOpen, placePill]);
  React.useEffect(() => {
    const nav = navRef.current;
    if (!nav || typeof ResizeObserver !== "function") return undefined;
    let raf = 0;
    const ro = new ResizeObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => placePill(false)); });
    ro.observe(nav);
    return () => { cancelAnimationFrame(raf); ro.disconnect(); };
  }, [placePill]);

  return (
    <aside ref={asideRef} data-phone-drawer={isPhone ? (mobileOpen ? "open" : "closed") : undefined}
      className={`${collapsed ? "w-16" : "w-60"} app-sidebar sidebar-slate${mobileOpen && !pending ? " is-open" : ""} no-print flex flex-col flex-shrink-0 transition-transform duration-200 overflow-hidden relative`}
    >
      {/* ── Logo + Search/Notif ── */}
      <div className="px-3 pt-4 pb-3 flex-shrink-0 sb-divider">
        {!collapsed ? (
          <>
            {(() => {
              const name   = settings.companyName || "Shantaz Technofoods";
              const spaceI = name.indexOf(" ");
              const line1  = spaceI > 0 ? name.slice(0, spaceI).toUpperCase() : name.toUpperCase();
              const line2  = spaceI > 0 ? name.slice(spaceI + 1).toUpperCase() : "";
              const initial = name[0]?.toUpperCase() || "S";
              return (
                <div className="sb-brand mb-3">
                  <ShantazLogoSVG tone="dark" className="sb-logo-wide" />
                  <BrandLogo logo={settings.logo} size={64} rounded={14} />
                  <div className="min-w-0">
                    <div className="text-[13px] font-extrabold leading-none tracking-widest truncate sb-logo-name">{line1}</div>
                    {line2 && (
                      <div className="text-[9px] font-semibold leading-none tracking-widest mt-1.5 truncate sb-logo-sub">
                        {line2}
                      </div>
                    )}
                    <div className="sb-tagline">Innovation for Life</div>
                  </div>
                </div>
              );
            })()}
            <div className="flex items-center gap-1.5">
              <button onClick={onSearchOpen}
                className={`flex-1 flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-[11px] transition-all sb-search${visible.length <= 1 ? " sb-search-staff" : ""}`}>
                <Search size={14} aria-hidden="true" className="opacity-70" /><span className="flex-1 text-left">Search</span>
                <kbd className="text-[9px] px-1.5 py-0.5 rounded sb-kbd">⌘K</kbd>
              </button>
              <button onClick={onNotifsOpen} aria-label={notifCount > 0 ? `Notifications, ${notifCount} new` : "Notifications"}
                className="relative w-9 h-9 rounded-lg flex items-center justify-center transition-all flex-shrink-0 sb-iconbtn">
                <Bell size={16} aria-hidden="true" />
                {notifCount > 0 && (
                  <span className="sb-count absolute -top-1 -right-1 text-[9px] font-black rounded-full flex items-center justify-center"
                        style={{ background: "#ef4444", color: "#ffffff", minWidth: 16, height: 16, padding: "0 3px", boxShadow: "0 2px 8px rgba(239,68,68,0.5)" }}>
                    {notifCount > 9 ? "9+" : notifCount}
                  </span>
                )}
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-2">
            <BrandLogo logo={settings.logo} size={44} rounded={10} />
            <button onClick={onNotifsOpen} aria-label={notifCount > 0 ? `Notifications, ${notifCount} new` : "Notifications"} className="relative w-9 h-9 rounded-lg flex items-center justify-center transition-all sb-iconbtn">
              <Bell size={16} aria-hidden="true" />
              {notifCount > 0 && (
                <span className="sb-count absolute -top-1 -right-1 text-[9px] font-black rounded-full flex items-center justify-center"
                      style={{ background: "#ef4444", color: "#ffffff", minWidth: 15, height: 15, padding: "0 2px", boxShadow: "0 2px 6px rgba(239,68,68,0.5)" }}>
                  {notifCount > 9 ? "9+" : notifCount}
                </span>
              )}
            </button>
            <button onClick={onSearchOpen} aria-label="Search" className="w-9 h-9 rounded-lg flex items-center justify-center transition-all sb-iconbtn"><Search size={16} aria-hidden="true" /></button>
          </div>
        )}
      </div>

      {/* ── Nav (filtered by role) ── */}
      <nav ref={navRef} aria-label="Pages" className="sb-nav flex-1 py-2 overflow-y-auto px-2 space-y-0.5 relative">
        <span ref={pillRef} className="sb-pill" aria-hidden="true" />
        {visible.map((item) => {
          const isActive = shownPage === item.id;
          return (
            <div key={item.id}>
              {item.section && !collapsed && (
                <div className="px-2.5 pt-5 pb-1.5 text-[9px] font-bold tracking-[0.13em] uppercase sb-section">{item.group || item.section}</div>
              )}
              {/* fix/login-sidebar-a11y: collapsed, the label is hidden and the icon is aria-hidden,
                  so the button had no name at all — name it and show the page name on hover. */}
              <button onClick={() => go(item.id)} aria-current={isActive ? "page" : undefined}
                aria-label={collapsed ? item.label : undefined} title={collapsed ? item.label : undefined}
                className={`sb-item w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg transition-all duration-150 relative ${isActive ? "is-active" : ""}`}>
                {isActive && <div className="sb-indicator" />}
                <div className={`sb-icon w-6 h-6 rounded-lg flex items-center justify-center flex-shrink-0 transition-colors ${isActive ? "is-active" : ""}`}>
                  <item.Icon size={15} strokeWidth={isActive ? 2.4 : 2} aria-hidden="true" />
                  {/* Collapsed, the count has nowhere to sit — but an unread
                      WhatsApp message or a pending item still has to be
                      noticeable, so the number becomes a dot on the icon. */}
                  {collapsed && (badges[item.id] ?? item.badge) > 0 && (
                    <span className="absolute top-1 right-1 w-2 h-2 rounded-full"
                          style={{ background: "#ef4444", boxShadow: "0 0 0 2px var(--sb-bg, #0b1120)" }} />
                  )}
                </div>
                {!collapsed && (
                  <>
                    <span className="flex-1 text-left text-[12.5px] font-medium tracking-[-0.01em]">
                      {item.label}
                    </span>
                    {(() => { const b = badges[item.id] ?? item.badge; return b > 0 ? (
                      <span className="sb-badge text-[9px] font-black px-1.5 py-0.5 rounded-full min-w-[18px] text-center leading-tight"
                            data-tone={item.id==="pending" ? "wait" : item.id==="pipeline" || item.id==="machines" ? "info" : "alert"}>{b}</span>
                    ) : null; })()}
                  </>
                )}
              </button>
            </div>
          );
        })}
      </nav>

      {/* ── User Profile Menu ── */}
      <div className="px-3 pb-3 pt-2 relative sb-divider-top">
        <UserProfileMenu collapsed={collapsed} />
        <button onClick={() => setCollapsed(!collapsed)} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-expanded={!collapsed}
          className="sb-collapse mt-1 w-full flex items-center justify-center gap-1.5 py-1.5 rounded-lg transition-all text-[9px] font-bold tracking-[0.08em] uppercase">
          {collapsed ? <ChevronsRight size={14} aria-hidden="true" /> : <><ChevronsLeft size={13} aria-hidden="true" /><span>Collapse</span></>}
        </button>
      </div>
    </aside>
  );
}

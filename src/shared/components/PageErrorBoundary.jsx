// Catches render errors in the active page so an exception in one component
// can't unmount the entire React tree. The shell (Sidebar + overlays) stays
// usable; the operator can navigate away from the broken page instead of
// hard-refreshing.
//
// Must be a class component — React's getDerivedStateFromError /
// componentDidCatch only exist on classes. There is no functional equivalent.
//
// The fallback shows:
//   - the error message + stack (so operators can paste it into a bug report)
//   - "Try again" — clears the error state, re-renders the same page
//   - "Go to Dashboard" — switches activePage via the provided callback
//   - "Reload app" — last-ditch hard refresh
//
// We also console.error the error with a clear tag so it's findable in the
// browser devtools. Vercel + Sentry-like tooling can pick it up from there.

import { Component, Fragment } from "react";
import { reportError, reportSelfHeal } from "../sentry.js";
import { isSupabaseEnabled } from "../../config/env.js";
import { AUTO_RETRY_MS, HEALING_TEXT, mayAutoRetry } from "../../utils/selfHeal.js";

// 2026-12-17 (feat/self-healing-errors) — owner 16:29: "if an error happens it
// fixes itself". On a render crash the page is first remounted once, after
// AUTO_RETRY_MS, with a calm "Fixing this page…" note meanwhile (a crash from a
// moment's bad data — a half-arrived refetch — is usually gone by then). Only if
// it crashes again does the error screen below show, exactly as before, with the
// same buttons. One automatic retry per AUTO_RETRY_COOLDOWN_MS, so it never loops.
// A recovery is reported to Sentry tagged self_heal=true.
// (AUTO_RETRY_MS, HEALING_TEXT and the pure mayAutoRetry live in utils/selfHeal.js.)

// E2E only (never in a Supabase build, i.e. never on Trial or Live — the JSX below is
// guarded by the build-time constant import.meta.env.VITE_USE_SUPABASE, so a Supabase
// build drops this code entirely): the page named
// in sessionStorage "erp_e2e_crash_page" throws on its first CRASH_PROBE_THROWS render
// attempts of this page load (React itself retries a failed render once, so 2 throws
// reach this boundary once), or on every render when "erp_e2e_crash_mode" is "always".
// The browser suite tests/e2e/self-heal.mjs uses it to prove the retry above heals a
// one-time crash and that a lasting crash still shows the error screen.
export const CRASH_PROBE_THROWS = 2;
let crashProbeThrows = 0;
function E2ECrashProbe({ pageId }) {
  let want = null, mode = "";
  try { want = sessionStorage.getItem("erp_e2e_crash_page"); mode = sessionStorage.getItem("erp_e2e_crash_mode") || ""; } catch { return null; }
  if (!want || want !== pageId) return null;
  if (mode === "always" || crashProbeThrows < CRASH_PROBE_THROWS) { crashProbeThrows++; throw new Error("E2E one-time render crash"); }
  return null;
}

const TAG = "%c[PageErrorBoundary]";
const TAG_STYLE = "background:#7f1d1d;color:#fff;padding:2px 6px;border-radius:4px;font-weight:bold";

export default class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, info: null, key: 0, healing: false };
    this.lastAutoRetryAt = 0;
    this.retryTimer = null;
    this.healPending = false;
  }

  componentWillUnmount() {
    if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
  }

  static getDerivedStateFromError(error) {
    // Surface the error into state on the same render so the fallback renders
    // instead of the children.
    return { error };
  }

  componentDidCatch(error, info) {
    // info.componentStack is the React component stack (more useful than
    // error.stack for figuring out which page broke). Log both unconditionally
    // so the operator can copy them out.
    // eslint-disable-next-line no-console
    console.error(TAG, TAG_STYLE, "Render error in", this.props.pageId || "(unknown page)");
    // eslint-disable-next-line no-console
    console.error(TAG, TAG_STYLE, "error:", error);
    // eslint-disable-next-line no-console
    console.error(TAG, TAG_STYLE, "componentStack:", info?.componentStack || "(empty)");
    // 2026-12-10 (fix batch #8) — a page crash is reported to Sentry too, like
    // AppErrorBoundary (this boundary catches first, so it never reached Sentry).
    try { reportError(error, { page: this.props.pageId || "(unknown page)", componentStack: info?.componentStack || "" }); } catch { /* never break the fallback */ }
    this.setState({ info });
    // Self-heal: remount the page once after AUTO_RETRY_MS (never twice within the cooldown).
    const now = Date.now();
    if (!this.retryTimer && mayAutoRetry(this.lastAutoRetryAt, now)) {
      this.lastAutoRetryAt = now;
      this.setState({ healing: true });
      // (Navigating to another page clears this timer in componentDidUpdate.)
      this.retryTimer = setTimeout(() => {
        this.retryTimer = null;
        this.healPending = true;
        this.setState((s) => ({ error: null, info: null, healing: false, key: s.key + 1 }));
      }, AUTO_RETRY_MS);
    } else if (this.state.healing && !this.retryTimer) {
      this.setState({ healing: false });
    }
  }

  componentDidUpdate(prevProps, prevState) {
    // Auto-reset when the operator navigates to a different page. Without
    // this, switching away after a crash would still show the fallback for
    // the new page because the boundary's error state is sticky.
    if (prevProps.pageId !== this.props.pageId && this.state.error) {
      if (this.retryTimer) { clearTimeout(this.retryTimer); this.retryTimer = null; }
      this.healPending = false;
      this.setState({ error: null, info: null, healing: false });
    }
    // The automatic retry rendered without a crash: the page healed itself.
    if (this.healPending && !this.state.error && prevState && prevState.error) {
      this.healPending = false;
      try { reportSelfHeal("page_retry_recovered", { page: this.props.pageId || "(unknown page)" }); } catch { /* best effort */ }
    } else if (this.healPending && this.state.error) {
      this.healPending = false;   // crashed again: the error screen stays (no second automatic retry)
    }
  }

  render() {
    if (!this.state.error) {
      // key: the automatic retry (and Try again) remounts the page, not just re-renders it.
      return (
        <Fragment key={this.state.key}>
          {import.meta.env.VITE_USE_SUPABASE !== "true" && !isSupabaseEnabled() && <E2ECrashProbe pageId={this.props.pageId} />}
          {this.props.children}
        </Fragment>
      );
    }

    // Healing also on the very first fallback render (componentDidCatch has not run yet,
    // so `info` is still empty): no one-frame flash of the error screen before it.
    const willHeal = !this.state.info && !this.retryTimer && !this.healPending && mayAutoRetry(this.lastAutoRetryAt);
    if (this.state.healing || willHeal) {
      return (
        <div className="flex-1 overflow-y-auto" data-page-healing>
          <div className="max-w-md mx-auto px-4 pt-24 pb-16">
            <div role="status" aria-live="polite" className="rounded-2xl p-6 text-center text-sm font-bold"
                 style={{ background: "var(--surface-card)", border: "1px solid var(--border-rim)", color: "var(--text-strong)", boxShadow: "0 12px 32px rgba(15,20,28,0.10)" }}>
              {HEALING_TEXT}
            </div>
          </div>
        </div>
      );
    }

    const { error, info } = this.state;
    const onHome   = this.props.onNavigateHome;
    const onRetry  = () => this.setState({ error: null, info: null, key: this.state.key + 1 });
    const onReload = () => { try { window.location.reload(); } catch {} };

    return (
      <div className="flex-1 overflow-y-auto" style={{ background: "#F7F3EB" }}>
        <div className="max-w-2xl mx-auto py-16 px-6">
          <div className="rounded-2xl p-6"
               style={{ background: "#FFFFFF", border: "1px solid rgba(239,68,68,0.35)", boxShadow: "0 24px 60px rgba(15,20,28,0.14)" }}>
            <div className="flex items-center gap-3 mb-3">
              <div className="text-3xl">⚠️</div>
              <div>
                <div className="text-sm font-black text-red-400">Something went wrong on this page</div>
                <div className="text-[12px] text-slate-500 mt-0.5">
                  The rest of the app is still usable — pick a different page from the sidebar, or try again below.
                </div>
              </div>
            </div>

            <div className="rounded-xl p-3 mb-4 text-[12px] text-slate-700 font-mono whitespace-pre-wrap break-words"
                 style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.18)", maxHeight: 280, overflow: "auto" }}>
              <div className="font-bold text-red-300 mb-1">{error?.name || "Error"}: {error?.message || String(error)}</div>
              {info?.componentStack && (
                <div className="text-slate-500 mt-2 text-[12px] leading-relaxed">{info.componentStack.trim()}</div>
              )}
              {!info?.componentStack && error?.stack && (
                <div className="text-slate-500 mt-2 text-[12px] leading-relaxed">{String(error.stack)}</div>
              )}
            </div>

            <div className="flex flex-wrap gap-2">
              <button onClick={onRetry}
                      className="text-[12px] font-bold px-3 py-1.5 rounded-lg text-white border transition-all"
                      style={{ background: "#2640B0", borderColor: "rgba(38, 64, 176,0.5)", color: "#ffffff" }}>
                ↻ Try again
              </button>
              {onHome && (
                <button onClick={() => { this.setState({ error: null, info: null }); onHome(); }}
                        className="text-[12px] font-bold px-3 py-1.5 rounded-lg text-slate-600 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all">
                  🏠 Go to Dashboard
                </button>
              )}
              <button onClick={onReload}
                      className="text-[12px] font-bold px-3 py-1.5 rounded-lg text-slate-600 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all">
                🔄 Reload page
              </button>
            </div>

            <div className="text-[12px] text-slate-600 mt-3">
              Page: <span className="font-mono text-slate-500">{this.props.pageId || "(unknown)"}</span>
              {" · "}Build: <span className="font-mono text-slate-500">{this.props.buildTag || "(unset)"}</span>
            </div>
          </div>

          <div className="text-[12px] text-slate-600 text-center mt-4">
            A full report has been printed to the browser console (look for <span className="font-mono text-slate-400">[PageErrorBoundary]</span>).
          </div>
        </div>
      </div>
    );
  }
}

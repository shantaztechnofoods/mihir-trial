// Realtime subscriptions for the tables the UI must never show stale.
// Each handler receives the postgres_changes payload and triggers a re-fetch via the
// store callbacks passed in. Keep payload-handling simple: refetch on any change is
// safer than per-row diffing and keeps the React state authoritative.
//
// Usage in App.jsx:
//   useRealtimeTables({
//     onItemsChange: () => fetchItems().then(setItems),
//     onPosChange:   () => fetchPOs().then(setPos),
//     ...
//   });

import { useEffect, useRef } from "react";
import { isSupabaseEnabled } from "../config/env.js";
import { getSupabase } from "../supabase/client.js";
import { makeCoalescer } from "./coalesce.js";
import { makeCatchUpScheduler, makeHiddenTabPauser, hiddenUnsubscribeMs, reportRealtimeSim, setExpectedRealtimeRejoin, isExpectedRealtimeRejoin, pullRefreshCatchUp } from "./scale.js";
import { makeHiddenClock, shouldReconnect, ensureRealtimeConnected, reconnectReport } from "./wakeUp.js";   // 2026-12-17 (PR #698 self-heal)
import { reportSelfHeal } from "../utils/selfHealReport.js";
import { setLiveStatus, channelStatusToLive, registerRefresher } from "./liveStatus.js";   // 2026-12-17 (owner 16:26): status + pull-to-refresh for the UI, display only

// 2026-11-04 — every handler below refetches its WHOLE table. A single BOM
// issue writes dozens of stock_movements / items rows; without coalescing,
// each of ~300 open tablets fired one full refetch per row (a refetch storm
// that hammers PostgREST and can land responses out of order). Events for one
// table are now coalesced: one refetch REALTIME_DEBOUNCE_MS after the last
// event, and never later than REALTIME_MAX_WAIT_MS after the first.
//
// 2026-12-17 (scale to 200 users, phase 1) — one coalescer per REFETCH (callback),
// not per table: items + stock_movements both reload the stock, pending-job rows +
// part receipts both reload the jobs list, so a BOM issue that writes both tables
// costs one refetch, not two. The window is 1–2 s (1 s quiet, at most 1.5 s, plus
// 0–0.5 s random jitter per burst) so 200 tablets do not refetch in the same instant.
export const REALTIME_DEBOUNCE_MS = 1000;
// PR #698: per tab (module scope, survives a remount on sign-out / sign-in) — the last realtime_reconnect Sentry event.
let lastReconnectEventAt = 0;
export const REALTIME_MAX_WAIT_MS = 1500;
export const REALTIME_JITTER_MS = 500;

// 2026-11-04 (fix/live-sync) — the subscription map. Every table the client
// reads is either here (live: a realtime event refetches it on every screen)
// or in REALTIME_STATIC_TABLES with the reason it is not. Unit-tested against
// every `.from("…")` in src/ so a new table cannot quietly go stale.
export const REALTIME_TABLE_CALLBACKS = Object.freeze({
  items:                  "onItemsChange",
  stock_movements:        "onMovementsChange",
  purchase_orders:        "onPosChange",
  inward_log:             "onInwardChange",
  outward_log:            "onOutwardChange",
  machine_log:            "onMachinesChange",
  pending_log:            "onPendingChange",
  handover_events:        "onHandoversChange",
  pending_handover_items: "onPendingItemsChange",
  pending_item_receipts:  "onPendingItemsChange",   // folded into fetchPendingItems()
  checklist_responses:    "onChecklistResponsesChange",
  department_ratings:     "onRatingsChange",
  machine_attachments:    "onAttachmentsChange",
  bom_definitions:        "onBomsChange",
  checklist_templates:    "onChecklistTemplatesChange",
  settings:               "onSettingsChange",
  vendors:                "onVendorsChange",
  follow_ups:             "onFollowUpsChange",
});
export const REALTIME_STATIC_TABLES = Object.freeze({
  machine_dispatches:  "dispatch photo read on demand only; the live dispatch state comes with machine_log.dispatch (migration 114)",
  audit_log:           "not in the realtime publication; Audit Trail refetches itself (subscribeAudit)",
  users:               "login / users area — not in the publication (off-limits)",
  roles:               "login / users area — not in the publication (off-limits)",
  v_dept_roster:       "view over users — read once at mount",
  item_history:        "loaded on demand when an item's history is opened",
  item_import_batches: "Admin Import sheet: recent imports read when the dialog opens (migration 122)",
  employee_signatures: "the signed-in user's own signature only",
});

export function useRealtimeTables({
  onItemsChange,
  onMovementsChange,
  onPosChange,
  onInwardChange,
  onOutwardChange,
  onAuditChange,
  onMachinesChange,
  onPendingChange,
  onHandoversChange,
  // Migration 053 — the four Machine Tracker side tables are in the realtime
  // publication too. Each callback refetches its own list.
  onPendingItemsChange,
  onChecklistResponsesChange,
  onRatingsChange,
  onAttachmentsChange,
  // 2026-11-04 (fix/live-sync) — added to the publication in production:
  // BOM definitions (incl. photos), checklist templates, the org settings row
  // (company name / logo / employees), vendors and PO follow-ups.
  onBomsChange,
  onChecklistTemplatesChange,
  onSettingsChange,
  onVendorsChange,
  onFollowUpsChange,
} = {}) {
  // Catch-up refetch. A tablet that slept through a shift, or dropped off
  // WiFi, missed every realtime event in between and the channel does not
  // replay them. When the page becomes visible again, or the browser comes
  // back online, refetch every subscribed table once (debounced, so the two
  // events firing together — the usual case — cost one round of fetches).
  const cbRef = useRef({});
  // Set by the channel effect below; lets the subscribe callback trigger the
  // same catch-up refetch after the channel recovers from an error.
  const catchUpRef = useRef(null);
  cbRef.current = { onItemsChange, onMovementsChange, onPosChange, onInwardChange, onOutwardChange, onMachinesChange, onPendingChange, onHandoversChange, onPendingItemsChange, onChecklistResponsesChange, onRatingsChange, onAttachmentsChange, onBomsChange, onChecklistTemplatesChange, onSettingsChange, onVendorsChange, onFollowUpsChange };
  // 2026-12-17 (scale, phase 1): true while the hidden-tab pause has left the
  // channel and the rejoin has not reached SUBSCRIBED yet — the rejoin then runs
  // the catch-up itself, AFTER the new channel is live, so no event falls between.
  const pausedRef = useRef(false);
  useEffect(() => {
    if (!isSupabaseEnabled()) return;
    if (typeof document === "undefined" || typeof window === "undefined") return;
    // The body is startCatchUp below (exported so tests can run it: pull-to-refresh, sign-out cleanup).
    return startCatchUp({ cbRef, catchUpRef, pausedRef });
  }, []);

  useEffect(() => {
    if (!isSupabaseEnabled()) return;
    const c = getSupabase();
    if (!c) return;

    // 2026-12-17 (scale, phase 1) — the channel can be left and joined again
    // (hidden-tab pause). `gen` numbers each join: an event or status from an
    // older channel is ignored, so a channel that is still closing can never
    // double an update. A rejoin uses a new topic name, never the closing one.
    let gen = 0;
    let ch = null;
    let coalescers = [];
    let rejoining = false;
    let slowRejoin = null;
    let disposed = false;
    const join = () => {
      const my = ++gen;
      const chan = c.channel(my === 1 ? "erp-realtime" : `erp-realtime-${my}`);
      const wired = [];
      const runs = new Map();   // callback → its coalescer (shared by the tables that reload the same list)
      const wire = (table, cb) => {
        if (!cb) return;
        wired.push(table);
        let run = runs.get(cb);
        if (!run) {
          run = makeCoalescer((payload) => {
            try { cb(payload); } catch (e) { console.error(`[realtime:${table}] handler threw`, e); }
          }, { wait: REALTIME_DEBOUNCE_MS, maxWait: REALTIME_MAX_WAIT_MS, jitter: REALTIME_JITTER_MS });
          runs.set(cb, run);
        }
        chan.on("postgres_changes", { event: "*", schema: "public", table }, (payload) => {
          if (my !== gen || disposed) return;
          console.info(`[realtime:${table}]`, payload?.eventType, payload?.new?.id || payload?.old?.id);
          run(payload);
        });
      };
      // The 5 inventory-critical tables (per spec) + machine/pending for live workflow sync.
      wire("items",            onItemsChange);
      wire("stock_movements",  onMovementsChange);
      wire("purchase_orders",  onPosChange);
      wire("inward_log",       onInwardChange);
      wire("outward_log",      onOutwardChange);
      wire("audit_log",        onAuditChange);
      wire("machine_log",      onMachinesChange);
      wire("pending_log",      onPendingChange);
      // handover_events — the department-to-department baton.
      //
      // This was the one table in the workflow with no subscription, and the
      // omission was invisible on a desktop where people reload all day. On the
      // factory floor it is not: Assembly sends a machine on, and the tablet
      // standing in Mechanical goes on showing nothing at all until somebody
      // thinks to pull-to-refresh. The receiving department cannot accept work it
      // cannot see. Wiring it is the difference between a shared tablet being a
      // live queue and being a stale screenshot.
      wire("handover_events",  onHandoversChange);
      // Migration 053 — pending jobs, checklist responses, ratings and
      // attachments: raised on one tablet, read on the next department's.
      wire("pending_handover_items", onPendingItemsChange);
      wire("checklist_responses",    onChecklistResponsesChange);
      wire("department_ratings",     onRatingsChange);
      wire("machine_attachments",    onAttachmentsChange);
      // Part receipts are folded into the pending-items list (fetchPendingItems).
      wire("pending_item_receipts",  onPendingItemsChange);
      // 2026-11-04 (fix/live-sync) — the five tables added to the publication.
      wire("bom_definitions",        onBomsChange);
      wire("checklist_templates",    onChecklistTemplatesChange);
      wire("settings",               onSettingsChange);
      wire("vendors",                onVendorsChange);
      wire("follow_ups",             onFollowUpsChange);

      // supabase-js rejoins a dropped channel by itself, but events sent while
      // it was down are not replayed — refetch once when it comes back.
      let hadError = false;
      // PR #700 Live pill: every join (the first one AND the rejoin after the hidden-tab
      // leave) starts as "connecting", so the pill never says Live before SUBSCRIBED.
      setLiveStatus("connecting");
      chan.subscribe((status, err) => {
        if (my !== gen || disposed) return;   // an older (left) channel's CLOSED never reaches the pill
        { const live = channelStatusToLive(status); if (live) setLiveStatus(live); }   // 2026-12-17 (owner 16:26): MT "Live" pill
        if (status === "SUBSCRIBED") {
          console.info(`[realtime] subscribed to ${wired.length} tables:`, wired.join(", "));
          if (rejoining) {
            // Back from the hidden-tab pause: the new channel is live — now catch up once.
            rejoining = false; hadError = false; pausedRef.current = false;
            setExpectedRealtimeRejoin(false);   // the planned rejoin is done (see scale.js §4)
            clearTimeout(slowRejoin); slowRejoin = null;
            try { catchUpRef.current?.("rejoined"); } catch {}
          } else if (hadError) { hadError = false; try { catchUpRef.current?.("resubscribed"); } catch {} }
        }
        if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") { hadError = true; console.warn(`[realtime] channel ${status} (auto-retrying)`, err?.message || err); }
      });
      ch = chan;
      coalescers = [...runs.values()];
      reportRealtimeSim({ state: "live", gen: my });
    };
    const leave = () => {
      for (const r of coalescers) { try { r.cancel(); } catch {} }
      coalescers = [];
      const old = ch;
      ch = null;
      gen++;   // anything still arriving on the old channel is ignored
      if (old) { try { Promise.resolve(c.removeChannel(old)).catch(() => {}); } catch {} }
    };
    join();

    // 2026-12-17 (scale, phase 1) — a tab hidden for 2 minutes leaves the channel
    // (the socket then closes by itself); visible again → rejoin, then catch up.
    const pauser = makeHiddenTabPauser({
      hideAfterMs: hiddenUnsubscribeMs(),
      // setExpectedRealtimeRejoin(true): the socket closing now and connecting again on wake
      // is EXPECTED — PR #698's self-heal reporter reads isExpectedRealtimeRejoin() (scale.js §4).
      onPause: () => { pausedRef.current = true; setExpectedRealtimeRejoin(true); leave(); console.info("[realtime] tab hidden 2 min — left the channel"); reportRealtimeSim({ state: "paused" }); },
      onResume: () => {
        rejoining = true;
        join();
        // Not SUBSCRIBED in 10 s (weak Wi-Fi)? Refresh the lists anyway; the
        // channel keeps retrying and catches up again when it is back.
        clearTimeout(slowRejoin);
        slowRejoin = setTimeout(() => { slowRejoin = null; if (disposed || !rejoining) return; pausedRef.current = false; setExpectedRealtimeRejoin(false); try { catchUpRef.current?.("rejoin-slow"); } catch {} }, 10000);
      },
    });
    const hasDoc = typeof document !== "undefined";
    const onVis = () => { if (document.visibilityState === "hidden") pauser.hidden(); else pauser.visible(); };
    if (hasDoc) {
      document.addEventListener("visibilitychange", onVis);
      if (document.visibilityState === "hidden") pauser.hidden();
    }

    return () => {
      disposed = true;
      pauser.dispose();
      if (hasDoc) document.removeEventListener("visibilitychange", onVis);
      clearTimeout(slowRejoin);
      pausedRef.current = false;
      setExpectedRealtimeRejoin(false);
      leave();
    };
  }, [onItemsChange, onMovementsChange, onPosChange, onInwardChange, onOutwardChange, onAuditChange, onMachinesChange, onPendingChange, onHandoversChange, onPendingItemsChange, onChecklistResponsesChange, onRatingsChange, onAttachmentsChange, onBomsChange, onChecklistTemplatesChange, onSettingsChange, onVendorsChange, onFollowUpsChange]);
}

// 2026-12-17 (PR #698, merged with #700 + #705): the catch-up effect of useRealtimeTables as a
// plain function, so tests/selfHeal.test.mjs can run it for real (pull-to-refresh runs the
// catch-up at once; the sign-out cleanup throws nothing and unregisters). `document` / `window` /
// `getClient` default to the browser's; tests pass fakes. Returns the cleanup.
export function startCatchUp({ cbRef, catchUpRef, pausedRef = { current: false }, document = globalThis.document, window = globalThis.window, getClient = getSupabase }) {
  // 2026-12-17 (scale, phase 1) — 0–5 s random jitter, and never twice within
  // 60 s (a request inside the gap runs once when the gap ends, so nothing is
  // missed). The login hydration counts as the first catch-up. Each refetch runs
  // once even when two tables share it (items + stock_movements → one reload).
  const sched = makeCatchUpScheduler((why) => {
    console.info(`[realtime] catch-up refetch (${why})`);
    const seen = new Set();
    for (const [name, cb] of Object.entries(cbRef.current)) {
      if (typeof cb !== "function" || seen.has(cb)) continue;
      seen.add(cb);
      try { cb({ eventType: "CATCH_UP", why }); } catch (e) { console.error(`[realtime] catch-up ${name} threw`, e); }
    }
    reportRealtimeSim({ state: "catch-up", why });
  }, { lastRunAt: Date.now() });
  const catchUp = (why, opts) => sched.request(why, opts);
  catchUpRef.current = catchUp;
  // 2026-12-17 (watcher round 1 on #705) — pull-to-refresh (PR #700) is an explicit
  // user request: it runs the catch-up AT ONCE ({ immediate: true }), never waiting for
  // the 0–5 s jitter or the 60 s gap. Wake / online / rejoin keep the jittered schedule.
  const pullRefresh = pullRefreshCatchUp(catchUp);   // = (why) => catchUp(why, { immediate: true })
  const unregister = registerRefresher(pullRefresh);   // 2026-12-17: pull-to-refresh runs this same catch-up refetch
  // PR #698 self-heal, layered on #705: waking after > 2 min hidden, or "online", makes sure the
  // realtime socket is connected (supabase-js connect() is a no-op when it is up; no new channel,
  // so no duplicate subscription) and reports it — an EXPECTED rejoin after the hidden-tab pause
  // (scale.js isExpectedRealtimeRejoin) is a breadcrumb only, any other reconnect at most one
  // Sentry event per tab per 10 min (wakeUp.js reconnectReport).
  const hidden = makeHiddenClock();
  const wake = (why, hiddenMs) => {
    // Watcher round 4 on #698: while #705's hidden-tab pause has left the channel, its own rejoin
    // handles the socket. connect() here would reopen an EMPTY socket that keeps heartbeating
    // (e.g. an "online" event while the tab is still hidden) and defeat the pause.
    if (pausedRef.current) return;
    if (!shouldReconnect(why, hiddenMs)) return;
    const reconnected = ensureRealtimeConnected(getClient());
    const now = Date.now();
    const r = reconnectReport({ reconnected, expected: isExpectedRealtimeRejoin(), lastEventAt: lastReconnectEventAt, now });
    if (r.event) lastReconnectEventAt = now;
    try { reportSelfHeal(r.kind, { why, hidden_s: Math.round((hiddenMs || 0) / 1000), expected: r.expected }, { breadcrumbOnly: !r.event }); } catch { /* best effort */ }
  };
  const onWakeVis = () => { if (document.visibilityState !== "visible") hidden.hide(); else wake("visible", hidden.wake()); };
  const onWakeOnline = () => wake("online", 0);
  const onVis = () => { if (document.visibilityState === "visible" && !pausedRef.current) catchUp("visible"); };
  // While the hidden-tab pause has left the channel, the rejoin catches up after SUBSCRIBED.
  const onOnline = () => { if (!pausedRef.current) catchUp("online"); };
  document.addEventListener("visibilitychange", onWakeVis);   // PR #698 self-heal (before the catch-up)
  window.addEventListener("online", onWakeOnline);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("online", onOnline);
  return () => {
    sched.cancel();
    catchUpRef.current = null;
    unregister();
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("online", onOnline);
    document.removeEventListener("visibilitychange", onWakeVis);
    window.removeEventListener("online", onWakeOnline);
  };
}

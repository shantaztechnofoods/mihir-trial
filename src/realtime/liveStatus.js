// src/realtime/liveStatus.js — the realtime connection status, readable by any screen.
//
// 2026-12-17 (owner 16:26, MT premium item 1 "Live dot"): until now the channel status of
// useRealtimeTables only went to console.info / console.warn. This tiny store carries it to
// the UI without touching the subscription logic: the hook reports what supabase-js tells it
// (SUBSCRIBED / CHANNEL_ERROR / TIMED_OUT / CLOSED), the Machine Tracker header shows a calm pill.
//
// It also carries ONE "refresh now" entry point (pull-to-refresh on a phone): useRealtimeTables
// registers its existing catch-up refetch (the same one that runs when a tablet wakes up or comes
// back online); the localStorage build registers a re-read of the saved data. No new fetch path.
//
// Display only: no database, no write.
import { useSyncExternalStore } from "react";

// Raw states: "local" (no Supabase — localStorage build), "connecting", "live", "reconnecting".
// "offline" is never stored: it comes from the browser's own online flag (see liveStatusView).
export const LIVE_STATES = Object.freeze(["local", "connecting", "live", "reconnecting"]);

let state = "connecting";
const subs = new Set();
const emit = () => { for (const fn of subs) { try { fn(); } catch { /* a listener must never break the hook */ } } };

export function setLiveStatus(next) {
  if (!LIVE_STATES.includes(next) || next === state) return;
  state = next;
  emit();
}
export const getLiveStatus = () => state;
export function subscribeLiveStatus(fn) { subs.add(fn); return () => subs.delete(fn); }

// Map a raw supabase-js channel status to ours. Unknown → null (leave as is).
export function channelStatusToLive(status) {
  if (status === "SUBSCRIBED") return "live";
  if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") return "reconnecting";
  return null;
}

// What the pill shows. Pure, unit-tested. `supabase` false → never "Live".
//   tone: "live" (green) · "wait" (amber) · "off" (grey) · null (show nothing)
export function liveStatusView({ supabase, status, online }) {
  if (!supabase) return { key: "local", tone: "off", text: "Offline mode", title: "This copy keeps data on this device only — not connected to the server" };
  if (online === false) return { key: "offline", tone: "off", text: "Offline — showing saved data", title: "No internet. You are seeing the data saved on this device; it updates when the internet is back." };
  if (status === "live") return { key: "live", tone: "live", text: "Live", title: "Connected — changes from other phones and tablets appear here by themselves" };
  if (status === "reconnecting") return { key: "reconnecting", tone: "wait", text: "Reconnecting…", title: "The live connection dropped. Trying again by itself; data on screen may be a few seconds old." };
  return { key: "connecting", tone: "wait", text: "Connecting…", title: "Connecting to the server…" };
}

export function useLiveStatus() {
  return useSyncExternalStore(subscribeLiveStatus, getLiveStatus, getLiveStatus);
}

// ── Pull-to-refresh entry point ──────────────────────────────────────────
let refresher = null;
export function registerRefresher(fn) {
  refresher = typeof fn === "function" ? fn : null;
  return () => { if (refresher === fn) refresher = null; };
}
// Runs the registered refresh once. Returns true when something ran.
export function requestRefresh(why = "pull") {
  if (!refresher) return false;
  try { refresher(why); return true; } catch (e) { console.warn("[live] refresh failed", e); return false; }
}

// ── e2e test seam (same idea as window.__erpVoiceTranscribe) ─────────────
// window.__erpLiveSim = { status: "live" | "reconnecting" | "connecting" } set BEFORE the app loads
// makes the pill behave as a Supabase build with that channel status. Display only — nothing
// connects, nothing is written. Absent in real use.
export function liveSim() {
  if (typeof window === "undefined") return null;
  const s = window.__erpLiveSim;
  return s && typeof s === "object" && LIVE_STATES.includes(s.status) ? s : null;
}

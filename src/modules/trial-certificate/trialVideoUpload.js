// src/modules/trial-certificate/trialVideoUpload.js — 2026-12-14 (owner 17:56 / 17:58): the trial video
// goes from the phone STRAIGHT to Google Drive in 8 MB pieces (Drive resumable upload). The Edge Function
// trial-video opens the session, tells how much Drive already holds (resume after weak Wi-Fi) and shares
// the finished file "anyone with the link can view". No video byte passes through our server.
//
// Test seam (e2e only, same idea as window.__erpVoiceTranscribe): window.__erpTrialVideo =
//   { invoke(name, { body }) → { data, error },  put(url, blob, headers, onProgress) → { status, range, text } }.
import { isSupabaseEnabled } from "../../config/env.js";
import { getSupabase } from "../../supabase/client.js";
import { TV_MAX_TRIES, TV_SKIP_REASONS, tvBackoffMs, tvErrorText, tvFnCode, tvNextChunk, tvParseRange } from "./trialVideoRules.js";

export const TRIAL_VIDEO_FN = "trial-video";

const seam = () => (typeof window !== "undefined" && window.__erpTrialVideo && typeof window.__erpTrialVideo.invoke === "function" ? window.__erpTrialVideo : null);

/** Can a trial video be uploaded here? Production (Supabase) or the e2e seam. Local/offline dev: no. */
export function trialVideoServerOn() {
  try { return !!seam() || isSupabaseEnabled(); } catch { return false; }
}

// Real PUT of one piece, with upload progress. Never throws: a network failure is { status: 0 }.
// The Range header is read from getAllResponseHeaders() (Drive does not expose it to pages; reading
// it by name would print a console error) — when it is missing, the server "status" call is asked.
function xhrPut(url, blob, headers, onProgress) {
  return new Promise((resolve) => {
    let x;
    try {
      x = new XMLHttpRequest();
      x.open("PUT", url);
      for (const [k, v] of Object.entries(headers || {})) x.setRequestHeader(k, v);
      x.timeout = 180000;
      if (x.upload) x.upload.onprogress = (e) => { if (onProgress && e && e.lengthComputable !== false) onProgress(e.loaded || 0); };
      x.onload = () => {
        const all = String(x.getAllResponseHeaders() || "");
        const m = /^range:\s*(.+)$/im.exec(all);
        resolve({ status: x.status, range: m ? m[1].trim() : "", text: x.responseText || "" });
      };
      x.onerror = () => resolve({ status: 0, range: "", text: "" });
      x.ontimeout = () => resolve({ status: 0, range: "", text: "" });
      x.onabort = () => resolve({ status: -1, range: "", text: "" });
      x.send(blob);
    } catch { resolve({ status: 0, range: "", text: "" }); }
  });
}

async function readFnError(error) {
  const ctx = error && error.context;
  const status = ctx && typeof ctx.status === "number" ? ctx.status : 0;
  const name = (error && error.name) || "";
  let j = null;
  try { if (ctx && typeof ctx.json === "function") j = await ctx.json(); } catch { /* not JSON (gateway page, not deployed) */ }
  return { code: tvFnCode({ status, code: (j && j.code) || "", name }), error: (j && (j.error || j.message)) || (error && error.message) || "" };
}

function defaultDeps() {
  const s = seam();
  if (s) return { invoke: s.invoke, put: s.put || xhrPut, sleep: s.sleep || ((ms) => new Promise((r) => setTimeout(r, ms))) };
  const client = isSupabaseEnabled() ? getSupabase() : null;
  return {
    invoke: client ? (name, opts) => client.functions.invoke(name, opts) : null,
    put: xhrPut,
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  };
}

/**
 * One uploader per "Upload trial video" screen.
 * dispatch(event) feeds tvReduce; onUploaded({ fileId, url, name }) is called once Drive has the file
 * and it is shared (the caller saves the link on the machine(s)).
 * deps (tests): { invoke, put, sleep }.
 */
export function createTrialVideoUploader({ dispatch, onUploaded, deps = null }) {
  const d = deps || defaultDeps();
  let file = null, name = "", session = "", total = 0, fileId = "", stopped = false, running = false;

  const call = async (body) => {
    if (!d.invoke) return { ok: false, code: "unreachable", error: "Video upload needs the server (this is the offline mode)." };
    try {
      const { data, error } = await d.invoke(TRIAL_VIDEO_FN, { body });
      if (error) return { ok: false, ...(await readFnError(error)) };
      if (data && data.error) return { ok: false, code: data.code || "failed", error: data.error };
      return { ok: true, data: data || {} };
    } catch (e) { return { ok: false, code: tvFnCode({ thrown: true }), error: String((e && e.message) || e) }; }
  };
  const fail = (code, error) => { dispatch({ type: "error", code, error: tvErrorText(code, error) }); };

  async function finish() {
    dispatch({ type: "uploaded" });
    for (let t = 1; ; t++) {
      const r = await call({ action: "finish", fileId });
      if (stopped) return;
      if (r.ok && r.data.fileId && r.data.url) { await onUploaded({ fileId: r.data.fileId, url: r.data.url, name: r.data.name || name }); return; }
      if (!r.ok && r.code !== "unreachable" && r.code !== "failed" && r.code !== "drive") { fail(r.code, r.error); return; }
      if (t >= 3) { dispatch({ type: "paused", error: "The video is in Drive, but sharing it did not finish. Press Retry." }); return; }
      await d.sleep(tvBackoffMs(t));
    }
  }

  async function status() {
    const r = await call({ action: "status", sessionUrl: session, size: total });
    if (!r.ok) return r;
    if (r.data.done) { fileId = String(r.data.fileId || ""); return { ok: true, done: !!fileId, received: total }; }
    return { ok: true, received: Math.max(0, Math.min(total, Number(r.data.received) || 0)) };
  }

  async function loop(offset) {
    let tries = 0;
    let at = offset;
    while (!stopped) {
      const ch = tvNextChunk(at, total);
      if (!ch) {   // every byte sent, but no final answer seen: ask Drive
        const st = await status();
        if (st.ok && st.done) return finish();
        if (st.ok && st.received < total) { at = st.received; continue; }
        fail(st.code || "failed", st.error || "Drive did not confirm the video. Press Upload again.");
        return;
      }
      const res = await d.put(session, file.slice(ch.start, ch.end + 1), { "Content-Range": ch.header },
        (loaded) => dispatch({ type: "progress", sent: ch.start + loaded }));
      if (stopped) return;
      if (res.status === 200 || res.status === 201) {
        try { fileId = String(JSON.parse(res.text || "{}").id || ""); } catch { fileId = ""; }
        if (!fileId) { const st = await status(); if (!(st.ok && st.done)) { fail("failed", "Drive did not confirm the video. Press Upload again."); return; } }
        return finish();
      }
      if (res.status === 404 || res.status === 410) return expired();
      if (res.status === 308) {
        // Drive took the piece: how much does it hold now? (header if readable, else ask the server)
        let got = tvParseRange(res.range);
        if (!got) {
          const st = await status();
          if (st.ok && st.done) return finish();
          if (!st.ok && st.code === "expired") return expired();
          got = st.ok ? st.received : -1;
        }
        if (got > at) { at = got; tries = 0; dispatch({ type: "progress", sent: at }); continue; }
      }
      // Network drop, time-out, Drive busy, or no progress: wait, ask Drive where it stopped, go on.
      tries++;
      if (tries > TV_MAX_TRIES) { dispatch({ type: "paused" }); return; }
      dispatch({ type: "retry", tries, sent: at });
      await d.sleep(tvBackoffMs(tries));
      if (stopped) return;
      const st = await status();
      if (st.ok && st.done) return finish();
      if (!st.ok && st.code === "expired") return expired();
      if (st.ok) at = st.received;
      dispatch({ type: "resume" });
    }
  }

  function expired() { session = ""; fail("expired", "The upload expired. Press Upload again."); }

  const guard = (fn) => async (...a) => { if (running) return; running = true; try { await fn(...a); } catch (e) { fail("failed", String((e && e.message) || e)); } finally { running = false; } };

  return {
    /** Start a new upload of `f` saved in Drive as `driveName`. */
    start: guard(async (f, driveName) => {
      stopped = false; file = f; name = driveName; total = Number(f && f.size) || 0; session = ""; fileId = "";
      dispatch({ type: "pick", total });
      const r = await call({ action: "start", name, mimeType: (f && f.type) || "video/mp4", size: total });
      if (stopped) return;
      // Never block the factory: Drive not connected / server not reachable → skip (amber), not an error.
      if (!r.ok && TV_SKIP_REASONS.includes(r.code)) { dispatch({ type: "skip", reason: r.code }); return; }
      if (!r.ok || !r.data.sessionUrl) { fail(r.code || "failed", r.error); return; }
      session = r.data.sessionUrl;
      dispatch({ type: "session" });
      await loop(0);
    }),
    /** Retry after "paused": continue where Drive stopped (or finish the sharing step). */
    resume: guard(async () => {
      stopped = false;
      if (fileId) return finish();
      if (!session || !file) { fail("failed", "Press Upload again."); return; }
      dispatch({ type: "resume" });
      const st = await status();
      if (st.ok && st.done) return finish();
      if (!st.ok) { if (st.code === "expired") session = ""; dispatch({ type: "paused", error: st.code === "expired" ? "The upload expired. Press Upload again." : undefined }); return; }
      await loop(st.received);
    }),
    /**
     * Before the upload: is Drive connected and the server reachable? → "ok" | "not_connected" | "unreachable".
     * Unreachable is asked twice (one weak-Wi-Fi blip is not a skip). An older server without "probe" → "ok".
     */
    probe: async () => {
      for (let t = 1; t <= 2; t++) {
        const r = await call({ action: "probe" });
        if (r.ok) return r.data && r.data.connected === false ? "not_connected" : "ok";
        if (r.code === "not_connected") return "not_connected";
        if (r.code !== "unreachable") return "ok";
        if (t < 2) await d.sleep(tvBackoffMs(1));
      }
      return "unreachable";
    },
    /** Stop sending (screen closed). Drive drops an unfinished session by itself after a week. */
    stop: () => { stopped = true; },
    get canResume() { return !!(fileId || session); },
  };
}

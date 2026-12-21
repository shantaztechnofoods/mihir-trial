// SHANTAZ ERP — make the trial video smaller ON THE PHONE before it goes to Google Drive
// (owner 2026-12-21 18:18, approved: "vide upload me bahot zyada time lag uraha he vo bhi chech kar ke thik karo").
//
// Root cause found: the upload path itself was already direct (phone → Drive resumable, 8 MB pieces, no base64,
// no server in between, file read once by slices). The time went into the SIZE: a phone camera records 1080p / 4K
// at 15-50 Mbit/s, so a 30 s clip is 60-190 MB, and a factory 4G / Wi-Fi uplink sends that in minutes.
// Fix: re-encode to at most 720p at ~2.5 Mbit/s video + 96 kbit/s sound (≈ 10 MB for 30 s), in the browser,
// with MediaRecorder (no library, no server). It runs at play speed (30 s clip ≈ 30 s), shows its own progress,
// and is used only when it clearly pays off (tvShrinkPlan). Anything unsupported or failing → the ORIGINAL file is
// uploaded exactly as before (never blocks, never loses the video, sound is kept or the original is used).
// Loaded on demand (dynamic import) from TcVideoGate, so the trial-certificate chunk does not grow.
import React from "react";

import { tvPickMime, tvShrinkPlan } from "./trialVideoShrinkPlan.js";
export { TV_SHRINK, tvPickMime, tvShrinkPlan } from "./trialVideoShrinkPlan.js";

const extOf = (mime) => (String(mime).startsWith("video/mp4") ? "mp4" : "webm");

/** Can this browser do it at all? */
export function tvShrinkSupported() {
  try {
    return typeof window !== "undefined" && typeof window.MediaRecorder === "function" && typeof document !== "undefined"
      && typeof HTMLCanvasElement !== "undefined" && typeof HTMLCanvasElement.prototype.captureStream === "function"
      && !!tvPickMime((m) => window.MediaRecorder.isTypeSupported(m));
  } catch { return false; }
}

function loadMeta(url) {
  return new Promise((resolve) => {
    const v = document.createElement("video");
    let done = false;
    const end = (r) => { if (done) return; done = true; clearTimeout(t); resolve(r); };
    const t = setTimeout(() => end(null), 4000);
    v.preload = "metadata"; v.muted = true; v.playsInline = true;
    v.onloadedmetadata = () => end({ v, duration: v.duration, width: v.videoWidth, height: v.videoHeight });
    v.onerror = () => end(null);
    v.src = url;
  });
}

/**
 * Make `file` smaller. onProgress(0..1). Returns a new File, or null → upload the original.
 * stop(): returns a function that cancels (the original is then uploaded or the screen is gone).
 */
export async function shrinkTrialVideo(file, { onProgress, onPlan, isCancelled } = {}) {
  if (!file || !tvShrinkSupported()) return null;
  const url = URL.createObjectURL(file);
  let ctx = null, rec = null, raf = 0, v = null, onHide = null;
  const cleanup = () => {
    try { if (onHide) document.removeEventListener("visibilitychange", onHide); } catch { /* ok */ }
    try { cancelAnimationFrame(raf); } catch { /* ok */ }
    try { if (rec && rec.state !== "inactive") rec.stop(); } catch { /* ok */ }
    try { if (v) { v.pause(); v.removeAttribute("src"); v.load(); } } catch { /* ok */ }
    try { if (ctx) ctx.close(); } catch { /* ok */ }
    URL.revokeObjectURL(url);
  };
  try {
    const meta = await loadMeta(url);
    if (!meta) { cleanup(); return null; }
    v = meta.v;
    const plan = tvShrinkPlan({ size: file.size, duration: meta.duration, width: meta.width, height: meta.height });
    if (!plan) { cleanup(); return null; }
    if (onPlan) onPlan(plan);
    const mime = tvPickMime((m) => window.MediaRecorder.isTypeSupported(m));
    const canvas = document.createElement("canvas");
    canvas.width = plan.w; canvas.height = plan.h;
    const g = canvas.getContext("2d", { alpha: false });
    const vStream = canvas.captureStream(30);
    // Sound: route the clip's audio into the recording (silent on the speaker). No sound path → send the original.
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) { cleanup(); return null; }
    ctx = new AC();
    try { await ctx.resume(); } catch { /* checked below */ }
    if (ctx.state !== "running") { cleanup(); return null; }
    const dest = ctx.createMediaStreamDestination();
    ctx.createMediaElementSource(v).connect(dest);
    v.muted = false; v.volume = 1;
    const stream = new MediaStream([...vStream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    rec = new window.MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: plan.videoBps, audioBitsPerSecond: plan.audioBps });
    const parts = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) parts.push(e.data); };
    const stopped = new Promise((r) => { rec.onstop = r; });
    let lastT = -1, lastMove = performance.now(), failed = false;
    const draw = () => {
      if (isCancelled && isCancelled()) { failed = true; v.pause(); try { rec.stop(); } catch { /* ok */ } return; }
      try { g.drawImage(v, 0, 0, plan.w, plan.h); } catch { /* next frame */ }
      if (v.currentTime !== lastT) { lastT = v.currentTime; lastMove = performance.now(); if (onProgress) onProgress(Math.min(0.99, v.currentTime / meta.duration)); }
      else if (performance.now() - lastMove > 8000 || document.hidden) { failed = true; v.pause(); try { rec.stop(); } catch { /* ok */ } return; }
      if (!v.ended) raf = requestAnimationFrame(draw);
    };
    v.onended = () => { try { g.drawImage(v, 0, 0, plan.w, plan.h); } catch { /* ok */ } setTimeout(() => { try { rec.stop(); } catch { /* ok */ } }, 120); };
    // Screen hidden (another app, screen off): requestAnimationFrame stops while the clip keeps playing, so the
    // recording would get a frozen picture. Stop at once and upload the ORIGINAL instead.
    onHide = () => { if (!document.hidden) return; failed = true; try { v.pause(); } catch { /* ok */ } try { rec.stop(); } catch { /* ok */ } };
    document.addEventListener("visibilitychange", onHide);
    v.currentTime = 0;
    rec.start(1000);
    await v.play();
    raf = requestAnimationFrame(draw);
    await stopped;
    cleanup();
    if (failed || !parts.length) return null;
    const type = mime.split(";")[0];
    const out = new Blob(parts, { type });
    if (!(out.size > 0) || out.size >= file.size * 0.6) return null;   // not worth it: send the original
    if (onProgress) onProgress(1);
    const base = String(file.name || "trial-video").replace(/\.[^.]+$/, "");
    return new File([out], `${base}.${extOf(type)}`, { type, lastModified: Date.now() });
  } catch {
    cleanup();
    return null;
  }
}

/** "Making the video smaller…" with its own bar (shown instead of the upload bar while it runs). */
export function Shrinking({ pct }) {
  return (
    <div data-tv-shrink={pct} className="space-y-1.5" role="status" aria-live="polite">
      <div className="h-3 w-full rounded-full bg-slate-200 overflow-hidden">
        <div className="h-full rounded-full bg-emerald-600 transition-[width] duration-300" style={{ width: `${pct}%` }} />
      </div>
      <div className="text-[13px] font-semibold text-slate-700">Making the video smaller for a fast upload… {pct}%</div>
      <div className="text-[12px] text-slate-500">Keep this screen open. The upload starts by itself.</div>
    </div>
  );
}

/** TcVideoGate's call: shrink with progress into setShrink({ pct, m }) while the screen is open. → File or null. */
export async function shrinkForUpload(file, live, setShrink) {
  if (!tvShrinkSupported() || !live.current) return null;
  const m = { Shrinking };
  setShrink({ pct: 0, m });
  return shrinkTrialVideo(file, { onProgress: (x) => { if (live.current) setShrink({ pct: Math.round(x * 100), m }); }, isCancelled: () => !live.current });
}

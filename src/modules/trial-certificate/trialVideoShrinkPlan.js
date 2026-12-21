// Trial video shrink — the pure rules (owner 2026-12-21 18:18). Used by trialVideoShrink.jsx; unit-tested in
// tests/tcPhoneEasy.test.mjs.

export const TV_SHRINK = {
  maxSide: 720,            // shorter side of the frame (720p, portrait or landscape)
  videoBps: 2_500_000,     // ≈ 2.5 Mbit/s: clear enough to see the machine run
  audioBps: 96_000,
  minBytes: 20 * 1048576,  // smaller files go as they are
  minGain: 2.5,            // only when the result is expected to be ≥ 2.5× smaller
  maxSeconds: 600,         // a very long clip would take too long to re-encode: send it as it is
};

/**
 * Pure: should this clip be made smaller, and to what size? → null (send as it is) or { w, h, videoBps, audioBps }.
 * meta: { size (bytes), duration (s), width, height } from the video's metadata.
 */
export function tvShrinkPlan(meta, cfg = TV_SHRINK) {
  const size = Number(meta && meta.size) || 0, dur = Number(meta && meta.duration) || 0;
  const w = Number(meta && meta.width) || 0, h = Number(meta && meta.height) || 0;
  if (!(size >= cfg.minBytes) || !(dur > 0) || !Number.isFinite(dur) || dur > cfg.maxSeconds || !(w > 0 && h > 0)) return null;
  const expected = ((cfg.videoBps + cfg.audioBps) * dur) / 8 * 1.08;
  if (size / expected < cfg.minGain) return null;
  const scale = Math.min(1, cfg.maxSide / Math.min(w, h));
  const even = (x) => Math.max(2, Math.round(x / 2) * 2);
  return { w: even(w * scale), h: even(h * scale), videoBps: cfg.videoBps, audioBps: cfg.audioBps, expectedBytes: Math.round(expected) };
}

/** Pure: the recorder type to use, from what the browser supports (mp4 first: plays everywhere). */
export function tvPickMime(isSupported) {
  const list = ["video/mp4;codecs=avc1.42E01F,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"];
  for (const m of list) { try { if (isSupported(m)) return m; } catch { /* ask the next one */ } }
  return "";
}

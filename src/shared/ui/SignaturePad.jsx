// src/shared/ui/SignaturePad.jsx — moved verbatim from the former single-file src/App.jsx
// (module-folder split, 2026-11-04). Behaviour is unchanged; see this folder's README.md.
import React, { useState, useEffect, useRef, useId, useSyncExternalStore } from "react";
import { getActiveSigner, readSavedSignature, writeSavedSignature, forgetSavedSignature, subscribeSavedSignature, svgToStrokes, auditSavedSignature } from "../../utils/savedSignature.js";

// ── Phase A — Signature Pad ────────────────────────────────────────────────
// Minimal <canvas>-based pad. Captures mouse + touch + pen strokes (Pointer Events), serializes to
// an SVG path on export. Zero third-party deps; the serialized SVG is what
// gets persisted to employee_signatures.signature_svg.
// onInk (optional, 2026-12-15 MT-11): called with the SVG each time a stroke
// ends (null after Clear), so a screen can mark "Signed ✓" without a second
// tap. Save Signature keeps working exactly as before.
// offerSaved (optional, owner 2026-12-17 14:04): the signed-in user can tick
// "Save my signature" (off by default) and, next time, fill the pad in one tap
// with "Use my saved signature". The saved one fills the pad exactly as if drawn
// (same strokes, same SVG, same onInk / onSave), so what is stored is unchanged.
// Only the signed-in user's own signature (src/utils/savedSignature.js).
export function SignaturePad({ onSave, onCancel, onInk = null, initialSvg = "", light = false, offerSaved = false }) {
  const canvasRef = useRef(null);
  const hintId = useId();
  const saveTickId = useId();
  const signer = useSyncExternalStore(subscribeSavedSignature, getActiveSigner, getActiveSigner);
  const [savedTick, setSavedTick] = useState(0);   // re-read after save / forget
  useEffect(() => subscribeSavedSignature(() => setSavedTick((n) => n + 1)), []);
  const savedSvg = React.useMemo(() => (offerSaved && signer ? readSavedSignature(signer) : null), [offerSaved, signer, savedTick]);
  const [keepSig, setKeepSig] = useState(false);   // "Save my signature" — off by default
  const keepRef = useRef(false);
  const auditedSave = useRef(false);
  const [strokes, setStrokes] = useState([]);
  const [hint,    setHint]    = useState(initialSvg ? "Draw to replace the previous signature." : "Draw your signature inside the box.");
  const WIDTH = 400, HEIGHT = 150;
  // 2026-12-06 (phone audit) — the live stroke lives in refs and is drawn
  // straight to the canvas; React state changes once, at pointerup. Touch
  // input via React's passive onTouch* listeners lost strokes on phones.
  const strokesRef = useRef([]);
  const currentRef = useRef(null);   // points of the stroke being drawn, or null
  const pointerRef = useRef(null);   // pointerId that owns the current stroke
  // Screen-only ink widths (premium item 3): never stored, never in the SVG.
  const widthsRef = useRef([]);      // one width list per committed stroke (same order as strokesRef)
  const curWidthsRef = useRef(null); // widths of the stroke being drawn
  const curTimesRef = useRef(null);  // event times (ms) of the stroke being drawn
  // The smoothing code (./inkSmooth.js) loads on demand (size budget, watcher #703): until it arrives the
  // pad draws plain 2 px lines as before; once loaded every stroke is repainted smooth.
  const inkRef = useRef(null);
  const [inkReady, setInkReady] = useState(false);
  useEffect(() => {
    let live = true;
    import("./inkSmooth.js").then((m) => { if (live) { inkRef.current = m; setInkReady(true); } }).catch(() => { /* plain ink stays */ });
    return () => { live = false; };
  }, []);
  const INK = "#111";                // same colour as the saved SVG ink

  const ctxFor = () => {
    const c = canvasRef.current;
    if (!c) return null;
    const ctx = c.getContext("2d");
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    return ctx;
  };

  // Full repaint (mount, clear, after a stroke is committed).
  useEffect(() => {
    const ctx = ctxFor();
    if (!ctx) return;
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
    ctx.fillStyle = INK;
    // Smooth curves + speed-based width on screen (premium item 3); the points are unchanged.
    const ink = inkRef.current;
    strokes.forEach((s, k) => {
      if (s.length < 1) return;
      if (ink) { ink.drawInkStroke(ctx, s, widthsRef.current[k] || null); return; }
      if (s.length === 1) { ctx.beginPath(); ctx.arc(s[0].x, s[0].y, 1, 0, Math.PI * 2); ctx.fill(); return; }
      ctx.beginPath(); ctx.moveTo(s[0].x, s[0].y);
      for (let i = 1; i < s.length; i++) ctx.lineTo(s[i].x, s[i].y);
      ctx.stroke();
    });
  }, [strokes, inkReady]);

  const pointFromEvent = (e) => {
    const c = canvasRef.current;
    const rect = c.getBoundingClientRect();
    const scaleX = WIDTH / rect.width;
    const scaleY = HEIGHT / rect.height;
    return { x: (e.clientX - rect.left) * scaleX, y: (e.clientY - rect.top) * scaleY };
  };

  const start = (e) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (pointerRef.current !== null) return;          // ignore a second finger
    e.preventDefault();
    pointerRef.current = e.pointerId;
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* capture is best-effort */ }
    const pt = pointFromEvent(e);
    currentRef.current = [pt];
    const ink = inkRef.current;
    curWidthsRef.current = ink ? [ink.INK_START_W] : null;
    curTimesRef.current = [e.timeStamp];
    const ctx = ctxFor();
    if (ctx && ink) ink.drawInkDot(ctx, pt);
    else if (ctx) { ctx.beginPath(); ctx.arc(pt.x, pt.y, 1, 0, Math.PI * 2); ctx.fill(); }
  };
  const move = (e) => {
    if (pointerRef.current !== e.pointerId || !currentRef.current) return;
    e.preventDefault();
    const pts = currentRef.current;
    const evs = typeof e.nativeEvent.getCoalescedEvents === "function" ? e.nativeEvent.getCoalescedEvents() : [];
    const list = evs.length ? evs : [e];
    const ctx = ctxFor();
    const ink = inkRef.current;
    const ws = curWidthsRef.current;   // null: the stroke began before the smoothing code loaded → plain lines
    const ts = curTimesRef.current || (curTimesRef.current = [e.timeStamp]);
    for (const ev of list) {
      const pt = pointFromEvent(ev);
      const prev = pts[pts.length - 1];
      pts.push(pt);
      if (ink && ws) {
        ws.push(ink.nextInkWidth(ws[ws.length - 1], Math.hypot(pt.x - prev.x, pt.y - prev.y), ev.timeStamp - ts[ts.length - 1]));
        if (ctx) ink.drawInkSegment(ctx, pts, ws, pts.length - 1);
      } else if (ctx) { ctx.beginPath(); ctx.moveTo(prev.x, prev.y); ctx.lineTo(pt.x, pt.y); ctx.stroke(); }
      ts.push(ev.timeStamp);
    }
  };
  // Moves the stroke being drawn (if any) into strokesRef — synchronously, so
  // Save never misses the last stroke. Safe to call more than once.
  const commitCurrent = () => {
    const pts = currentRef.current;
    const ws = curWidthsRef.current;
    currentRef.current = null;
    pointerRef.current = null;
    curWidthsRef.current = null; curTimesRef.current = null;
    if (!pts || pts.length < 1) return strokesRef.current;
    widthsRef.current = [...widthsRef.current, ws && ws.length === pts.length ? ws : null];   // null → widths from the points at repaint
    strokesRef.current = [...strokesRef.current, pts];
    setStrokes(strokesRef.current);
    return strokesRef.current;
  };
  // pointerup, pointercancel and lostpointercapture all end the stroke; whichever comes first commits it.
  const end = (e) => {
    if (pointerRef.current !== e.pointerId) return;
    try { if (e.type !== "lostpointercapture" && e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
    const all = commitCurrent();
    if (onInk && all.length) onInk(toSvg(all));
    persist(all);
  };

  const clear = () => { strokesRef.current = []; widthsRef.current = []; curWidthsRef.current = null; curTimesRef.current = null; currentRef.current = null; pointerRef.current = null; setStrokes([]); setHint("Draw your signature inside the box."); if (onInk) onInk(null); };
  // Each stroke becomes a <polyline>; the same SVG Save Signature stores.
  const toSvg = (list) => {
    const polylines = list.map((st) =>
      `<polyline points="${st.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ")}" />`
    ).join("");
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}" fill="none" stroke="#111" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${polylines}</svg>`;
  };

  // "Save my signature" ticked: keep the latest full signature for this user.
  const persist = (list) => {
    if (!offerSaved || !keepRef.current || !signer || !list.length) return;
    if (writeSavedSignature(signer, toSvg(list)) && !auditedSave.current) { auditedSave.current = true; auditSavedSignature("saved"); }
  };
  const toggleKeep = (on) => {
    keepRef.current = on; setKeepSig(on);
    if (on) persist(strokesRef.current);
  };
  // One tap: the saved strokes go into the pad exactly as if drawn.
  const fillFromSaved = () => {
    const list = svgToStrokes(savedSvg);
    if (!list.length) return;
    strokesRef.current = list; widthsRef.current = list.map(() => null); currentRef.current = null; pointerRef.current = null;
    setStrokes(list);
    setHint("Saved signature added. Clear to redraw.");
    auditSavedSignature("used");
    if (onInk) onInk(toSvg(list));
  };
  const forgetSaved = () => { if (signer) forgetSavedSignature(signer); keepRef.current = false; setKeepSig(false); };

  const save = () => {
    // Read the ref, never React state: a stroke still being drawn (pointerup not
    // delivered yet) is committed here first, so a drawn pad never saves empty.
    const strokes = commitCurrent();
    if (strokes.length === 0) { setHint("Please draw a signature first."); return; }
    persist(strokes);
    onSave(toSvg(strokes));
  };

  // Finger tap on Save: save on touchend itself. A tap that lands right after a
  // stroke can lose its synthetic click on phones (seen in the CI touch suite);
  // preventDefault stops that late click from also hitting what replaces the pad.
  const saveOnTouchEnd = (e) => {
    const t = e.changedTouches && e.changedTouches[0];
    const r = e.currentTarget.getBoundingClientRect();
    if (t && (t.clientX < r.left || t.clientX > r.right || t.clientY < r.top || t.clientY > r.bottom)) return; // finger slid off
    e.preventDefault();
    save();
  };

  return (
    <div className="w-full">
      {offerSaved && signer && savedSvg && (
        <button type="button" data-use-saved-signature onClick={fillFromSaved}
                className="sig-use-saved w-full flex items-center gap-3 mb-2 px-3 rounded-xl text-left active:scale-[0.98]"
                style={{ minHeight: 56, background: "rgba(38,64,176,0.06)", border: "2px solid rgba(38,64,176,0.45)", color: "#1e2f86", transitionProperty: "transform, background-color", transitionDuration: "150ms" }}>
          <span className="shrink-0 rounded-md bg-white flex items-center justify-center" style={{ width: 88, height: 40, border: "1px solid rgba(17,24,39,0.12)" }}>
            <img alt="" aria-hidden="true" src={"data:image/svg+xml;charset=utf-8," + encodeURIComponent(savedSvg)} style={{ maxWidth: 82, maxHeight: 34 }} />
          </span>
          <span className="text-[15px] font-black leading-tight">Use my saved signature</span>
        </button>
      )}
      <div id={hintId} aria-live="polite" className={"sig-pad-hint text-[12px] mb-2 " + (light ? "text-slate-500" : "text-slate-400")}>{hint}</div>
      <canvas
        ref={canvasRef}
        width={WIDTH} height={HEIGHT}
        style={{ width: "100%", maxWidth: WIDTH, height: HEIGHT, background: light ? "#ffffff" : "var(--surface-elevated)", border: light ? "1px solid #cbd5e1" : "1px solid var(--border-rim)", borderRadius: 8, touchAction: "none", cursor: "crosshair" }}
        data-signature-canvas
        role="img" aria-label="Signature box: draw your signature with your finger, pen or mouse" aria-describedby={hintId}
        onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      />
      <div className="sig-pad-btns flex items-center gap-2 mt-3">
        <button type="button" onClick={clear}
                className={light ? "min-h-[44px] text-[12px] font-bold px-3 py-1.5 rounded-lg text-slate-600 border border-slate-300 bg-white hover:bg-slate-50 transition-all" : "min-h-[44px] text-[12px] font-bold px-3 py-1.5 rounded-lg text-slate-400 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all"}>
          Clear
        </button>
        <div className="flex-1" />
        {onCancel && (
          <button type="button" onClick={onCancel}
                  className={light ? "min-h-[44px] text-[12px] font-bold px-3 py-1.5 rounded-lg text-slate-600 border border-slate-300 bg-white hover:bg-slate-50 transition-all" : "min-h-[44px] text-[12px] font-bold px-3 py-1.5 rounded-lg text-slate-400 border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:text-slate-900 transition-all"}>
            Cancel
          </button>
        )}
        <button type="button" onClick={save} onTouchEnd={saveOnTouchEnd}
                className="wu-sig-save min-h-[44px] text-[12px] font-black text-white px-4 py-1.5 rounded-lg transition-all"
                style={{ background: "#2640B0", boxShadow: "0 1px 2px rgba(17,24,39,0.14)", color: "#ffffff" }}>
          Save Signature
        </button>
      </div>
      {offerSaved && signer && (
        <div className="sig-keep-row flex items-center justify-between gap-2 mt-1 flex-wrap">
          <label htmlFor={saveTickId} className="flex items-center gap-2 cursor-pointer select-none text-[13px] font-semibold text-slate-600" style={{ minHeight: 44 }}>
            <input id={saveTickId} type="checkbox" data-save-my-signature checked={keepSig} onChange={(e) => toggleKeep(e.target.checked)}
                   style={{ width: 20, height: 20, accentColor: "#2640B0" }} />
            Save my signature
          </label>
          {savedSvg && (
            <button type="button" data-forget-saved-signature onClick={forgetSaved}
                    className="text-[12px] font-bold text-slate-500 underline underline-offset-2 hover:text-slate-900 px-1" style={{ minHeight: 44 }}>
              Forget saved signature
            </button>
          )}
        </div>
      )}
    </div>
  );
}

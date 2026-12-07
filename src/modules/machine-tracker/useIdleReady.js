// Moved verbatim from MachinePage.jsx (2026-12-07, pure move — file size cap, chaukidar 16).
import { useState, useEffect } from "react";
import { flushSync } from "react-dom";

// 2026-11-27 (perf/machine-tracker) — first paint shows the header, filters and
// the machine cards; secondary panels (Production Rack View, Delay reasons,
// My work) join on the first idle moment (at most ~250 ms later). Display only:
// the same panels, data and buttons render, one beat later. A browser Print
// draws them at once (beforeprint), so a PDF never misses a panel.
export function useIdleReady() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (ready) return undefined;
    let id = null; let t = null;
    const go = () => setReady(true);
    try {
      if (typeof window !== "undefined" && typeof window.requestIdleCallback === "function") id = window.requestIdleCallback(go, { timeout: 250 });
      else t = setTimeout(go, 60);
    } catch { go(); }
    const before = () => flushSync(go);
    window.addEventListener("beforeprint", before);
    return () => {
      window.removeEventListener("beforeprint", before);
      try { if (id != null) window.cancelIdleCallback(id); } catch { /* ignore */ }
      if (t) clearTimeout(t);
    };
  }, [ready]);
  return ready;
}

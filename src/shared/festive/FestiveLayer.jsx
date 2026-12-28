// src/shared/festive/FestiveLayer.jsx — the festive decoration host (owner 2026-12-10).
//
// Tiny on purpose: it only decides (festivals.js) and keeps an empty, absolutely positioned
// host. The artwork + CSS (festiveArt.js, festive.css) is a separate lazy chunk, fetched after
// the page is usable and only while a festival is active. Decorative: aria-hidden,
// pointer-events none, never in the layout flow (zero layout shift), never over the logo.
//   place="login"  behind the login logo (the stage)   place="card"  rim + greeting on the sign-in card
//   place="dash"   inside the Dashboard header card
import React, { useEffect, useRef, useState } from "react";
import { pickFestival } from "./festivals.js";

const ENV = (() => { try { return import.meta.env || {}; } catch { return {}; } })();

const HOST_STYLE = {
  login: { position: "absolute", inset: 0, pointerEvents: "none", overflow: "hidden" },
  card:  { position: "absolute", inset: 0, pointerEvents: "none", zIndex: 2, borderRadius: "inherit", overflow: "hidden" },
  dash:  { position: "absolute", inset: 0, pointerEvents: "none", zIndex: -1, overflow: "hidden" },
};

// eager (login-fx, owner 2026-12-11): paint on the next frame instead of waiting for an idle moment, so
// the scene is in place BEFORE the 3D logo intro starts (painting it mid-intro was the visible stutter).
export function FestiveLayer({ place = "dash", mode = "auto", delay = 600, eager = false }) {
  const [fest, setFest] = useState(null);
  const hostRef = useRef(null);

  // Decide after mount (the login boot copy is rendered on the server: nothing there).
  useEffect(() => {
    let f = null;
    try {
      f = pickFestival({ now: new Date(), mode, search: window.location.search, env: ENV, webdriver: !!(navigator && navigator.webdriver) });
    } catch { f = null; }
    setFest(f);
  }, [mode]);

  // Paint the artwork from the lazy chunk once the page is idle.
  useEffect(() => {
    const host = hostRef.current;
    if (!fest || !host) return undefined;
    let cancelled = false;
    let dispose = null, idleId = 0;
    const timer = setTimeout(() => {
      // Uttarayan (kite) has its own premium scene chunk (kiteScene.js, owner 2026-12-27 20:46); Christmas as before
      const go = () => (fest.theme === "kite" ? import("./kiteScene.js") : import("./festiveArt.js"))
        .then((m) => { if (!cancelled && hostRef.current) dispose = m.paintFestive(hostRef.current, place, fest); })
        .catch(() => { /* decoration only: a failed chunk shows nothing */ });
      if (!eager && typeof window.requestIdleCallback === "function") idleId = window.requestIdleCallback(go, { timeout: 1500 });
      else go();
    }, delay);
    return () => {
      cancelled = true; clearTimeout(timer);
      if (idleId && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idleId);
      if (dispose) { try { dispose(); } catch { /* ignore */ } }
    };
  }, [fest, place, delay, eager]);

  if (!fest) return null;
  return <div ref={hostRef} aria-hidden="true" className={`fx fx--${place}`} data-festive={fest.id} data-fest={fest.theme} style={HOST_STYLE[place] || HOST_STYLE.dash} />;
}

export default FestiveLayer;

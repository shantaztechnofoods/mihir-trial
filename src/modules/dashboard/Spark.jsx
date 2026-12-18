// src/modules/dashboard/Spark.jsx — Dashboard v2 7-day sparkline (owner 2026-12-17).
// Drawn only from real history already loaded (dashCounts.js readySeries / receivedSeries); the caller
// leaves it out when there is none (hasHistory). Display only: aria-hidden, the words next to it carry
// the meaning, and a visually hidden line reads the seven numbers out for screen readers.
// Motion: on the first show the line draws in once (scaleX from the left, 0.9 s, CSS transform only);
// none under reduced motion / html.wu-lite (dashboard-v2.css).
import React from "react";
import { sparkPath } from "./dashCounts.js";

export function Spark({ series, tone = "brand", label, fmt = String }) {
  const { line, area, last } = sparkPath(series, 100, 28, 3);
  if (!line) return null;
  return (
    <span className="dv2-spark" data-tone={tone} data-spark>
      <svg viewBox="0 0 100 28" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path className="dv2-spark-area" d={area} />
        <path className="dv2-spark-line" d={line} />
      </svg>
      {last && <i className="dv2-spark-dot" style={{ top: `${(last.y / 28) * 100}%` }} aria-hidden="true" />}
      <span className="sr-only">{`${label}, last 7 days: ${series.map(fmt).join(", ")}`}</span>
    </span>
  );
}

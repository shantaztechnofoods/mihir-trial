// src/app/layout/bellReadyDate.js — the bell writes a Ready date the one way, "Ready 20 Dec 2026", whatever way it
// is stored ("2026-12-20") (owner 2026-12-24 10:07, leftover C / MT audit N12). Used only by the lazily loaded
// NotificationPanel, so it costs the App chunk nothing. Pure. Tested by tests/readyLeftovers1224.test.mjs.
import { formatReadyDate } from "../../utils/readyDate.js";

/** A notification's description line; only the "Ready <ISO day>" part of a Machine Ready row changes. */
export const bellDesc = (n) => (n && n.type === "machine_ready" && typeof n.desc === "string"
  ? n.desc.replace(/\bReady (\d{4}-\d{2}-\d{2})\b/, (_, d) => `Ready ${formatReadyDate(d)}`)
  : n ? n.desc : "");

// Safe URLs for user-entered links (security hardening 2026-12-11, OWASP A05 / CWE-79).
//
// Item photos, design files, PO logos and signatures are typed or uploaded by
// users and stored as plain text. Used raw in an href or src, a value such as
// "javascript:..." runs script in the ERP's origin when someone clicks it (React 18
// only warns), and a value with a quote can break out of an HTML attribute in the
// PO print window. Every user-entered URL that becomes a link goes through here.
//
//   safeUrl(u)       -> the trimmed URL when it is an absolute http(s) URL, else "".
//                       Use for every href (and window.open target).
//   safeImageSrc(u)  -> safeUrl(u), or an inline raster/SVG image data: URL (what the
//                       offline upload and the logo/signature pickers store), else "".
//                       An <img> never runs script, so a data:image URL is safe there;
//                       it is NOT allowed as an href.
//   safeMediaHref(u) -> safeUrl(u), or a RASTER data:image URL (png/jpeg/gif/webp/bmp) —
//                       what offline mode stores for an item photo/drawing. Never SVG
//                       (an SVG opened as a page can run script), never data:text/html.
// None of these functions escapes HTML: string templates must still escape the result.

const HTTP_RE = /^https?:$/i;
const DATA_IMAGE_RE = /^data:image\/(?:png|jpe?g|gif|webp|bmp|svg\+xml)[;,]/i;

export function safeUrl(u) {
  if (typeof u !== "string") return "";
  const s = u.trim();
  if (!s) return "";
  // Browsers drop tabs/newlines inside a scheme ("java\tscript:"), so refuse any
  // control character outright instead of trying to normalise it.
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(s)) return "";
  let parsed;
  try { parsed = new URL(s); } catch { return ""; }
  if (!HTTP_RE.test(parsed.protocol)) return "";
  if (!parsed.hostname) return "";
  return s;
}

export function safeImageSrc(u) {
  const http = safeUrl(u);
  if (http) return http;
  if (typeof u !== "string") return "";
  const s = u.trim();
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(s)) return "";
  return DATA_IMAGE_RE.test(s) ? s : "";
}

const DATA_RASTER_RE = /^data:image\/(?:png|jpe?g|gif|webp|bmp)[;,]/i;

export function safeMediaHref(u) {
  const http = safeUrl(u);
  if (http) return http;
  if (typeof u !== "string") return "";
  const s = u.trim();
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(s)) return "";
  return DATA_RASTER_RE.test(s) ? s : "";
}

// 2026-12-11 (Machine Tracker attachments, owner-approved item 10) — window.open targets.
//   safeOpenUrl(u)        -> safeUrl(u), or a blob: URL whose origin is http(s) (what
//                            URL.createObjectURL returns), else "". Never data:, javascript:.
//   safeDataOpenType(u)   -> for a data: URL (offline-mode attachment): its MIME type when the
//                            browser may SHOW it in a tab (raster image, PDF, plain text), else "".
//                            Anything else (HTML, SVG, scripts, unknown) is downloaded, not shown.
const BLOB_RE = /^blob:https?:\/\/[^\s/]+\//i;
const DATA_VIEW_RE = /^data:(image\/(?:png|jpe?g|gif|webp|bmp)|application\/pdf|text\/plain)[;,]/i;

export function safeOpenUrl(u) {
  const http = safeUrl(u);
  if (http) return http;
  if (typeof u !== "string") return "";
  const s = u.trim();
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001F\u007F]/.test(s)) return "";
  return BLOB_RE.test(s) ? s : "";
}

export function safeDataOpenType(u) {
  if (typeof u !== "string") return "";
  const m = DATA_VIEW_RE.exec(u.trim());
  return m ? m[1].toLowerCase() : "";
}

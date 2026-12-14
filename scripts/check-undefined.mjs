#!/usr/bin/env node
// scripts/check-undefined.mjs — static safety check: no undefined names in src/ (owner, 2026-12-14 14:40:
// "गलती हो ही ना वैसा काम करो ... और कभी हो ही ना सके उसके लिए काम कर लो").
//
// Incident 2026-12-14 14:39: PR #617 put `import { TrialGroupControls } ...` AFTER a `//` comment on
// the same line of src/modules/machine-tracker/MachinePage.jsx. The import became part of the comment,
// unit tests + the Vite build stayed green (Vite never checks undefined identifiers), it reached Live,
// and every Active Builds machine card crashed with "TrialGroupControls is not defined".
//
// What this check fails on (each src/**/*.{js,jsx,mjs} file):
//   1. undefined-name     an identifier that is read (or a JSX component `<Foo />` / `<foo.Bar />`)
//                         but is declared nowhere in the file's scopes, is not imported, and is not a
//                         known global (ES built-ins + browser globals below). Same as ESLint
//                         `no-undef` + `react/jsx-no-undef`; `typeof x` is allowed (feature checks).
//   2. import-in-comment  a comment that holds an `import ... from "..."` statement and shares its
//                         line with code — the exact shape of the incident (an import swallowed by
//                         the comment in front of it).
// Parsing errors fail too (a file the checker cannot read is not proven safe).
//
// Pure node + @babel/parser + @babel/traverse (pinned devDependencies; @vitejs/plugin-react already
// ships the same versions). ~3-6 s for the whole of src/. Runs as a step of the `ci` job.
//
//   node scripts/check-undefined.mjs                 # check src/
//   node scripts/check-undefined.mjs <file|dir> ...  # check these (used by tests/checkUndefined.test.mjs)
//   node scripts/check-undefined.mjs --json ...      # machine-readable findings
//
// A real global the browser has but this list lacks: add it to BROWSER_GLOBALS (never to silence a
// finding that is a missing import or a typo).

import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "@babel/parser";
import traverseMod from "@babel/traverse";

const traverse = traverseMod.default || traverseMod;
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");

// ES built-ins (ES2024) — the language itself.
export const ES_GLOBALS = [
  "globalThis", "undefined", "NaN", "Infinity", "arguments",
  "Object", "Function", "Array", "Number", "parseFloat", "parseInt", "Boolean", "String", "Symbol",
  "Date", "Promise", "RegExp", "Error", "AggregateError", "EvalError", "RangeError", "ReferenceError",
  "SyntaxError", "TypeError", "URIError", "JSON", "Math", "Intl", "ArrayBuffer", "SharedArrayBuffer",
  "Atomics", "Uint8Array", "Int8Array", "Uint16Array", "Int16Array", "Uint32Array", "Int32Array",
  "Float32Array", "Float64Array", "Uint8ClampedArray", "BigUint64Array", "BigInt64Array", "DataView",
  "Map", "BigInt", "Set", "WeakMap", "WeakSet", "WeakRef", "FinalizationRegistry", "Proxy", "Reflect",
  "decodeURI", "decodeURIComponent", "encodeURI", "encodeURIComponent", "escape", "unescape", "eval",
  "isFinite", "isNaN", "Iterator",
];

// Browser (window / worker) globals the app may use. Plus `process` (Vite replaces
// process.env.NODE_ENV at build time) and the Node globals used by the few node-side files in src/.
export const BROWSER_GLOBALS = [
  "window", "self", "document", "navigator", "location", "history", "screen", "frames", "parent", "top",
  "opener", "name", "status", "origin", "isSecureContext", "crossOriginIsolated",
  "console", "localStorage", "sessionStorage", "indexedDB", "caches", "crypto", "performance",
  "setTimeout", "clearTimeout", "setInterval", "clearInterval", "queueMicrotask", "structuredClone",
  "requestAnimationFrame", "cancelAnimationFrame", "requestIdleCallback", "cancelIdleCallback",
  "alert", "confirm", "prompt", "print", "open", "close", "focus", "blur", "scrollTo", "scrollBy", "scroll",
  "getComputedStyle", "matchMedia", "getSelection", "atob", "btoa", "fetch", "reportError",
  "innerWidth", "innerHeight", "outerWidth", "outerHeight", "devicePixelRatio", "scrollX", "scrollY",
  "pageXOffset", "pageYOffset", "visualViewport", "speechSynthesis", "customElements", "trustedTypes",
  "addEventListener", "removeEventListener", "dispatchEvent", "postMessage", "createImageBitmap",
  "URL", "URLSearchParams", "Blob", "File", "FileReader", "FileList", "FormData", "Headers", "Request",
  "Response", "AbortController", "AbortSignal", "TextEncoder", "TextDecoder", "WebSocket", "Worker",
  "SharedWorker", "MessageChannel", "MessagePort", "BroadcastChannel", "EventSource", "XMLHttpRequest",
  "Event", "EventTarget", "CustomEvent", "KeyboardEvent", "MouseEvent", "PointerEvent", "TouchEvent",
  "FocusEvent", "InputEvent", "WheelEvent", "UIEvent", "ErrorEvent", "PromiseRejectionEvent",
  "StorageEvent", "PopStateEvent", "HashChangeEvent", "ProgressEvent", "MessageEvent", "Touch",
  "DOMException", "DOMParser", "XMLSerializer", "DOMRect", "DOMMatrix", "DOMMatrixReadOnly", "DOMPoint", "Node", "NodeList",
  "NodeFilter", "Element", "HTMLElement", "HTMLDivElement", "HTMLInputElement", "HTMLTextAreaElement",
  "HTMLSelectElement", "HTMLButtonElement", "HTMLAnchorElement", "HTMLImageElement", "HTMLCanvasElement",
  "HTMLVideoElement", "HTMLAudioElement", "HTMLMediaElement", "HTMLFormElement", "HTMLIFrameElement",
  "HTMLScriptElement", "HTMLStyleElement", "HTMLLinkElement", "HTMLTableElement", "SVGElement",
  "SVGSVGElement", "Document", "DocumentFragment", "ShadowRoot", "Text", "Comment", "Range", "Selection",
  "Image", "Audio", "Option", "ImageData", "ImageBitmap", "OffscreenCanvas", "Path2D",
  "CanvasRenderingContext2D", "WebGLRenderingContext", "WebGL2RenderingContext",
  "MutationObserver", "IntersectionObserver", "ResizeObserver", "PerformanceObserver",
  "AudioContext", "webkitAudioContext", "OfflineAudioContext", "MediaRecorder", "MediaStream",
  "MediaSource", "SpeechSynthesisUtterance", "SpeechRecognition", "webkitSpeechRecognition",
  "Notification", "ServiceWorker", "ServiceWorkerRegistration", "PushManager", "Cache", "CacheStorage",
  "IDBKeyRange", "IDBDatabase", "IDBTransaction", "IDBRequest", "IDBObjectStore", "IDBIndex", "IDBCursor",
  "CSS", "CSSStyleSheet", "StyleSheet", "FontFace", "Clipboard", "ClipboardItem", "Permissions",
  "Geolocation", "Animation", "KeyframeEffect", "ReadableStream", "WritableStream", "TransformStream",
  "CompressionStream", "DecompressionStream", "BarcodeDetector", "EyeDropper", "VisualViewport",
  "Intl", "WebAssembly", "Sentry",
  // Vite / bundler / node-side files in src (scripts that run in Node, e.g. *.config or tooling)
  "process", "global", "Buffer", "require", "module", "exports", "__dirname", "__filename",
];

const ALLOWED = new Set([...ES_GLOBALS, ...BROWSER_GLOBALS]);
const EXT = /\.(m?js|jsx)$/;
const IMPORT_IN_COMMENT = /\bimport\s+(?:\{[^}]*\}|\*\s+as\s+[\w$]+|[\w$]+(?:\s*,\s*\{[^}]*\})?)\s+from\s*["']/;

function walk(p, out) {
  const st = statSync(p);
  if (st.isDirectory()) {
    for (const e of readdirSync(p)) if (e !== "node_modules" && !e.startsWith(".")) walk(join(p, e), out);
  } else if (EXT.test(p)) out.push(p);
  return out;
}

const isCompatTag = (n) => !!n && /^[a-z]/.test(n);   // <div>, <motion-x> — DOM tags, not components

/** Check one source text. Returns [{ rule, name, line, column, message }]. */
export function checkSource(code, file = "<input>") {
  const findings = [];
  let ast;
  try {
    ast = parse(code, {
      sourceType: "module",
      allowReturnOutsideFunction: false,
      plugins: ["jsx", "importAttributes", "topLevelAwait", "classProperties", "classPrivateProperties",
        "classPrivateMethods", "optionalChaining", "nullishCoalescingOperator", "dynamicImport", "exportDefaultFrom"],
    });
  } catch (e) {
    const loc = e.loc || {};
    return [{ rule: "parse-error", name: "", line: loc.line || 0, column: (loc.column || 0) + 1, message: `cannot parse: ${e.message}` }];
  }

  const seen = new Set();
  const report = (rule, name, node, message) => {
    const line = node.loc?.start.line || 0, column = (node.loc?.start.column || 0) + 1;
    const key = `${rule}:${name}:${line}:${column}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push({ rule, name, line, column, message });
  };

  traverse(ast, {
    ReferencedIdentifier(path) {
      const node = path.node;
      const name = node.name;
      if (path.isJSXIdentifier()) {
        // <div> is a DOM tag; <Foo>, <foo.Bar> (root of a member expression) are references.
        const parent = path.parent;
        if (parent.type === "JSXMemberExpression" && parent.object !== node) return;
        if (parent.type !== "JSXMemberExpression" && isCompatTag(name)) return;
      }
      if (path.parentPath?.isUnaryExpression({ operator: "typeof" })) return;   // typeof x — feature check
      if (path.scope.hasBinding(name, true)) return;
      if (ALLOWED.has(name)) return;
      const jsx = path.isJSXIdentifier();
      report("undefined-name", name, node,
        jsx ? `JSX component <${name}> is not defined (missing or commented-out import?)`
            : `'${name}' is not defined (missing or commented-out import / declaration?)`);
    },
  });

  // import-in-comment: a comment holding an import statement on a line that also has code before it.
  const lines = code.split("\n");
  for (const c of ast.comments || []) {
    if (!IMPORT_IN_COMMENT.test(c.value)) continue;
    const ln = c.loc.start.line;
    const before = lines[ln - 1].slice(0, c.loc.start.column);
    if (!before.trim()) continue;   // a whole-line comment is documentation, not a swallowed import
    const m = c.value.match(IMPORT_IN_COMMENT);
    report("import-in-comment", m[0].trim(), c,
      `an import statement sits inside a comment after code on the same line — it never runs: "${m[0].trim()}…". Put it on its own line.`);
  }
  return findings.sort((a, b) => a.line - b.line || a.column - b.column);
}

export function checkFiles(paths) {
  const files = paths.flatMap((p) => walk(p, []));
  const out = [];
  for (const f of files) {
    for (const x of checkSource(readFileSync(f, "utf8"), f)) out.push({ file: relative(ROOT, f) || f, ...x });
  }
  return { files: files.length, findings: out };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const targets = args.filter((a) => a !== "--json");
  const t0 = Date.now();
  const { files, findings } = checkFiles(targets.length ? targets : [join(ROOT, "src")]);
  if (json) {
    console.log(JSON.stringify({ files, findings }, null, 2));
  } else {
    for (const f of findings) {
      console.log(`${f.file}:${f.line}:${f.column}  ${f.rule}  ${f.message}`);
      if (process.env.GITHUB_ACTIONS) console.log(`::error file=${f.file},line=${f.line},col=${f.column}::${f.rule}: ${f.message}`);
    }
    console.log(`check-undefined: ${files} files, ${findings.length} finding(s), ${Date.now() - t0} ms`);
  }
  process.exit(findings.length ? 1 : 0);
}

// Chunk size report for the speed guard (owner 2026-12-17 16:32: "the ERP must never get slower").
// After `vite build` this writes <outDir>.chunks.json NEXT TO the build folder (never inside it, so
// Vercel never serves it): one row per JS chunk with a STABLE key, its file, kind and raw / gzip bytes.
// Why a plugin: Vite names 18 different lazy chunks "index-<hash>.js" (every src/modules/<m>/index.js),
// so the file name alone cannot tell which page grew. The key is the chunk's own source module
// (e.g. "src/modules/inward/index.js"); chunks without one (vendor / shared) use their chunk name
// ("react-vendor", "supabase", "charts", ...). CSS files are keyed "<chunk key>.css".
// Read by scripts/size-budget.mjs (budgets: docs/perf/size-budget.json). Pure reporting: changes no output file.
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { resolve, relative, dirname, basename } from "node:path";

const posix = (p) => p.split("\\").join("/");

// Stable key of a JS chunk: its own source module (facade) when it has one; else "chunk:<name>";
// when several facade-less chunks share a name (Vite calls 3 of them "index"), the name plus the
// path of the chunk's largest source module ("chunk:index@src/modules/bom/bomDroppedLines.js").
export function chunkKeys(chunks, root) {
  const rel = (id) => posix(relative(root, String(id).split("?")[0]));
  const own = (c) => {
    const id = c.facadeModuleId ? String(c.facadeModuleId) : "";
    // a dependency's own entry (recharts, xlsx, sonner) is keyed by chunk name, never by path: the path
    // depends on where node_modules sits (CI: ./node_modules; a dev worktree may symlink it elsewhere)
    if (!id || id.startsWith("\0") || id.includes("node_modules")) return "";
    const r = rel(id); return r.startsWith("..") ? "" : r;
  };
  const names = new Map();
  for (const c of chunks) if (!own(c)) names.set(c.name, (names.get(c.name) || 0) + 1);
  const keys = new Map();
  for (const c of chunks) {
    let k = own(c);
    if (!k) {
      k = `chunk:${c.name}`;
      if (names.get(c.name) > 1) {
        const all = Object.entries(c.modules || {}).filter(([id]) => !id.startsWith("\0"));
        const app = all.filter(([id]) => !id.includes("node_modules"));
        const mods = (app.length ? app : all).sort((a, b) => (b[1].renderedLength || 0) - (a[1].renderedLength || 0) || (a[0] < b[0] ? -1 : 1));
        if (mods.length) k += `@${rel(mods[0][0]).replace(/^.*node_modules\//, "npm:")}`;
      }
    }
    keys.set(c, k);
  }
  return keys;
}

export function kindOf(chunk) {
  if (chunk.isEntry) return "entry";
  const ids = Object.keys(chunk.modules || {}).filter((id) => !id.startsWith("\0"));
  if (ids.length && ids.every((id) => id.includes("node_modules"))) return "vendor";
  return chunk.facadeModuleId && chunk.isDynamicEntry ? "page" : "shared";
}

export default function chunkSizesPlugin() {
  let root = process.cwd(); let outDir = "dist";
  return {
    name: "erp-chunk-sizes",
    apply: "build",
    configResolved(c) { root = c.root; outDir = resolve(c.root, c.build.outDir); },
    writeBundle(_opts, bundle) {
      const rows = []; const seen = new Map();
      const size = (code) => { const b = Buffer.from(code); return { raw: b.length, gz: gzipSync(b, { level: 9 }).length }; };
      const add = (key, file, kind, s) => {
        // two files with one key (not seen in this build): the 2nd gets "#2" so neither is lost
        const n = (seen.get(key) || 0) + 1; seen.set(key, n);
        rows.push({ key: n > 1 ? `${key}#${n}` : key, file, kind, ...s });
      };
      const chunks = Object.values(bundle).filter((c) => c.type === "chunk");
      const keys = chunkKeys(chunks, root);
      for (const c of chunks) add(keys.get(c), c.fileName, kindOf(c), size(c.code));
      // each CSS file once, keyed "<owner chunk key>.css". The owner is the chunk the CSS was split
      // from: Vite records it in the asset's originalFileNames, either as a source path (facade) or as
      // the owner's preliminary file name ("_App-!~{005}~.js", matched on its hash placeholder) for a chunk without a facade.
      const tok = (f) => (String(f).match(/!~\{[^}]+\}~/) || [""])[0];   // Rollup's hash placeholder, unique per chunk
      const byPrelim = new Map(chunks.filter((c) => tok(c.preliminaryFileName)).map((c) => [tok(c.preliminaryFileName), c]));
      const byFacade = new Map(chunks.filter((c) => c.facadeModuleId).map((c) => [posix(relative(root, String(c.facadeModuleId))), c]));
      for (const a of Object.values(bundle)) {
        if (a.type !== "asset" || !a.fileName.endsWith(".css")) continue;
        const of = (a.originalFileNames || [])[0] || "";
        // a CSS-only chunk (e.g. priceHistory.css) is dropped from the bundle by Vite: no owner, keyed by its own name
        const owner = byFacade.get(of) || (tok(of) && byPrelim.get(tok(of)));
        const key = owner ? `${keys.get(owner)}.css` : `css:${a.name || basename(a.fileName)}`;
        add(key, a.fileName, `${owner ? kindOf(owner) : "shared"}-css`, size(a.source));
      }
      rows.sort((a, b) => a.key.localeCompare(b.key));
      const out = resolve(dirname(outDir), `${basename(outDir)}.chunks.json`);
      writeFileSync(out, JSON.stringify({ outDir: posix(relative(root, outDir)) || ".", chunks: rows }, null, 1) + "\n");
    },
  };
}

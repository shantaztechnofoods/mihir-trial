#!/usr/bin/env node
// SHANTAZ ERP — OFF-SITE copy of the database backup (GitHub Actions, .github/workflows/db-backup.yml).
// READ-ONLY on the ERP: GET / LIST / download only. Never writes to the database or storage.
//
//   node scripts/db-backup/offsite.mjs --check      settings check only (exit 1 + names of what is missing)
//   node scripts/db-backup/offsite.mjs              make the off-site copy in OUT_DIR (default ./out)
//
// Steps:
//   1. refuse unless BACKUP_INSTANCE, SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY are set and all
//      point at the same ERP as this repository (checkTarget) — Live never reads Trial;
//   2. take the newest ZIP from the private bucket erp-db-backups (made daily inside Supabase by
//      the db-backup edge function) when it is younger than 26 h and belongs to this project;
//      otherwise make a fresh dump directly (same format) and warn;
//   3. verify it (sha256 + row count per table) — a damaged copy fails the run;
//   4. copy the stored files (photos, videos, voice notes, PDFs) into a -media ZIP with its own
//      sha256 list, up to BACKUP_MEDIA_MAX_MB (default 400); above that only the list is kept;
//   5. write <name>.zip, <name>.manifest.json, <name>-media.zip, summary.md into OUT_DIR.
// Every failure exits non-zero, so a run that did not save a backup is RED, never green.
import fs from "node:fs";
import path from "node:path";
import {
  DB_BACKUP_BUCKET, STALE_HOURS, checkTarget, dumpProject, verifyBackupZip, newestBackup,
  backupTimeFromName, zipWrite, sha256Hex, utf8, fromUtf8,
} from "../../supabase/functions/_shared/dbBackupCore.js";

const env = process.env;
const INSTANCE = (env.BACKUP_INSTANCE || "").trim().toLowerCase();
const URL_ = (env.SUPABASE_URL || "").trim().replace(/\/$/, "");
const KEY = env.SUPABASE_SERVICE_ROLE_KEY || "";
const REPO = env.GITHUB_REPOSITORY || "";
const OUT = env.OUT_DIR || "out";
const MEDIA_MAX = Number(env.BACKUP_MEDIA_MAX_MB || 400) * 1048576;
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);
const ghError = (m) => console.log(`::error::${m}`);
const ghWarn = (m) => console.log(`::warning::${m}`);

const hdr = (extra = {}) => ({ apikey: KEY, ...(KEY.startsWith("sb_") ? {} : { Authorization: `Bearer ${KEY}` }), ...extra });

async function bucketNames() {
  const r = await fetch(`${URL_}/storage/v1/object/list/${DB_BACKUP_BUCKET}`, {
    method: "POST", headers: hdr({ "Content-Type": "application/json" }),
    body: JSON.stringify({ prefix: "", limit: 1000, sortBy: { column: "name", order: "asc" } }),
  });
  if (!r.ok) return { names: [], error: `${r.status} ${(await r.text()).slice(0, 200)}` };
  return { names: (await r.json()).filter((o) => o.id).map((o) => o.name) };
}
async function download(bucket, p) {
  const r = await fetch(`${URL_}/storage/v1/object/${encodeURIComponent(bucket)}/${p.split("/").map(encodeURIComponent).join("/")}`, { headers: hdr() });
  if (!r.ok) throw new Error(`download ${bucket}/${p} → ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}

async function main() {
  const t = checkTarget({ instance: INSTANCE, url: URL_, repo: REPO, hasKey: !!KEY });
  if (!t.ok) {
    for (const e of t.errors) ghError(`Backup NOT made: ${e}`);
    console.error("Setup steps: docs/BACKUP-RESTORE.md");
    process.exit(1);
  }
  if (process.argv.includes("--check")) { log(`settings OK: ${INSTANCE} → project ${t.ref}`); return; }
  fs.mkdirSync(OUT, { recursive: true });

  // 2. newest Supabase-side copy, or a fresh dump
  let zip = null; let name = null; let origin = "";
  const { names, error } = await bucketNames();
  const newest = newestBackup(names);
  const age = newest ? (Date.now() - backupTimeFromName(newest)) / 3600000 : Infinity;
  if (newest && age <= STALE_HOURS) {
    zip = await download(DB_BACKUP_BUCKET, newest); name = newest; origin = `Supabase-side backup (${age.toFixed(1)} h old)`;
  } else {
    ghWarn(`No Supabase-side backup younger than ${STALE_HOURS} h in bucket ${DB_BACKUP_BUCKET}${error ? ` (${error})` : newest ? ` (newest ${newest})` : ""} — making a fresh copy directly. Check the db-backup edge function and pg_cron (docs/BACKUP-RESTORE.md).`);
    const d = await dumpProject({ url: URL_, key: KEY, source: "github", instance: INSTANCE, log });
    zip = d.zip; name = d.name; origin = "fresh dump by this job";
  }

  // 3. verify — and never accept another ERP's backup
  const v = await verifyBackupZip(zip);
  if (!v.ok) { for (const e of v.errors) ghError(`Backup damaged: ${e}`); process.exit(1); }
  if (v.manifest.project_ref !== t.ref) { ghError(`Backup belongs to project ${v.manifest.project_ref}, not ${t.ref} — refusing`); process.exit(1); }
  fs.writeFileSync(path.join(OUT, name), zip);
  fs.writeFileSync(path.join(OUT, name.replace(/\.zip$/, ".manifest.json")), JSON.stringify(v.manifest, null, 1));
  log(`database: ${name} ${(zip.length / 1048576).toFixed(2)} MB, ${v.manifest.table_count} tables, ${v.manifest.row_count} rows (${origin})`);

  // 4. media
  const objects = JSON.parse(fromUtf8(v.files.get("storage/objects.json")));
  const total = objects.reduce((n, o) => n + (Number(o.size) || 0), 0);
  const media = [];
  const mediaList = [];
  let mediaNote = "";
  if (total > MEDIA_MAX) {
    mediaNote = `stored files are ${(total / 1048576).toFixed(0)} MB, above BACKUP_MEDIA_MAX_MB — only the list is kept`;
    ghWarn(mediaNote);
  } else {
    for (const o of objects) {
      try {
        const data = await download(o.bucket, o.path);
        media.push({ name: `storage/${o.bucket}/${o.path}`, data });
        mediaList.push({ ...o, bytes: data.length, sha256: await sha256Hex(data) });
      } catch (e) { ghError(`media ${o.bucket}/${o.path}: ${e.message}`); process.exitCode = 1; }
    }
  }
  const mediaName = name.replace(/\.zip$/, "-media.zip");
  const mediaZip = await zipWrite([{ name: "media-manifest.json", data: utf8(JSON.stringify({ for: name, files: mediaList, note: mediaNote }, null, 1)) }, ...media], { compress: false });
  fs.writeFileSync(path.join(OUT, mediaName), mediaZip);

  const rows = Object.entries(v.manifest.tables).map(([tb, x]) => `| ${tb} | ${x.rows} | \`${x.sha256.slice(0, 12)}\` |`).join("\n");
  const summary = [
    `## ERP database backup — ${INSTANCE} (${t.ref})`,
    `* **${name}** — ${(zip.length / 1048576).toFixed(2)} MB, ${v.manifest.table_count} tables, ${v.manifest.row_count} rows, made ${v.manifest.created_at} (${origin})`,
    `* **${mediaName}** — ${media.length} of ${objects.length} stored files, ${(mediaZip.length / 1048576).toFixed(2)} MB${mediaNote ? ` (${mediaNote})` : ""}`,
    "* Verified: sha256 + row count of every table match the manifest.",
    "", "| table | rows | sha256 |", "|---|---|---|", rows,
  ].join("\n");
  fs.writeFileSync(path.join(OUT, "summary.md"), summary + "\n");
  if (env.GITHUB_STEP_SUMMARY) fs.appendFileSync(env.GITHUB_STEP_SUMMARY, summary + "\n");
  log("done");
}

main().catch((e) => { ghError(`Backup NOT made: ${e.message || e}`); process.exit(1); });

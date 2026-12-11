// src/utils/backupHealth.js — "no database backup in 26 hours" bell alert (2026-12-11).
// Pure, unit-tested in tests/dbBackup.test.mjs. No React, no DOM, no network.
//
// The daily backup is made inside Supabase (edge function db-backup + pg_cron, migration 093).
// public.db_backup_health() returns { last_ok_at, last_status, last_error, ... } to a Super
// Admin only. When no ok backup exists, or the newest is older than BACKUP_STALE_HOURS, the
// bell shows Super Admin one red alert that opens Settings (Data & Backup). Its id carries the
// IST day, so "dismiss" hides it for that day only — it returns tomorrow if still true.
import { istIsoDate } from "../stores/localDate.js";

export const BACKUP_STALE_HOURS = 26;
export const BACKUP_ALERT_TYPE = "backup_stale";

export function isBackupStale(lastOkAt, nowMs = Date.now(), hours = BACKUP_STALE_HOURS) {
  const t = lastOkAt ? Date.parse(lastOkAt) : NaN;
  if (!Number.isFinite(t)) return true;
  return nowMs - t > hours * 3600000;
}

const fmtIst = (iso) => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return "";
  try {
    return new Date(t).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  } catch { return new Date(t).toISOString().slice(0, 16).replace("T", " "); }
};

/**
 * health: the db_backup_health() answer (null when not Super Admin / not online / RPC missing).
 * → one bell notification, or null when the backup is fresh or health is unknown.
 */
export function backupAlert(health, nowMs = Date.now()) {
  if (!health || typeof health !== "object") return null;
  if (!isBackupStale(health.last_ok_at, nowMs)) return null;
  const last = health.last_ok_at ? `Last good backup ${fmtIst(health.last_ok_at)} IST` : "No database backup has been saved yet";
  const err = health.last_status === "failed" && health.last_error ? ` · Last try failed: ${String(health.last_error).slice(0, 120)}` : "";
  return {
    id: `${BACKUP_ALERT_TYPE}-${istIsoDate(nowMs)}`,
    type: BACKUP_ALERT_TYPE,
    title: `No database backup in the last ${BACKUP_STALE_HOURS} hours`,
    desc: `${last}${err}. Open Settings → Data & Backup; steps in docs/BACKUP-RESTORE.md.`,
  };
}

// drive-backup — who may ask for a Google Drive token (security hardening 2026-12-11,
// 16-owasp #6). Plain JS so the Edge Function (Deno) and the node tests share it.
//
// The backup job (scripts/drive-backup/backup.mjs) proves it holds the project's
// service key by reading backup_secrets with it. That read is refused for signed-in
// users ONLY because anon/authenticated have no SELECT grant on backup_secrets. One
// future grant or policy on that table would have let every logged-in user mint a
// Google Drive access token.
//
// This adds a second, independent check BEFORE that read: a bearer value that is a
// JWT must carry role = "service_role". A user's session token (role
// "authenticated") or the anon key (role "anon") is refused here, whatever the
// table grants are. A new-style secret key ("sb_secret_…", not a JWT) is not
// decoded here; it still has to pass the backup_secrets read.
//
// The JWT signature is NOT verified here (PostgREST verifies it on the read that
// follows); a forged token cannot pass that read.

const b64urlDecode = (s) => {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4);
  if (typeof atob === "function") return atob(b64);
  return Buffer.from(b64, "base64").toString("binary");
};

/** The `role` claim of a JWT, "" when the value is not a JWT, null when it is a JWT that cannot be read. */
export function jwtRole(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) return "";
  try {
    const payload = JSON.parse(b64urlDecode(parts[1]));
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

/**
 * true  -> the value may go on to the backup_secrets read (service-role JWT, or a non-JWT secret key).
 * false -> refuse now: empty, a user/anon JWT, or an unreadable JWT.
 */
export function mayBeServiceKey(token) {
  const key = String(token || "").trim();
  if (!key) return false;
  if (key.startsWith("sb_publishable_")) return false;
  const role = jwtRole(key);
  if (role === "") return true;           // not a JWT (e.g. sb_secret_…): the DB read decides
  return role === "service_role";
}

/** HTML-escape text for the OAuth result page. */
export function escapeHtml(v) {
  return String(v == null ? "" : v).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]);
}

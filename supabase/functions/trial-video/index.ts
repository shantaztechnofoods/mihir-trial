// trial-video — upload a machine's trial VIDEO to Google Drive (owner 2026-12-14 17:56, approved 17:58).
//
// Deployed via the Supabase CLI / MCP (NOT Vercel):   supabase functions deploy trial-video   (verify JWT: ON)
//
// Reuses the ERP's existing Google Drive connection (Settings → Data & Backup → Connect Google Drive,
// function drive-backup): the OAuth refresh token stored in backup_secrets("google_refresh_token") and
// GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET. No new Google login, no token in code. The owner connects
// mihir.shantaz@gmail.com there once; videos go to the "Trial Videos" folder of THAT Drive (created
// automatically inside the backup root folder backup_secrets("drive_root_id"), else in My Drive).
//
// The video bytes never pass through this function: the browser PUTs them straight to a Drive RESUMABLE
// upload session that this function opens (with the browser's Origin, so Google allows the browser).
//
//   POST {action:"probe"}                         → { connected }                   Drive connected? (no Google call)
//   POST {action:"start",  name, mimeType, size}  → { sessionUrl, folderId }        opens the resumable session
//   POST {action:"status", sessionUrl, size}      → { received } | { done, fileId } how much Drive holds (resume)
//   POST {action:"finish", fileId}                → { fileId, url, name }          "anyone with the link can view"
//
// Who: an active Admin / Super Admin, or an active user with Machines → Finish & Transfer (the Trial user).
// Errors: { error, code } — code "not_connected" (Drive not connected), "no_permission", "bad_request", "drive".
// After upload the file is shared "anyone with the link can view" (owner: the QR on the certificate must
// open it on any phone). Nothing in the database is written here; the app saves the link + audit itself.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.106.1";
import { FOLDER_MIME, FOLDER_NAME, allowedOrigin, cleanId, cleanName, folderQuery, isDriveSessionUrl, mayUpload, receivedFrom, startProblem } from "./rules.js";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GOOGLE_CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID") || "";
const GOOGLE_CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") || "";
const API = "https://www.googleapis.com";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
};
const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const NOT_CONNECTED = "Google Drive is not connected. Ask Admin to connect Google Drive (mihir.shantaz@gmail.com) in Settings.";

const service = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
const getSecret = async (key: string) =>
  (await service.from("backup_secrets").select("value").eq("key", key).maybeSingle()).data?.value ?? null;
const setSecret = (key: string, value: string | null) =>
  service.from("backup_secrets").upsert({ key, value, updated_at: new Date().toISOString() });

class HttpError extends Error { constructor(public status: number, public code: string, msg: string) { super(msg); } }

async function caller(req: Request) {
  const auth = req.headers.get("Authorization") || "";
  if (!auth) return null;
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: auth } } });
  const { data: { user } } = await userClient.auth.getUser();
  if (!user) return null;
  const [{ data: row }, perm] = await Promise.all([
    service.from("users").select("id, role_key, status, full_name").eq("id", user.id).maybeSingle(),
    userClient.rpc("has_permission", { p_module: "machines", p_action: "finishTransfer" }),
  ]);
  return mayUpload(row, perm.data === true) ? row : null;
}

let cachedToken: { token: string; until: number } | null = null;
async function accessToken() {
  if (cachedToken && Date.now() < cachedToken.until) return cachedToken.token;
  const refresh = await getSecret("google_refresh_token");
  if (!refresh || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new HttpError(409, "not_connected", NOT_CONNECTED);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, refresh_token: refresh, grant_type: "refresh_token" }),
  });
  const b = await r.json().catch(() => ({}));
  // invalid_grant = the Google access was removed → the Admin must connect again.
  if (!r.ok) throw new HttpError(409, "not_connected", b.error === "invalid_grant" ? NOT_CONNECTED : `Google sign-in error: ${b.error || r.status}`);
  cachedToken = { token: b.access_token, until: Date.now() + Math.max(60, Number(b.expires_in || 3600) - 300) * 1000 };
  return cachedToken.token;
}

async function drive(path: string, init: RequestInit = {}) {
  const token = await accessToken();
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", `Bearer ${token}`);
  return fetch(path.startsWith("https://") ? path : API + path, { ...init, headers });
}
async function driveJson(path: string, init: RequestInit = {}) {
  const r = await drive(path, init);
  const b = await r.json().catch(() => ({}));
  if (!r.ok) throw new HttpError(502, "drive", `Google Drive error (${r.status}): ${b?.error?.message || ""}`.trim());
  return b;
}

async function alive(id: string) {
  if (!cleanId(id)) return false;
  const r = await drive(`/drive/v3/files/${id}?fields=id,trashed,mimeType`);
  if (!r.ok) return false;
  const f = await r.json().catch(() => ({}));
  return !f.trashed && f.mimeType === FOLDER_MIME;
}

/** The "Trial Videos" folder id: cached → found inside the backup root (or My Drive) → created there. */
async function videosFolder() {
  const cached = await getSecret("trial_videos_folder_id");
  if (cached && await alive(cached)) return cached;
  const root = await getSecret("drive_root_id");
  const parent = root && await alive(root) ? root : "";
  const found = await driveJson(`/drive/v3/files?q=${encodeURIComponent(folderQuery(parent))}&fields=files(id)&pageSize=1`);
  let id = found.files && found.files[0] && found.files[0].id;
  if (!id) {
    const made = await driveJson("/drive/v3/files?fields=id", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: FOLDER_NAME, mimeType: FOLDER_MIME, ...(parent ? { parents: [parent] } : {}) }),
    });
    id = made.id;
  }
  await setSecret("trial_videos_folder_id", id);
  await setSecret("trial_videos_folder_url", `https://drive.google.com/drive/folders/${id}`);
  return id as string;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json(405, { error: "Method not allowed" });
  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { return json(400, { error: "Invalid JSON body", code: "bad_request" }); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json(400, { error: "Invalid JSON body", code: "bad_request" });

  const who = await caller(req);
  if (!who) return json(403, { error: "You do not have permission to upload the trial video (Machines → Finish & Transfer).", code: "no_permission" });

  try {
    // The app asks first; "connected: false" → the Trial user may skip the video (never block the factory).
    if (body.action === "probe") {
      return json(200, { connected: Boolean(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET && await getSecret("google_refresh_token")) });
    }
    if (body.action === "start") {
      const problem = startProblem(body as { name: string; mimeType: string; size: number });
      if (problem) return json(400, { error: problem, code: "bad_request" });
      const folderId = await videosFolder();
      const headers: Record<string, string> = {
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Type": String(body.mimeType),
        "X-Upload-Content-Length": String(Number(body.size)),
      };
      const origin = allowedOrigin(req.headers.get("Origin"));
      if (origin) headers.Origin = origin;   // Google then answers the browser's PUTs with CORS for this origin
      const r = await drive("/upload/drive/v3/files?uploadType=resumable&fields=id,name", {
        method: "POST", headers,
        body: JSON.stringify({ name: cleanName(body.name), mimeType: String(body.mimeType), parents: [folderId] }),
      });
      const sessionUrl = r.headers.get("Location") || r.headers.get("location") || "";
      if (!r.ok || !isDriveSessionUrl(sessionUrl)) {
        const b = await r.json().catch(() => ({}));
        return json(502, { error: `Google Drive did not open the upload (${r.status}) ${b?.error?.message || ""}`.trim(), code: "drive" });
      }
      return json(200, { sessionUrl, folderId });
    }

    if (body.action === "status") {
      const sessionUrl = String(body.sessionUrl || "");
      const size = Number(body.size);
      if (!isDriveSessionUrl(sessionUrl) || !(size > 0)) return json(400, { error: "Bad upload session", code: "bad_request" });
      // The session URL itself authorises the upload; no Google token is sent to it.
      const r = await fetch(sessionUrl, { method: "PUT", headers: { "Content-Range": `bytes */${size}`, "Content-Length": "0" } });
      if (r.status === 200 || r.status === 201) {
        const f = await r.json().catch(() => ({}));
        return json(200, { done: true, fileId: f.id || "", received: size });
      }
      if (r.status === 308) { await r.body?.cancel(); return json(200, { received: receivedFrom(r.headers.get("Range")) }); }
      await r.body?.cancel();
      if (r.status === 404 || r.status === 410) return json(410, { error: "The upload expired. Press Upload again.", code: "expired" });
      return json(502, { error: `Google Drive did not answer (${r.status})`, code: "drive" });
    }

    if (body.action === "finish") {
      const fileId = cleanId(body.fileId);
      if (!fileId) return json(400, { error: "Bad file id", code: "bad_request" });
      const folderId = await videosFolder();
      const f = await driveJson(`/drive/v3/files/${fileId}?fields=id,name,parents,webViewLink,mimeType,trashed`);
      // Only a video inside "Trial Videos" is ever shared — this action cannot open any other Drive file.
      if (f.trashed || !Array.isArray(f.parents) || !f.parents.includes(folderId) || !String(f.mimeType || "").startsWith("video/"))
        return json(400, { error: "This file is not a trial video.", code: "bad_request" });
      await driveJson(`/drive/v3/files/${fileId}/permissions?fields=id`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role: "reader", type: "anyone", allowFileDiscovery: false }),
      });
      return json(200, { fileId: f.id, url: f.webViewLink || `https://drive.google.com/file/d/${f.id}/view`, name: f.name || "" });
    }

    return json(400, { error: "Unknown action", code: "bad_request" });
  } catch (e) {
    if (e instanceof HttpError) return json(e.status, { error: e.message, code: e.code });
    return json(500, { error: String((e as Error).message || e), code: "drive" });
  }
});

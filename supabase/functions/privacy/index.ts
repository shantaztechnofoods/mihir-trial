// privacy — public Privacy Policy and Terms of Use for SHANTAZ ERP (owner 2026-12-15).
//
// Google's OAuth consent screen (Google Drive connection: backups + machine trial videos) needs a public
// Privacy Policy and Terms page. This function serves both as plain text, with no login:
//
//   GET /functions/v1/privacy         → Privacy Policy
//   GET /functions/v1/privacy/terms   → Terms of Use
//
// Deployed via the Supabase CLI / MCP (NOT Vercel):   supabase functions deploy privacy --no-verify-jwt
// (supabase/config.toml: [functions.privacy] verify_jwt = false — Google and visitors carry no JWT).
// Already deployed by hand on ERP LIVE (owner, 15 Dec 2026); this file records it so the code matches.
// No database, no secrets, no environment variables: static text only.

const LAST_UPDATED = "15 December 2026";
const CONTACT = "mihir.shantaz@gmail.com";

const PRIVACY = `SHANTAZ ERP — Privacy Policy
SHANTA G TECHNOFOODS LLP
Last updated: ${LAST_UPDATED}

1. Who we are
SHANTAZ ERP is the internal purchase, inventory and production system of SHANTA G TECHNOFOODS LLP.
It is used only by the company's own staff. It is not offered to the public.

2. What the app accesses in Google
When an administrator connects Google Drive, the app asks only for the "drive.file" permission.
This lets the app see and manage ONLY the files that the app itself creates:
  - database backup files, and
  - machine trial videos.
The app cannot see, read, change or delete any other file in your Google Drive.

3. What we store
  - The email address of the connected administrator's Google account.
  - The access needed to keep uploading backups and trial videos (stored securely on the company's server).
  - Business records entered by staff (items, stock, purchases, machines, trial certificates).

4. Where data is kept
All data stays in the company's own Supabase database and the company's own Google Drive.

5. Sharing
We do not sell, rent or share any data with anyone. Data is used only to run the company's work.
Google user data is used only to save and open the app's own backups and trial videos.

6. Removing access
You can remove the app's access at any time: Google Account > Security > Third-party access
(or "Your connections to third-party apps & services"), then remove SHANTAZ ERP.
An administrator can also disconnect Google Drive inside the app.

7. Contact
Questions about this policy: ${CONTACT}
`;

const TERMS = `SHANTAZ ERP — Terms of Use
SHANTA G TECHNOFOODS LLP
Last updated: ${LAST_UPDATED}

1. Who may use it
SHANTAZ ERP is for the internal use of SHANTA G TECHNOFOODS LLP staff only, with an account created
by the company. Do not share your login with anyone.

2. Use of the app
Use the app only for the company's work. Enter correct information. Everything you do is recorded
in the app's audit history.

3. Google Drive
When connected, the app uses Google Drive only to save and open the files it creates itself
(database backups and machine trial videos), with the "drive.file" permission.
Access can be removed at any time: Google Account > Security > Third-party access.

4. Data
All data belongs to SHANTA G TECHNOFOODS LLP and is kept in the company's Supabase database and
Google Drive. It is not sold or shared. See the Privacy Policy for details.

5. Changes
The company may update the app and these terms. The date above shows the latest version.

6. Contact
${CONTACT}
`;

const headers = {
  "Content-Type": "text/plain; charset=utf-8",
  "Cache-Control": "public, max-age=3600",
  "Access-Control-Allow-Origin": "*",
  "X-Content-Type-Options": "nosniff",
};

Deno.serve((req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...headers, "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS" } });
  if (req.method !== "GET" && req.method !== "HEAD") return new Response("Method not allowed\n", { status: 405, headers });
  const path = new URL(req.url).pathname.replace(/\/+$/, "");
  const body = /\/terms$/.test(path) ? TERMS : PRIVACY;
  return new Response(req.method === "HEAD" ? null : body, { status: 200, headers });
});

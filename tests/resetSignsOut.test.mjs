// feat/reset-signs-out (owner, 2026-12-15 16:36): when a Super Admin resets a
// user's password, or disables a user, that user is signed out of EVERY device
// already signed in. supabase-js has no admin sign-out by user id, so the
// functions turn a one-time magic-link token into a session on a throw-away
// client and call auth.admin.signOut(jwt, "global"). Fails on origin/main
// 4d052f2: endAllSessions did not exist and neither handler signed anyone out.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const A = await import("../supabase/functions/admin-create-user/userAdmin.js");
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Minimal fake: users table + audit_log + the auth admin calls the sign-out uses.
function fake({ users, signOutError = null, verifyError = null } = {}) {
  const db = { users: users.map((u) => ({ ...u })), audit: [] };
  const log = [];
  const authUsers = users.map((u) => ({ id: u.id, email: `${u.username}@users.shantaz.local` }));
  const service = {
    db, log,
    from(table) {
      const ops = []; const b = {};
      for (const m of ["select", "eq", "update", "insert", "maybeSingle"]) b[m] = (...a) => { ops.push({ op: m, args: a }); return b; };
      b.then = (ok, err) => Promise.resolve().then(() => {
        const op = (n) => ops.find((o) => o.op === n);
        const id = ops.find((o) => o.op === "eq" && o.args[0] === "id")?.args[1];
        if (table === "audit_log") { db.audit.push(op("insert").args[0]); return { data: null, error: null }; }
        if (op("update")) {
          log.push("row");
          const hit = db.users.filter((u) => u.id === id); hit.forEach((u) => Object.assign(u, op("update").args[0]));
          return { data: hit.map((u) => ({ id: u.id })), error: null };
        }
        return { data: db.users.find((u) => u.id === id) || null, error: null };
      }).then(ok, err);
      return b;
    },
    auth: { admin: {
      async updateUserById(id, attrs) { log.push(attrs.password ? "password" : `ban:${attrs.ban_duration}`); return { data: { user: { id } }, error: null }; },
      async getUserById(id) { const u = authUsers.find((x) => x.id === id); return { data: { user: u || null }, error: u ? null : { status: 404, message: "User not found" } }; },
      async generateLink({ type, email }) { log.push(`link:${type}:${email}`); return { data: { properties: { hashed_token: `h-${email}` } }, error: null }; },
      async signOut(jwt, scope) { log.push(`signOut:${jwt}:${scope}`); return { data: null, error: signOutError }; },
    } },
  };
  const fresh = [];
  const freshClient = () => {
    const c = { auth: { async verifyOtp(p) {
      log.push(`verify:${p.type}:${p.token_hash}`);
      return verifyError ? { data: {}, error: verifyError } : { data: { session: { access_token: `jwt-for-${p.token_hash}` } }, error: null };
    } } };
    fresh.push(c); return c;
  };
  return { service, freshClient, fresh };
}

const SA = { id: "sa-1", username: "boss", full_name: "Boss", role_key: "super_admin", status: "active" };
const SONU = { id: "u2", username: "sonu", full_name: "Sonu Kumar", role_key: "dept_staff", status: "active" };
const ctx = (f, body) => ({ body, user: { id: SA.id }, caller: { full_name: "Boss", role_key: "super_admin" }, service: f.service, freshClient: f.freshClient });

test("reset: the user is signed out of every device (scope global), after the password changes", async () => {
  const f = fake({ users: [SA, SONU] });
  const r = await A.handleResetPassword(ctx(f, { userId: "u2", newPassword: "newpass1" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.signedOutEverywhere, true);
  assert.deepEqual(f.service.log, [
    "password",
    "link:magiclink:sonu@users.shantaz.local",
    "verify:magiclink:h-sonu@users.shantaz.local",
    "signOut:jwt-for-h-sonu@users.shantaz.local:global",
  ]);
  assert.equal(f.fresh.length, 1, "the one-time session lives on a throw-away client, never the service client");
  assert.deepEqual(f.service.db.audit.at(-1).details, { signedOutEverywhere: true });
});

test("reset: if the sign-out cannot be confirmed the password still changes and the admin gets a plain warning", async () => {
  const f = fake({ users: [SA, SONU], signOutError: { status: 500, message: "upstream" } });
  const r = await A.handleResetPassword(ctx(f, { userId: "u2", newPassword: "newpass1" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.signedOutEverywhere, false);
  assert.match(r.body.warning, /Password changed, but signing Sonu Kumar out of other devices could not be confirmed/);
});

test("reset: no client for the sign-out → reported, never a crash", async () => {
  const f = fake({ users: [SA, SONU] });
  const r = await A.handleResetPassword({ ...ctx(f, { userId: "u2", newPassword: "newpass1" }), freshClient: undefined });
  assert.equal(r.status, 200);
  assert.equal(r.body.signedOutEverywhere, false);
});

test("disable: signs out every device BEFORE the ban (a banned login cannot get the one-time session)", async () => {
  const f = fake({ users: [SA, SONU] });
  const r = await A.handleSetStatus(ctx(f, { userId: "u2", status: "disabled" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.signedOutEverywhere, true);
  assert.equal(r.body.sessionsEnded, true);
  assert.deepEqual(f.service.log, [
    "row",
    "link:magiclink:sonu@users.shantaz.local",
    "verify:magiclink:h-sonu@users.shantaz.local",
    "signOut:jwt-for-h-sonu@users.shantaz.local:global",
    `ban:${A.BAN_FOREVER}`,
  ]);
});

test("enable never signs anyone out", async () => {
  const f = fake({ users: [SA, { ...SONU, status: "disabled" }] });
  const r = await A.handleSetStatus(ctx(f, { userId: "u2", status: "active" }));
  assert.equal(r.status, 200);
  assert.ok(!f.service.log.some((l) => l.startsWith("signOut")));
});

test("serveAdmin hands freshClient to the handler; both index.ts files provide one", async () => {
  let seen = null;
  const fc = () => ({});
  const req = { method: "POST", headers: { get: () => "Bearer x" }, json: async () => ({}) };
  const f = fake({ users: [SA] });
  await A.serveAdmin(req, {
    userClientFor: () => ({ auth: { getUser: async () => ({ data: { user: { id: SA.id } }, error: null }) } }),
    serviceClient: () => f.service, freshClient: fc,
  }, async (c) => { seen = c.freshClient; return { status: 200, body: {} }; });
  assert.equal(seen, fc);
  for (const fn of ["admin-reset-password", "admin-deactivate-user"]) {
    assert.match(read(`supabase/functions/${fn}/index.ts`), /freshClient: \(\) => createClient\(SUPABASE_URL, SUPABASE_ANON_KEY/, fn);
  }
});

test("UI: after a reset the admin reads '<name> has been signed out on all devices.'", () => {
  const ui = read("src/modules/users-roles/UserManagementPage.jsx");
  assert.match(ui, /\$\{nameOf\(resetUser\)\} has been signed out on all devices\./);
  assert.match(ui, /setResetSignedOut\(\{ ok: res\.signedOutEverywhere === true/);
});

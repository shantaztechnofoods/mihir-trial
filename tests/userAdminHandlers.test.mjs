// fix/user-management-pro (2026-12-07): the four User Management Edge Functions,
// run in Node against a mocked Supabase client. Every test names the bug it
// pins; on origin/main 5361d80 this file fails (userAdmin.js did not exist and
// the old index.ts had the behaviour described in each test).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const FN = ["admin-create-user", "admin-reset-password", "admin-deactivate-user", "admin-delete-user"];
const A = await import("../supabase/functions/admin-create-user/userAdmin.js");

// ── Fake service client ──────────────────────────────────────────────────────
// db: { users: [...rows], roles: [...keys], handover: count }, auth: [{id,email}]
function fakeService({ users = [], roles = ["Admin", "dept_staff", "no_access", "super_admin"], handover = 0, auth = null, hooks = {} } = {}) {
  const db = { users: users.map((u) => ({ ...u })), audit: [] };
  const authUsers = auth || users.map((u) => ({ id: u.id, email: `${u.username}@users.shantaz.local`, banned: false }));
  const calls = [];
  const svc = {
    db, authUsers, calls,
    from(table) {
      const ops = []; const b = {};
      for (const m of ["select", "eq", "or", "update", "delete", "insert", "upsert", "single", "maybeSingle"]) b[m] = (...a) => { ops.push({ op: m, args: a }); return b; };
      b.then = (ok, err) => {
        calls.push({ table, ops });
        return Promise.resolve().then(() => answer(table, ops)).then(ok, err);
      };
      return b;
    },
    auth: { admin: {
      async createUser(attrs) {
        const { email } = attrs;
        calls.push({ auth: "createUser", email, attrs });
        if (hooks.createUser) { const r = hooks.createUser(email); if (r) return r; }
        if (authUsers.some((u) => u.email === email)) return { data: { user: null }, error: { status: 422, code: "email_exists", message: "A user with this email address has already been registered" } };
        const id = `new-${authUsers.length + 1}`;
        authUsers.push({ id, email, ...(attrs.ban_duration ? { ban_duration: attrs.ban_duration } : {}) });
        // the 009 trigger: a locked profile
        db.users.push({ id, username: email.split("@")[0], full_name: email.split("@")[0], role_key: "no_access", status: "disabled", departments: [] });
        return { data: { user: { id, email } }, error: null };
      },
      async deleteUser(id) {
        calls.push({ auth: "deleteUser", id });
        if (hooks.deleteUser) { const r = hooks.deleteUser(id); if (r) return r; }
        const i = authUsers.findIndex((u) => u.id === id);
        if (i < 0) return { data: null, error: { status: 404, code: "user_not_found", message: "User not found" } };
        authUsers.splice(i, 1);
        db.users = db.users.filter((u) => u.id !== id); // ON DELETE CASCADE
        return { data: {}, error: null };
      },
      async updateUserById(id, attrs) {
        calls.push({ auth: "updateUserById", id, attrs });
        if (hooks.updateUserById) { const r = hooks.updateUserById(id, attrs); if (r) return r; }
        const u = authUsers.find((x) => x.id === id);
        if (!u) return { data: null, error: { status: 404, code: "user_not_found", message: "User not found" } };
        Object.assign(u, attrs);
        return { data: { user: u }, error: null };
      },
      async listUsers() { calls.push({ auth: "listUsers" }); return { data: { users: authUsers.map((u) => ({ ...u })) }, error: null }; },
    } },
  };
  function answer(table, ops) {
    const op = (n) => ops.find((o) => o.op === n);
    const eqv = (col) => ops.find((o) => o.op === "eq" && o.args[0] === col)?.args[1];
    if (table === "roles") return { data: roles.includes(eqv("key")) ? { key: eqv("key") } : null, error: null };
    if (table === "audit_log") { db.audit.push(op("insert").args[0]); return { data: null, error: null }; }
    if (table === "handover_events") return { data: null, count: handover, error: null };
    if (table === "users") {
      if (op("upsert")) {
        if (hooks.upsert) { const r = hooks.upsert(op("upsert").args[0]); if (r) return r; }
        const row = op("upsert").args[0];
        const i = db.users.findIndex((u) => u.id === row.id);
        if (i >= 0) db.users[i] = { ...db.users[i], ...row }; else db.users.push({ ...row });
        return { data: db.users.find((u) => u.id === row.id), error: null };
      }
      if (op("update")) {
        const id = eqv("id"); const hit = db.users.filter((u) => u.id === id);
        hit.forEach((u) => Object.assign(u, op("update").args[0]));
        return { data: hit.map((u) => ({ id: u.id })), error: null };
      }
      if (op("delete")) {
        if (hooks.profileDelete) { const r = hooks.profileDelete(); if (r) return r; }
        db.users = db.users.filter((u) => u.id !== eqv("id")); return { data: null, error: null };
      }
      const id = eqv("id"), un = eqv("username");
      const row = db.users.find((u) => (id !== undefined ? u.id === id : u.username === un)) || null;
      return { data: row, error: null };
    }
    return { data: null, error: null };
  }
  return svc;
}

const SA = { id: "sa-1", username: "boss", full_name: "Boss", role_key: "super_admin", status: "active" };
const ctx = (service, body, user = { id: SA.id }) => ({ body, user, caller: { full_name: "Boss", role_key: "super_admin" }, service });
const authCalls = (svc, name) => svc.calls.filter((c) => c.auth === name);

// ── The four copies are the same file ────────────────────────────────────────
test("userAdmin.js is identical in all four admin-* functions, and each index.ts uses it", () => {
  const base = readFileSync("supabase/functions/admin-create-user/userAdmin.js", "utf8");
  const handler = { "admin-create-user": "handleCreateUser", "admin-reset-password": "handleResetPassword",
    "admin-deactivate-user": "handleSetStatus", "admin-delete-user": "handleDeleteUser" };
  for (const f of FN) {
    assert.equal(readFileSync(`supabase/functions/${f}/userAdmin.js`, "utf8"), base,
      `${f}/userAdmin.js differs — copy supabase/functions/admin-create-user/userAdmin.js over it`);
    const idx = readFileSync(`supabase/functions/${f}/index.ts`, "utf8");
    assert.match(idx, new RegExp(`import \\{ serveAdmin, ${handler[f]} \\} from "\\./userAdmin\\.js";`), f);
    assert.match(idx, new RegExp(`serveAdmin\\(req, \\{[\\s\\S]*\\}, ${handler[f]}\\)\\);`), f);
    assert.match(idx, /SUPABASE_SERVICE_ROLE_KEY/, f);
  }
  assert.doesNotMatch(base, /^import /m, "no imports: runs in Deno and Node");
  assert.doesNotMatch(base, /[ऀ-ॿ]/, "English only");
});

// ── serveAdmin: the front door ───────────────────────────────────────────────
const req = (body, { method = "POST", auth = "Bearer x" } = {}) => ({
  method, headers: { get: (k) => (k === "Authorization" ? auth : null) },
  json: async () => (typeof body === "string" ? JSON.parse(body) : body),
});
const deps = (service, user = { id: SA.id }) => ({
  userClientFor: () => ({ auth: { getUser: async () => ({ data: { user }, error: user ? null : { message: "bad jwt" } }) } }),
  serviceClient: () => service,
});
const read = async (res) => ({ status: res.status, body: JSON.parse(await res.text()) });

test("serveAdmin: expired session = 401 with a clear sentence (was 'Invalid session')", async () => {
  const r = await read(await A.serveAdmin(req({}), deps(fakeService({ users: [SA] }), null), A.handleResetPassword));
  assert.equal(r.status, 401);
  assert.equal(r.body.error, A.MSG.sessionExpired);
});

test("serveAdmin: only an ACTIVE Super Admin passes (#418)", async () => {
  for (const caller of [{ ...SA, role_key: "Admin" }, { ...SA, status: "disabled" }]) {
    const r = await read(await A.serveAdmin(req({ userId: "x", newPassword: "abcdef" }), deps(fakeService({ users: [caller] })), A.handleResetPassword));
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "forbidden");
  }
});

test("serveAdmin: a crash inside a handler still answers JSON (was a bare 500 → raw text on screen)", async () => {
  const r = await read(await A.serveAdmin(req({}), deps(fakeService({ users: [SA] })), async () => { throw new Error("boom"); }));
  assert.equal(r.status, 500);
  assert.equal(r.body.error, A.MSG.unexpected);
  const bad = await read(await A.serveAdmin(req("[1]"), deps(fakeService({ users: [SA] })), A.handleResetPassword));
  assert.equal(bad.status, 400);
  const opt = await A.serveAdmin(req({}, { method: "OPTIONS" }), deps(fakeService()), A.handleResetPassword);
  assert.equal(opt.status, 200);
});

// ── admin-create-user ────────────────────────────────────────────────────────
test("create: success saves role, status and department in one go and audits it", async () => {
  const svc = fakeService({ users: [SA] });
  const r = await A.handleCreateUser(ctx(svc, { username: " Ramesh ", password: "secret1", roleKey: "dept_staff", departments: ["Assembly"] }));
  assert.equal(r.status, 200);
  assert.equal(r.body.username, "ramesh");
  assert.equal(r.body.user.role_key, "dept_staff");
  assert.equal(r.body.user.status, "active");
  assert.deepEqual(r.body.user.departments, ["Assembly"]);
  const a = svc.db.audit.find((x) => x.type === "user_create");
  assert.deepEqual(a.new_value.departments, ["Assembly"]);
});

test("create: a username with spaces is refused, not silently changed (old code made 'Ramesh Patel' → 'rameshpatel')", async () => {
  const svc = fakeService({ users: [SA] });
  const r = await A.handleCreateUser(ctx(svc, { username: "ramesh patel", password: "secret1", roleKey: "Admin" }));
  assert.equal(r.status, 400);
  assert.equal(r.body.field, "username");
  assert.equal(authCalls(svc, "createUser").length, 0);
  for (const bad of ["a", ".ramesh", "ramesh.", "ra..mesh", "x".repeat(31)]) {
    assert.equal((await A.handleCreateUser(ctx(svc, { username: bad, password: "secret1", roleKey: "Admin" }))).body.field, "username", bad);
  }
});

test("create: password rules are checked on the server too (old create accepted '1')", async () => {
  const svc = fakeService({ users: [SA] });
  for (const pw of ["1", "12345", " secret1", "x".repeat(73)]) {
    const r = await A.handleCreateUser(ctx(svc, { username: "ok1", password: pw, roleKey: "Admin" }));
    assert.equal(r.status, 400, pw);
    assert.equal(r.body.field, "password");
  }
  assert.equal(authCalls(svc, "createUser").length, 0);
});

test("create: unknown role / missing department answer in plain English with the field", async () => {
  const svc = fakeService({ users: [SA] });
  const r1 = await A.handleCreateUser(ctx(svc, { username: "ok1", password: "secret1", roleKey: "Ghost" }));
  assert.equal(r1.body.field, "role");
  assert.doesNotMatch(r1.body.error, /public\.roles|roleKey/, "no table names on screen");
  const r2 = await A.handleCreateUser(ctx(svc, { username: "ok1", password: "secret1", roleKey: "dept_staff", departments: [] }));
  assert.equal(r2.body.field, "department");
  const r3 = await A.handleCreateUser(ctx(svc, { username: "ok1", password: "secret1", roleKey: "Admin", departments: ["Paint"] }));
  assert.equal(r3.body.error, 'Unknown department "Paint"');
});

test("create: duplicate username = 409 under Username; a half-made login says how to fix it", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", role_key: "dept_staff", status: "active" },
    { id: "u3", username: "ghost", role_key: "no_access", status: "disabled", last_login: null }] });
  const r = await A.handleCreateUser(ctx(svc, { username: "SONU", password: "secret1", roleKey: "Admin" }));
  assert.equal(r.status, 409);
  assert.equal(r.body.field, "username");
  const h = await A.handleCreateUser(ctx(svc, { username: "ghost", password: "secret1", roleKey: "Admin" }));
  assert.match(h.body.error, /Delete it in the list, then create it again/);
});

test("create: an orphan sign-in record (no profile) is removed and the create succeeds (was: raw 'already been registered')", async () => {
  const svc = fakeService({ users: [SA], auth: [{ id: SA.id, email: "boss@users.shantaz.local" }, { id: "old-9", email: "kiran@users.shantaz.local" }] });
  const r = await A.handleCreateUser(ctx(svc, { username: "kiran", password: "secret1", roleKey: "Admin" }));
  assert.equal(r.status, 200);
  assert.ok(authCalls(svc, "deleteUser").some((c) => c.id === "old-9"));
  assert.equal(svc.db.audit.at(-1).details.repairedOrphanLogin, true);
});

test("create: an orphan that still has factory history is NOT removed; clear message", async () => {
  const svc = fakeService({ users: [SA], auth: [{ id: SA.id, email: "boss@users.shantaz.local" }, { id: "old-9", email: "kiran@users.shantaz.local" }],
    hooks: { deleteUser: (id) => (id === "old-9" ? { error: { status: 500, message: "Database error deleting user" } } : null) } });
  const r = await A.handleCreateUser(ctx(svc, { username: "kiran", password: "secret1", roleKey: "Admin" }));
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Choose a different username/);
});

test("create is all-or-nothing: profile save fails → the new sign-in record is deleted again (no orphan)", async () => {
  const svc = fakeService({ users: [SA], hooks: { upsert: () => ({ data: null, error: { message: "permission denied for table users" } }) } });
  const r = await A.handleCreateUser(ctx(svc, { username: "neo", password: "secret1", roleKey: "Admin" }));
  assert.equal(r.status, 500);
  assert.match(r.body.error, /login was not created\. Nothing was saved/);
  assert.equal(svc.authUsers.some((u) => u.email.startsWith("neo@")), false, "auth user rolled back");
  assert.equal(svc.db.users.some((u) => u.username === "neo"), false, "no profile left");
});

test("create: a profile that saved with the wrong role (trigger default kept) also rolls back", async () => {
  const svc = fakeService({ users: [SA], hooks: { upsert: (row) => ({ data: { ...row, role_key: "no_access", status: "disabled" }, error: null }) } });
  const r = await A.handleCreateUser(ctx(svc, { username: "neo", password: "secret1", roleKey: "Admin" }));
  assert.equal(r.status, 500);
  assert.equal(svc.authUsers.some((u) => u.email.startsWith("neo@")), false);
});

test("create: if the rollback itself fails, the message says exactly what to do", async () => {
  const svc = fakeService({ users: [SA], hooks: {
    upsert: () => ({ data: null, error: { message: "x" } }),
    deleteUser: () => ({ error: { status: 500, message: "network" } }) } });
  const r = await A.handleCreateUser(ctx(svc, { username: "neo", password: "secret1", roleKey: "Admin" }));
  assert.match(r.body.error, /could not undo it\. Delete "neo" in the list/);
});

test("create: Live's stricter Auth password policy is shown under Password", async () => {
  const svc = fakeService({ users: [SA], hooks: { createUser: () => ({ data: { user: null }, error: { status: 422, code: "weak_password", message: "Password should be at least 8 characters." } }) } });
  const r = await A.handleCreateUser(ctx(svc, { username: "neo", password: "secret1", roleKey: "Admin" }));
  assert.equal(r.status, 400);
  assert.equal(r.body.field, "password");
  assert.equal(r.body.error, "Password should be at least 8 characters.");
});

// ── admin-reset-password ─────────────────────────────────────────────────────
test("reset: success changes the password and audits it", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", full_name: "Sonu" }] });
  const r = await A.handleResetPassword(ctx(svc, { userId: "u2", newPassword: "newpass1" }));
  assert.equal(r.status, 200);
  assert.equal(svc.authUsers.find((u) => u.id === "u2").password, "newpass1");
  assert.equal(svc.db.audit.at(-1).type, "user_password_reset");
});

test("reset: same password rules as create; message is plain English (was 'newPassword must be…')", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu" }] });
  const r = await A.handleResetPassword(ctx(svc, { userId: "u2", newPassword: "abc" }));
  assert.equal(r.body.error, "Password must be at least 6 characters");
  assert.equal(r.body.field, "password");
  assert.equal((await A.handleResetPassword(ctx(svc, { userId: "u2", newPassword: "abcdef " }))).body.error, "Password cannot start or end with a space");
});

test("reset: a user deleted in another window = 404 'no longer exists' (client used to call that 'not deployed')", async () => {
  const r = await A.handleResetPassword(ctx(fakeService({ users: [SA] }), { userId: "gone", newPassword: "newpass1" }));
  assert.equal(r.status, 404);
  assert.equal(r.body.code, "user_missing");
});

test("reset: a profile without a sign-in record says it is damaged", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu" }], auth: [{ id: SA.id, email: "boss@users.shantaz.local" }] });
  const r = await A.handleResetPassword(ctx(svc, { userId: "u2", newPassword: "newpass1" }));
  assert.equal(r.status, 409);
  assert.equal(r.body.error, A.MSG.damagedLogin);
});

// ── admin-deactivate-user ────────────────────────────────────────────────────
test("disable: bans after the row is disabled; enable lifts the ban before the row turns active", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", status: "active", role_key: "dept_staff" }] });
  const d = await A.handleSetStatus(ctx(svc, { userId: "u2", status: "disabled" }));
  assert.equal(d.status, 200);
  assert.equal(svc.db.users.find((u) => u.id === "u2").status, "disabled");
  assert.equal(svc.authUsers.find((u) => u.id === "u2").ban_duration, A.BAN_FOREVER);
  const e = await A.handleSetStatus(ctx(svc, { userId: "u2", status: "active" }));
  assert.equal(e.status, 200);
  assert.equal(svc.authUsers.find((u) => u.id === "u2").ban_duration, "none");
  const order = svc.calls.map((c) => c.auth === "updateUserById" ? `ban:${c.attrs.ban_duration}` : (c.ops?.some((o) => o.op === "update") ? "row" : null)).filter(Boolean);
  assert.deepEqual(order, ["row", `ban:${A.BAN_FOREVER}`, "ban:none", "row"]);
});

test("disable: never yourself, never a Super Admin (server guard)", async () => {
  const svc = fakeService({ users: [SA, { id: "sa-2", username: "boss2", role_key: "super_admin", status: "active" }] });
  const self = await A.handleSetStatus(ctx(svc, { userId: SA.id, status: "disabled" }));
  assert.equal(self.status, 403); assert.equal(self.body.code, "self");
  const other = await A.handleSetStatus(ctx(svc, { userId: "sa-2", status: "disabled" }));
  assert.equal(other.status, 403); assert.equal(other.body.code, "super_admin");
  assert.equal(svc.calls.filter((c) => c.auth === "updateUserById").length, 0, "no ban / unban before the guards");
  // enabling a Super Admin (or yourself) stays allowed — only disabling is refused
  assert.equal((await A.handleSetStatus(ctx(svc, { userId: "sa-2", status: "active" }))).status, 200);
  assert.equal(svc.db.users.find((u) => u.id === "sa-2").status, "active");
});

test("disable: a failed ban is reported as a warning, the login stays disabled", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", status: "active" }],
    hooks: { updateUserById: (_id, a) => (a.ban_duration === A.BAN_FOREVER ? { error: { message: "rate limited" } } : null) } });
  const r = await A.handleSetStatus(ctx(svc, { userId: "u2", status: "disabled" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.sessionsEnded, false);
  assert.match(r.body.warning, /Login disabled/);
});

// ── admin-delete-user ────────────────────────────────────────────────────────
test("delete: a plain user is fully removed (sign-in record + profile) and audited", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", role_key: "Admin" }] });
  const r = await A.handleDeleteUser(ctx(svc, { userId: "u2" }));
  assert.equal(r.status, 200);
  assert.equal(svc.db.users.some((u) => u.id === "u2"), false);
  assert.equal(svc.authUsers.some((u) => u.id === "u2"), false);
  assert.equal(svc.db.audit.at(-1).type, "user_delete");
});

test("delete: a worker with handover history is refused BEFORE anything changes (was: profile deleted, sign-in record orphaned)", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", role_key: "dept_staff" }], handover: 3 });
  const r = await A.handleDeleteUser(ctx(svc, { userId: "u2" }));
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Use Disable instead/);
  assert.equal(authCalls(svc, "deleteUser").length, 0);
  assert.equal(svc.db.users.some((u) => u.id === "u2"), true, "profile untouched");
});

test("delete: if Auth refuses (database error) the profile is NOT force-deleted", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", role_key: "dept_staff" }],
    hooks: { deleteUser: () => ({ error: { status: 500, message: "Database error deleting user" } }) } });
  const r = await A.handleDeleteUser(ctx(svc, { userId: "u2" }));
  assert.equal(r.status, 409);
  assert.equal(svc.db.users.some((u) => u.id === "u2"), true);
  assert.equal(svc.calls.some((c) => c.table === "users" && c.ops.some((o) => o.op === "delete")), false);
});

test("delete: a damaged login (profile without sign-in record) is cleaned up", async () => {
  const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", role_key: "Admin" }], auth: [{ id: SA.id, email: "boss@users.shantaz.local" }] });
  const r = await A.handleDeleteUser(ctx(svc, { userId: "u2" }));
  assert.equal(r.status, 200);
  assert.equal(svc.db.users.some((u) => u.id === "u2"), false);
});

test("delete: never yourself, never a Super Admin, already-deleted = 404 user_missing", async () => {
  const svc = fakeService({ users: [SA, { id: "sa-2", username: "boss2", role_key: "super_admin" }] });
  assert.equal((await A.handleDeleteUser(ctx(svc, { userId: SA.id }))).status, 403);
  assert.equal((await A.handleDeleteUser(ctx(svc, { userId: "sa-2" }))).status, 403);
  const g = await A.handleDeleteUser(ctx(svc, { userId: "gone" }));
  assert.equal(g.status, 404);
  assert.equal(g.body.code, "user_missing");
});

// ── Watcher (PR #507): "nothing may disappear" covers every record that names a login ──
test("delete: refused when the login is named on ANY factory record (SET NULL links too), nothing changes", async () => {
  for (const [table] of A.HISTORY_LINKS) {
    const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", role_key: "Production" }] });
    const orig = svc.from.bind(svc);
    svc.from = (t) => { const b = orig(t); if (t === table) { const then = b.then; b.then = (ok, err) => then((r) => ok({ ...r, data: null, count: 2, error: null }), err); } return b; };
    const out = await A.handleDeleteUser(ctx(svc, { userId: "u2" }));
    assert.equal(out.status, 409, table);
    assert.equal(out.body.code, "has_history", table);
    assert.equal(authCalls(svc, "deleteUser").length, 0, table);
    assert.ok(svc.db.users.some((u) => u.id === "u2"), table);
  }
});

test("delete: a history check that errors fails closed (nothing deleted); a missing table is skipped", async () => {
  const mk = (err) => {
    const svc = fakeService({ users: [SA, { id: "u2", username: "sonu", role_key: "Production" }] });
    const orig = svc.from.bind(svc);
    svc.from = (t) => { const b = orig(t); if (t === "inward_log") { const then = b.then; b.then = (ok, e) => then(() => ok({ data: null, error: err }), e); } return b; };
    return svc;
  };
  const bad = mk({ code: "57014", message: "canceling statement due to statement timeout" });
  const out = await A.handleDeleteUser(ctx(bad, { userId: "u2" }));
  assert.equal(out.status, 500);
  assert.equal(out.body.code, "history_lookup");
  assert.equal(authCalls(bad, "deleteUser").length, 0);
  const old = mk({ code: "42P01", message: 'relation "public.inward_log" does not exist' });
  assert.equal((await A.handleDeleteUser(ctx(old, { userId: "u2" }))).status, 200);
});

test("create: an orphan sign-in record still named on factory records is not removed", async () => {
  const svc = fakeService({ users: [SA], auth: [{ id: "sa-1", email: "boss@users.shantaz.local" }, { id: "old-9", email: "ravi@users.shantaz.local" }] });
  const orig = svc.from.bind(svc);
  svc.from = (t) => { const b = orig(t); if (t === "checklist_responses") { const then = b.then; b.then = (ok, err) => then((r) => ok({ ...r, count: 1 }), err); } return b; };
  const out = await A.handleCreateUser(ctx(svc, { username: "ravi", password: "secret1", roleKey: "Admin" }));
  assert.equal(out.status, 409);
  assert.equal(out.body.code, "orphan_has_history");
  assert.equal(authCalls(svc, "deleteUser").length, 0);
});

// feat/roles-organize (2026-12-15): a login created with Status = Disabled used to get a
// working sign-in record (only a later Disable banned it), so the person could still sign
// in to Supabase Auth. Now it is created banned; an Active login is created without a ban,
// and the password never appears in the audit row.
test("create: a login created as Disabled is banned from signing in; an Active one is not; no password in the audit", async () => {
  const svc = fakeService({ users: [SA] });
  const r = await A.handleCreateUser(ctx(svc, { username: "offnow", password: "secret1", roleKey: "Admin", status: "disabled" }));
  assert.equal(r.status, 200);
  assert.equal(r.body.user.status, "disabled");
  const call = authCalls(svc, "createUser")[0];
  assert.equal(call.attrs.ban_duration, A.BAN_FOREVER, "disabled at create = banned at create");
  assert.equal(svc.authUsers.find((u) => u.email === "offnow@users.shantaz.local").ban_duration, A.BAN_FOREVER);

  const svc2 = fakeService({ users: [SA] });
  const r2 = await A.handleCreateUser(ctx(svc2, { username: "onnow", password: "secret1", roleKey: "Admin" }));
  assert.equal(r2.status, 200);
  assert.equal(authCalls(svc2, "createUser")[0].attrs.ban_duration, undefined, "active login is not banned");
  for (const s of [svc, svc2]) assert.ok(!JSON.stringify(s.db.audit).includes("secret1"), "password never in the audit log");

  // Enable later lifts the ban before the row turns active (unchanged path).
  const id = r.body.userId;
  const e = await A.handleSetStatus(ctx(svc, { userId: id, status: "active" }));
  assert.equal(e.status, 200);
  assert.equal(svc.authUsers.find((u) => u.id === id).ban_duration, "none");
});

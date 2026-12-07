// 2026-12-07 — harden/whatsapp-api-auth: the browser-called /api/whatsapp-*
// relays must refuse anyone without a signed-in, ACTIVE ERP session, and the
// client must send the Supabase access token. Mock-based (needs
// --experimental-test-module-mocks; scripts/run-tests.mjs adds it).
// No real keys or tokens: every value below is a fake stub.
import { test, mock } from "node:test";
import assert from "node:assert/strict";

let ENABLED = true;
let SESSION = null;
mock.module(new URL("../src/config/env.js", import.meta.url).href, {
  namedExports: {
    isSupabaseEnabled: () => ENABLED, IS_PROD: false, SUPABASE_URL: "https://stub.supabase.co",
    SUPABASE_ANON_KEY: "stub-anon", USE_SUPABASE: true, ALLOW_DEMO: false, APP_NAME: "test", APP_ENV: "test",
  },
});
mock.module(new URL("../src/supabase/client.js", import.meta.url).href, {
  namedExports: {
    getSupabase: () => ({ auth: { getSession: async () => ({ data: { session: SESSION } }) } }),
    probeSupabase: async () => ({ ok: true }),
  },
});

const { callWhatsAppFn } = await import("../src/stores/adminApi.js");
const { requireActiveUser } = await import("../api/_requireUser.js");

const GATED = ["whatsapp-agent", "whatsapp-chats", "whatsapp-media", "whatsapp-messages", "whatsapp-send", "whatsapp-templates"];
const handlers = Object.fromEntries(await Promise.all(GATED.map(async (n) => [n, (await import(`../api/${n}.js`)).default])));

function fakeRes() {
  const r = { code: 0, body: undefined };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  r.end = () => r;
  return r;
}
const ENV = { SUPABASE_URL: "https://stub.supabase.co", SUPABASE_ANON_KEY: "stub-anon" };

// Fake Supabase: token "good" = active user u1, "off" = disabled user u2, else rejected.
function fakeSupabase(calls = []) {
  return async (url, init) => {
    calls.push({ url, auth: init?.headers?.Authorization });
    const tok = String(init?.headers?.Authorization || "").replace(/^Bearer /, "");
    if (url.endsWith("/auth/v1/user")) {
      if (tok === "good") return new Response(JSON.stringify({ id: "u1" }), { status: 200 });
      if (tok === "off")  return new Response(JSON.stringify({ id: "u2" }), { status: 200 });
      return new Response("{}", { status: 401 });
    }
    if (url.includes("/rest/v1/users")) {
      const status = url.includes("u1") ? "active" : "disabled";
      return new Response(JSON.stringify([{ status }]), { status: 200 });
    }
    return new Response("{}", { status: 404 });
  };
}

for (const name of GATED) {
  test(`${name}: an unsigned request gets 401 and never reaches upstream`, async () => {
    const calls = [];
    const orig = globalThis.fetch;
    globalThis.fetch = async (...a) => { calls.push(a[0]); return new Response("{}"); };
    try {
      const res = fakeRes();
      await handlers[name]({ method: "POST", headers: {}, body: { to: "919999999999", apiKey: "x", pluginId: "p", geminiKey: "g", chatId: "c", mediaId: "m" } }, res);
      assert.equal(res.code, 401);
      assert.match(res.body.error, /Sign in required/);
      assert.equal(calls.length, 0, "no upstream call without a sign-in");
    } finally { globalThis.fetch = orig; }
  });
}

test("webhook stays open to Chakra (own HMAC check, no user JWT)", async () => {
  const wh = await import("../api/whatsapp-webhook.js");
  const res = fakeRes();
  await wh.default({ method: "GET", headers: {} }, res);
  assert.equal(res.code, 200);
});

test("requireActiveUser: bad token 401, disabled user 403, active user passes", async () => {
  let res = fakeRes();
  assert.equal(await requireActiveUser({ headers: { authorization: "Bearer nope" } }, res, { fetchImpl: fakeSupabase(), env: ENV }), null);
  assert.equal(res.code, 401);

  res = fakeRes();
  assert.equal(await requireActiveUser({ headers: { authorization: "Bearer off" } }, res, { fetchImpl: fakeSupabase(), env: ENV }), null);
  assert.equal(res.code, 403);

  res = fakeRes();
  const calls = [];
  const u = await requireActiveUser({ headers: { authorization: "Bearer good" } }, res, { fetchImpl: fakeSupabase(calls), env: ENV });
  assert.deepEqual(u, { id: "u1", email: null });
  assert.equal(res.code, 0, "no response sent for an allowed caller");
  assert.ok(calls.every((c) => c.auth === "Bearer good"), "profile is read with the caller's own token (RLS), not a service key");
});

test("requireActiveUser: malformed header 401; missing server env fails closed (500)", async () => {
  let res = fakeRes();
  await requireActiveUser({ headers: { authorization: "Basic abc" } }, res, { fetchImpl: fakeSupabase(), env: ENV });
  assert.equal(res.code, 401);
  res = fakeRes();
  await requireActiveUser({ headers: { authorization: "Bearer good" } }, res, { fetchImpl: fakeSupabase(), env: {} });
  assert.equal(res.code, 500);
});

test("a signed-in active user reaches the handler (send → normal 400 for a missing 'to')", async () => {
  const orig = globalThis.fetch; const saved = { ...process.env };
  Object.assign(process.env, ENV);
  globalThis.fetch = fakeSupabase();
  try {
    const res = fakeRes();
    await handlers["whatsapp-send"]({ method: "POST", headers: { authorization: "Bearer good" }, body: {} }, res);
    assert.equal(res.code, 400);
    assert.match(res.body.error, /Missing 'to'/);
  } finally {
    globalThis.fetch = orig;
    for (const k of Object.keys(ENV)) if (!(k in saved)) delete process.env[k]; else process.env[k] = saved[k];
  }
});

test("client: callWhatsAppFn sends Authorization: Bearer <access_token>", async () => {
  ENABLED = true; SESSION = { access_token: "stub-access-token" };
  const orig = globalThis.fetch; let seen;
  globalThis.fetch = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ ok: 1 }), { status: 200 }); };
  try {
    const r = await callWhatsAppFn("whatsapp-chats", { apiKey: "x" });
    assert.equal(r.success, true);
    assert.equal(seen.url, "/api/whatsapp-chats");
    assert.equal(seen.init.headers.Authorization, "Bearer stub-access-token");
  } finally { globalThis.fetch = orig; }
});

test("client: no session → no request, clear sign-in message", async () => {
  ENABLED = true; SESSION = null;
  const orig = globalThis.fetch; let n = 0;
  globalThis.fetch = async () => { n++; return new Response("{}"); };
  try {
    const r = await callWhatsAppFn("whatsapp-send", { to: "1" });
    assert.equal(r.success, false); assert.equal(n, 0); assert.match(r.error, /Sign in/);
  } finally { globalThis.fetch = orig; }
});

test("client: offline/localStorage mode skips the call (no request made)", async () => {
  ENABLED = false; SESSION = { access_token: "stub-access-token" };
  const orig = globalThis.fetch; let n = 0;
  globalThis.fetch = async () => { n++; return new Response("{}"); };
  try {
    const r = await callWhatsAppFn("whatsapp-send", { to: "1" });
    assert.equal(r.success, false); assert.equal(r.skipped, true); assert.equal(n, 0);
  } finally { globalThis.fetch = orig; ENABLED = true; }
});

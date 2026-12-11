// Security 2026-12-11 (OWASP 16-owasp #3, #4): every Vercel /api/whatsapp-* relay must
// refuse a caller without a valid, active Supabase session, and whatsapp-media must not
// fetch arbitrary URLs (SSRF). These tests fail on the old, unauthenticated handlers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { requireUser, bearerToken, isAllowedMediaUrl, allowedMediaHosts } from "../api/_auth.js";

const ROUTES = ["send", "chats", "messages", "templates", "agent", "media"];

function mockRes() {
  return {
    statusCode: 200, body: undefined,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
    end() { return this; },
  };
}

for (const r of ROUTES) {
  test(`api/whatsapp-${r}: POST without a token -> 401, and no upstream call`, async () => {
    const { default: handler } = await import(`../api/whatsapp-${r}.js`);
    const realFetch = globalThis.fetch;
    let fetched = 0;
    globalThis.fetch = async () => { fetched++; return new Response("{}", { status: 200 }); };
    try {
      const res = mockRes();
      await handler({ method: "POST", headers: {}, body: { apiKey: "k", pluginId: "p", to: "919999999999", message: "hi",
        chatId: "c", url: "http://169.254.169.254/latest/meta-data/", mediaId: "m", action: "list", question: "q" } }, res);
      assert.equal(res.statusCode, 401, `whatsapp-${r} answered ${res.statusCode} without a token`);
      assert.equal(fetched, 0, `whatsapp-${r} called out before checking the user`);
    } finally { globalThis.fetch = realFetch; }
  });
}

test("every relay calls requireUser right after the method check; the webhook is unchanged", () => {
  for (const r of ROUTES) {
    const s = readFileSync(new URL(`../api/whatsapp-${r}.js`, import.meta.url), "utf8");
    assert.match(s, /if \(!\(await requireUser\(req, res\)\)\) return;/, r);
  }
  const hook = readFileSync(new URL("../api/whatsapp-webhook.js", import.meta.url), "utf8");
  assert.doesNotMatch(hook, /requireUser/, "the Chakra webhook has no user token; it must not be gated here");
});

test("bearerToken parses only a Bearer header", () => {
  assert.equal(bearerToken({ headers: { authorization: "Bearer abc.def" } }), "abc.def");
  assert.equal(bearerToken({ headers: { authorization: "Basic abc" } }), "");
  assert.equal(bearerToken({ headers: {} }), "");
});

function fakeClient({ user = { id: "u1" }, userErr = null, active = true, rpcErr = null } = {}) {
  const calls = { args: null };
  const make = (...args) => {
    calls.args = args;
    return {
      auth: { getUser: async () => ({ data: { user }, error: userErr }) },
      rpc: async (n) => { calls.rpc = n; return { data: active, error: rpcErr }; },
    };
  };
  return { make, calls };
}

test("requireUser: verifies the token with the env URL + anon key, then is_active_user", async () => {
  const saved = { ...process.env };
  process.env.SUPABASE_URL = "https://proj.supabase.co"; process.env.SUPABASE_ANON_KEY = "anon";
  try {
    const ok = fakeClient();
    const res = mockRes();
    assert.equal(await requireUser({ headers: { authorization: "Bearer t" } }, res, { createClient: ok.make }), true);
    assert.equal(ok.calls.args[0], "https://proj.supabase.co");
    assert.equal(ok.calls.args[1], "anon");
    assert.equal(ok.calls.rpc, "is_active_user");

    const forged = mockRes();
    assert.equal(await requireUser({ headers: { authorization: "Bearer t" } }, forged,
      { createClient: fakeClient({ user: null, userErr: { message: "bad jwt" } }).make }), false);
    assert.equal(forged.statusCode, 401);

    const disabled = mockRes();
    assert.equal(await requireUser({ headers: { authorization: "Bearer t" } }, disabled,
      { createClient: fakeClient({ active: false }).make }), false);
    assert.equal(disabled.statusCode, 403);
  } finally { process.env = saved; }
});

test("requireUser fails closed when the server env is missing", async () => {
  const saved = { ...process.env };
  for (const k of ["SUPABASE_URL", "VITE_SUPABASE_URL", "SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"]) delete process.env[k];
  try {
    const res = mockRes();
    assert.equal(await requireUser({ headers: { authorization: "Bearer t" } }, res, { createClient: fakeClient().make }), false);
    assert.equal(res.statusCode, 500);
  } finally { process.env = saved; }
});

test("whatsapp-media: only https on the provider host (no SSRF to internal or other hosts)", () => {
  const hosts = allowedMediaHosts({});
  assert.ok(isAllowedMediaUrl("https://api.chakrahq.com/v2/whatsapp/v21.0/media/1/show", hosts));
  assert.ok(isAllowedMediaUrl("https://files.chakrahq.com/a.jpg", hosts));
  for (const bad of ["http://api.chakrahq.com/x", "https://169.254.169.254/latest", "http://localhost:3000/",
    "https://evilchakrahq.com/x", "https://chakrahq.com.evil.io/x", "https://user:pw@api.chakrahq.com/x",
    "https://api.chakrahq.com:8443/x", "file:///etc/passwd", "not a url", ""]) {
    assert.equal(isAllowedMediaUrl(bad, hosts), false, bad);
  }
  assert.ok(isAllowedMediaUrl("https://cdn.example.net/a.jpg", allowedMediaHosts({ WA_MEDIA_HOSTS: "cdn.example.net" })));
});

test("client: callWhatsAppFn sends the signed-in user's access token", () => {
  const s = readFileSync(new URL("../src/stores/adminApi.js", import.meta.url), "utf8");
  assert.match(s, /auth\.getSession\(\)/);
  assert.match(s, /Authorization: `Bearer \$\{token\}`/);
  assert.match(s, /headers: \{ "Content-Type": "application\/json", \.\.\.authHeaders \}/);
});

// SEC-001: the WhatsApp webhook warns in the server log when CHAKRA_WEBHOOK_SECRET is
// unset, and changes nothing when it is set. signatureValid() keeps its behaviour.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { warnIfNoWebhookSecret, NO_WEBHOOK_SECRET_WARNING, signatureValid } from "../api/whatsapp-webhook.js";

const fakeLog = () => { const calls = []; return { calls, warn: (...a) => calls.push(a.join(" ")) }; };

test("secret unset: a clear console.warn names CHAKRA_WEBHOOK_SECRET (SEC-001)", () => {
  for (const unset of ["", undefined, null]) {
    const log = fakeLog();
    assert.equal(warnIfNoWebhookSecret(unset, log), true);
    assert.equal(log.calls.length, 1);
    assert.match(log.calls[0], /CHAKRA_WEBHOOK_SECRET is not set/);
    assert.equal(log.calls[0], NO_WEBHOOK_SECRET_WARNING);
  }
});

test("secret set: no warning and no change (SEC-001)", () => {
  const log = fakeLog();
  assert.equal(warnIfNoWebhookSecret("s3cret-for-test", log), false);
  assert.equal(log.calls.length, 0);
});

test("signatureValid behaviour is unchanged by the warning (SEC-001)", () => {
  const raw = Buffer.from('{"event":"message"}');
  const good = crypto.createHmac("sha256", "k").update(raw).digest("hex");
  assert.equal(signatureValid(raw, good, "k"), true);
  assert.equal(signatureValid(raw, `sha256=${good}`, "k"), true);
  assert.equal(signatureValid(raw, "bad", "k"), false);
  assert.equal(signatureValid(raw, undefined, "k"), false);
  assert.equal(signatureValid(raw, undefined, ""), true, "unset secret still lets the call through (not changed here)");
});

test("the handler calls the warning right where it reads the secret (SEC-001)", () => {
  const src = readFileSync(new URL("../api/whatsapp-webhook.js", import.meta.url), "utf8");
  assert.match(src, /const secret = process\.env\.CHAKRA_WEBHOOK_SECRET \|\| "";\n\s*warnIfNoWebhookSecret\(secret\);/);
});

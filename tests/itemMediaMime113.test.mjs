// SEC-005 — migration 113: the public item-media bucket only accepts the file types the app
// uploads. Pins the allow-list against the app's real upload code so the two cannot drift:
// every type an upload input offers must be allowed (no change for valid uploads), and types
// that can carry script on a public URL (svg, html, js) must not be.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { MEDIA_BUCKET, MAX_UPLOAD_BYTES } from "../src/utils/storage.js";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MIG = read("supabase/migrations/113_item_media_mime_allowlist.sql");
const RB = read("supabase/migrations/113_item_media_mime_allowlist_rollback.sql");
const code = MIG.replace(/--.*$/gm, "");
const list = [...code.match(/allowed_mime_types = ARRAY\[([\s\S]*?)\]::text\[\]/)[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);

test("113 updates only the item-media bucket row", () => {
  assert.equal(MEDIA_BUCKET, "item-media");
  assert.match(code, /UPDATE storage\.buckets\s+SET allowed_mime_types = ARRAY\[/);
  assert.match(code, /WHERE id = 'item-media';/);
  assert.equal((code.match(/UPDATE storage\.buckets/g) || []).length, 1);
  assert.doesNotMatch(code, /\b(POLICY|DELETE FROM|storage\.objects|public\s*=|ALTER TABLE|GRANT|REVOKE)\b/i, "no policy, object or public-flag change");
});

test("allow-list: the 13 listed image / video / pdf types, no wildcard, no svg / html / js", () => {
  assert.deepEqual(list, ["image/jpeg", "image/png", "image/webp", "image/gif", "image/heic", "image/heif", "image/avif",
    "image/bmp", "image/tiff", "video/mp4", "video/quicktime", "video/webm", "application/pdf"]);
  for (const bad of ["image/svg+xml", "text/html", "application/javascript", "text/javascript", "application/octet-stream"]) {
    assert.ok(!list.includes(bad), `${bad} must be refused`);
  }
  assert.ok(list.every((t) => !t.includes("*")), "explicit types only (image/* would let svg through)");
});

test("every type an item-media upload input offers today is still allowed (no change for valid uploads)", () => {
  const item = read("src/modules/item-master/AddItemModal.jsx");
  const bom = read("src/modules/bom/BomFields.jsx");
  assert.match(item, /accept="image\/\*" className="hidden" onChange=\{onPickPhoto\}/);
  assert.match(item, /accept="image\/\*,application\/pdf" className="hidden" onChange=\{onPickDesign\}/);
  assert.match(bom, /accept="image\/png,image\/jpeg"/);
  for (const t of ["image/png", "image/jpeg", "application/pdf"]) assert.ok(list.includes(t), `${t} (offered by an upload input)`);
  for (const t of ["image/webp", "image/gif", "image/heic"]) assert.ok(list.includes(t), `${t} (common phone / web photo)`);
});

test("file_size_limit = 25 MB = the app's MAX_UPLOAD_BYTES", () => {
  assert.equal(MAX_UPLOAD_BYTES, 25 * 1024 * 1024);
  assert.match(code, /file_size_limit = 26214400/);
  assert.equal(26214400, MAX_UPLOAD_BYTES);
});

test("rollback (documentation only) puts allowed_mime_types back to NULL for item-media only", () => {
  assert.match(RB, /DOCUMENTATION ONLY, never applied by us/);
  assert.deepEqual(RB.replace(/^--.*$/gm, "").match(/\b(UPDATE|DROP|CREATE|ALTER|DELETE)\b[^;]*;/g),
    ["UPDATE storage.buckets SET allowed_mime_types = NULL WHERE id = 'item-media';"]);
});

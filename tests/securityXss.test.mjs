// Security 2026-12-11 (OWASP 16-owasp #1, #2): stored XSS through user-entered URLs and
// names in the PO print window and the Item detail links. Each test fails on the old code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { safeUrl, safeImageSrc, safeMediaHref } from "../src/utils/safeUrl.js";
import { buildPOHtml, esc } from "../src/utils/poTemplate.js";
import { readSrc } from "./helpers/source.mjs";

const line = (o = {}) => ({ code: "BRG-1", name: "Bearing", unit: "Nos", qty: 2, rate: 5, amount: 10, ...o });

test("esc escapes & < > \" ' for text and attributes", () => {
  assert.equal(esc(`a&b<c>"d'e`), "a&amp;b&lt;c&gt;&quot;d&#39;e");
  assert.equal(esc(null), "");
});

test("safeUrl allows only absolute http(s) URLs", () => {
  assert.equal(safeUrl("https://x.supabase.co/a.pdf"), "https://x.supabase.co/a.pdf");
  assert.equal(safeUrl("  http://example.com/x  "), "http://example.com/x");
  for (const bad of ["javascript:alert(1)", "JaVaScRiPt:alert(1)", " javascript:alert(1)", "java\tscript:alert(1)",
    "java\nscript:alert(1)", "data:text/html,<script>alert(1)</script>", "data:image/png;base64,AAAA",
    "vbscript:msgbox(1)", "file:///etc/passwd", "/relative/path", "//evil.com/x", "", null, undefined, 42, {}]) {
    assert.equal(safeUrl(bad), "", `must refuse ${JSON.stringify(bad)}`);
  }
});

test("safeImageSrc adds inline data:image only (never data:text/html or javascript:)", () => {
  assert.equal(safeImageSrc("data:image/png;base64,iVBO"), "data:image/png;base64,iVBO");
  assert.equal(safeImageSrc("data:image/svg+xml;charset=utf-8,%3Csvg%3E"), "data:image/svg+xml;charset=utf-8,%3Csvg%3E");
  assert.equal(safeImageSrc("https://cdn.example.com/a.png"), "https://cdn.example.com/a.png");
  assert.equal(safeImageSrc("data:text/html;base64,PHNjcmlwdD4="), "");
  assert.equal(safeImageSrc("javascript:alert(1)"), "");
});

test("safeMediaHref: http(s) or raster data:image only (offline photo/drawing links keep working)", () => {
  assert.equal(safeMediaHref("data:image/png;base64,iVBO"), "data:image/png;base64,iVBO");
  assert.equal(safeMediaHref("https://x.co/a.pdf"), "https://x.co/a.pdf");
  for (const bad of ["data:image/svg+xml,<svg onload=alert(1)>", "data:text/html,<script>", "javascript:alert(1)", "data:application/pdf;base64,AA"]) {
    assert.equal(safeMediaHref(bad), "", bad);
  }
});

test("PO print: a quote in a design URL or design name cannot break out of the attribute", () => {
  const html = buildPOHtml({ id: "PO-X", lineItems: [line({
    attachDesign: true,
    designFile: 'https://x.co/a.png?" onerror="alert(1)',
    designName: 'n" onerror="alert(2)',
  })] }, {}, {}, { preview: true });
  assert.doesNotMatch(html, /"\s*onerror=/i, "attribute break-out reached the PO HTML");
  assert.ok(html.includes("&quot; onerror=&quot;"));
});

test("PO print: javascript: and data:text/html design links are never rendered as links", () => {
  for (const designFile of ["javascript:alert(document.cookie)", "data:text/html,<script>alert(1)</script>", "javascript:alert(1)//x.pdf"]) {
    const html = buildPOHtml({ id: "PO-X", lineItems: [line({ attachDesign: true, designFile, designName: "d" })] }, {}, {}, { preview: true });
    assert.doesNotMatch(html, /href="(?:javascript|data):/i, designFile);
    assert.doesNotMatch(html, /src="(?:javascript|data:text)/i, designFile);
    assert.doesNotMatch(html, /<script>alert/i, designFile);
    assert.match(html, /Link not available/);
  }
});

test("PO print: company logo / signature only accept http(s) or data:image, escaped", () => {
  const bad = buildPOHtml({ id: "PO-X", lineItems: [line()] }, {}, { name: "Co", logo: 'x" onerror="alert(1)', signature: "javascript:alert(1)" }, { preview: true });
  assert.doesNotMatch(bad, /onerror=/);
  assert.doesNotMatch(bad, /javascript:/);
  const good = buildPOHtml({ id: "PO-X", lineItems: [line()] }, {}, { name: "Co", logo: "data:image/png;base64,AAA=", signature: "https://x.co/s.png" }, { preview: true });
  assert.ok(good.includes('<img src="data:image/png;base64,AAA="'));
  assert.ok(good.includes('<img src="https://x.co/s.png"'));
});

test("PO print: a safe https design PDF is still linked", () => {
  const url = "https://x.supabase.co/storage/v1/object/public/item-media/designs/a.pdf";
  const html = buildPOHtml({ id: "PO-X", lineItems: [line({ attachDesign: true, designFile: url, designName: "a.pdf" })] }, {}, {}, { preview: true });
  assert.ok(html.includes(`href="${url}"`));
  assert.match(html, /Open PDF design/);
});

test("Item detail: photo and design links go through safeUrl / safeImageSrc", () => {
  const s = readSrc("src/modules/item-master/ItemDetailModal.jsx");
  assert.doesNotMatch(s, /href=\{item\.(designFile|photo)\}/, "raw user URL used as an href again");
  assert.doesNotMatch(s, /src=\{item\.photo\}/);
  assert.match(s, /href=\{safeMediaHref\(item\.designFile\) \|\| undefined\}/);
  assert.match(s, /href=\{safeMediaHref\(item\.photo\) \|\| undefined\}/);
});

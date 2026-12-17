// Chaukidar 26-28 — never-again guards for the 2026-12-17 data-safety hunt (owner 16:40:
// "ये ऐसी गलती हो ही ना, उतना स्ट्रांग कोडिंग हमारा होना चाहिए").
//
// 26. Every write of a pending_log row from screen code (src/app, src/modules) is a compare-and-set:
//     updatePending / pendingUpdate gets its 3rd argument and deletePending / pendingDelete its 2nd
//     (`{ expectedPendingQty }`), or the store function is handed to casPendingTake
//     (utils/pendingCas.js). A deliberate unconditional write carries `// pending-write-ok: <reason>`
//     on the line above. No screen code writes pending_log / inward_log / outward_log / items rows
//     with a raw Supabase query (`.from("…").insert/update/delete/upsert`) — only the stores do.
// 27. Every inward / outward row insert from screen code (createInward / createOutward /
//     bulkCreateInward) is the `create:` of an idempotentSave, so it is retried by saveWithRetry
//     without ever writing a second row.
// 28. Every User Management write audits in BOTH modes (Supabase and local), through the sanitising
//     writeUserAudit (never a password value); every bulk / import handler holds an in-flight lock.
//
// Each guard has a self-test on a snippet of the OLD code, so it is proven to catch the old bug.
import test from "node:test";
import assert from "node:assert/strict";
import { srcFiles, readSrc } from "./helpers/source.mjs";

// ── tiny brace-aware scanner (skips strings and comments) ─────────────────
function codeMask(src) {
  // Same length as src; string / comment / template-text characters become spaces (newlines kept), so
  // braces inside them never count. `${…}` inside a template literal stays code.
  const out = src.split("");
  const blank = (k) => { if (out[k] !== "\n") out[k] = " "; };
  const stack = [];   // brace depth at each open `${`
  let depth = 0, i = 0;
  const inTemplate = () => { // scan template text from i until ` (end) or ${ (code)
    while (i < src.length) {
      if (src[i] === "\\") { blank(i++); blank(i++); continue; }
      if (src[i] === "`") { blank(i++); return; }
      if (src[i] === "$" && src[i + 1] === "{") { blank(i++); blank(i++); stack.push(depth); return "code"; }
      blank(i++);
    }
  };
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === "/" && n === "/") { while (i < src.length && src[i] !== "\n") blank(i++); continue; }
    if (c === "/" && n === "*") { blank(i++); blank(i++); while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) blank(i++); blank(i++); blank(i++); continue; }
    if (c === '"' || c === "'") { const q = c; blank(i++); while (i < src.length && src[i] !== q && src[i] !== "\n") { if (src[i] === "\\") blank(i++); blank(i++); } blank(i++); continue; }
    if (c === "`") { blank(i++); inTemplate(); continue; }
    if (c === "{") depth++;
    if (c === "}") {
      if (stack.length && stack[stack.length - 1] === depth) { stack.pop(); blank(i++); inTemplate(); continue; }
      depth--;
    }
    i++;
  }
  return out.join("");
}
const matchClose = (m, at, open = "{", close = "}") => {
  let d = 0;
  for (let j = at; j < m.length; j++) { if (m[j] === open) d++; else if (m[j] === close && --d === 0) return j; }
  return -1;
};
// [start, end] of the body `{…}` of `const <name> = (async)? (…) => {`
function fnBody(src, name) {
  const m = codeMask(src);
  const re = new RegExp(`const ${name} = (async )?\\([^)]*\\) => \\{`);
  const hit = re.exec(m);
  if (!hit) return null;
  const open = hit.index + hit[0].length - 1;
  return [open, matchClose(m, open)];
}
// Top-level comma count of the call's argument list starting at the "(" index.
function argCount(m, open) {
  const close = matchClose(m, open, "(", ")");
  let depth = 0, n = 0, any = false;
  for (let j = open + 1; j < close; j++) {
    const c = m[j];
    if ("([{".includes(c)) depth++;
    else if (")]}".includes(c)) depth--;
    else if (c === "," && depth === 0) n++;
    if (!/\s/.test(c)) any = true;
  }
  return any ? n + 1 : 0;
}

// ── 26: pending writes are compare-and-set ────────────────────────────────
const PENDING_WRITE = /\b(updatePending|pendingUpdate|deletePending|pendingDelete)\(/g;
function pendingWriteHits(file, src) {
  const m = codeMask(src);
  const lines = src.split("\n");
  const hits = [];
  for (const hit of m.matchAll(PENDING_WRITE)) {
    const before = m.slice(Math.max(0, hit.index - 30), hit.index);
    if (/(function|import|export)\s*[\w\s{,]*$/.test(before) || /\bas\s*$/.test(before)) continue;
    const open = hit.index + hit[0].length - 1;
    const need = /update/i.test(hit[1]) ? 3 : 2;
    if (argCount(m, open) >= need) continue;
    const line = src.slice(0, hit.index).split("\n").length;
    if (/pending-write-ok:/.test(lines[line - 2] || "") || /pending-write-ok:/.test(lines[line - 1] || "")) continue;
    hits.push(`${file}:${line}: ${lines[line - 1].trim().slice(0, 140)}`);
  }
  return hits;
}
const RAW_TABLE_WRITE = /\.from\(\s*["'`](pending_log|inward_log|outward_log|items)["'`]\s*\)\s*\.(insert|update|delete|upsert)\(/;
const screenFiles = () => [...srcFiles("src/app"), ...srcFiles("src/modules")].filter((f) => /\.(js|jsx)$/.test(f));

test("chaukidar 26 self-test: the old PO receive blind write is caught, the CAS forms pass", () => {
  const old = `const r = rem > 0\n  ? await settle(pendingUpdate(p.id, { pendingQty: rem, issueQty: (p.issueQty || 0) + can }))\n  : await settle(pendingDelete(p.id));`;
  assert.equal(pendingWriteHits("old.js", old).length, 2);
  const ok = `await settle(pendingUpdate(p.id, { pendingQty: rem }, cas));\nawait settle(pendingDelete(p.id, { expectedPendingQty: 3 }));\ncasPendingTake(p, can, { update: pendingUpdate, del: pendingDelete });\n// pending-write-ok: machine removed\npendingDelete(p.id).then(() => {});`;
  assert.deepEqual(pendingWriteHits("ok.js", ok), []);
  assert.ok(RAW_TABLE_WRITE.test(`await c.from("pending_log").update({ pending_qty: 0 }).eq("id", id);`), "a raw screen-code table write is caught");
});

test("chaukidar 26: every pending_log write in screen code is compare-and-set; no raw table writes", () => {
  const bad = [];
  for (const f of screenFiles()) {
    const src = readSrc(f);
    bad.push(...pendingWriteHits(f, src));
    // Original text (the mask blanks the table-name string); comment lines skipped.
    src.split("\n").forEach((line, i) => { if (!/^\s*(\/\/|\*|\/\*)/.test(line) && RAW_TABLE_WRITE.test(line)) bad.push(`${f}:${i + 1}: raw ${line.trim().slice(0, 100)} — write through the store`); });
  }
  assert.deepEqual(bad, [], "Pass { expectedPendingQty } (compare-and-set) or use casPendingTake (src/utils/pendingCas.js); a deliberate blind write needs `// pending-write-ok: <reason>` above it:\n" + bad.join("\n"));
});

// ── 27: inward / outward rows are retried + duplicate-safe ────────────────
const ROW_INSERT = /\b(createInward|createOutward|bulkCreateInward)\(/g;
function rowInsertHits(file, src) {
  const m = codeMask(src);
  const hits = [];
  for (const hit of m.matchAll(ROW_INSERT)) {
    const before = m.slice(Math.max(0, hit.index - 40), hit.index);
    if (/(function|import|export)\s*[\w\s{,]*$/.test(before)) continue;
    if (/\bcreate:\s*\(\)\s*=>\s*$/.test(before)) continue;   // idempotentSave({ …, create: () => createX(entry) })
    hits.push(`${file}:${src.slice(0, hit.index).split("\n").length}`);
  }
  return hits;
}
test("chaukidar 27 self-test: the old one-shot manual inward insert is caught", () => {
  assert.equal(rowInsertHits("App.jsx", `if (sb) createInward(entry).then((r) => {});`).length, 1);
  assert.deepEqual(rowInsertHits("h.js", `idempotentSave({ find: () => f(), create: () => createInward(entry) })`), []);
});
test("chaukidar 27: every inward / outward row insert is the create of an idempotentSave", () => {
  const bad = [];
  for (const f of screenFiles()) {
    const src = readSrc(f);
    const hits = rowInsertHits(f, src);
    bad.push(...hits);
    // …and that idempotentSave is retried.
    if (/create:\s*\(\)\s*=>\s*(createInward|createOutward)\(/.test(src) && !/saveWithRetry\(/.test(src)) bad.push(`${f}: idempotentSave without saveWithRetry`);
  }
  assert.deepEqual(bad, [], "Wrap the insert: saveWithRetry(idempotentSave({ find, create: () => createX(entry) })):\n" + bad.join("\n"));
});

// ── 28a: every User Management write audits in both modes ────────────────
const UM = "src/modules/users-roles/UserManagementPage.jsx";
const MUTATIONS = ["saveForm", "deleteUser", "toggleStatus", "resetPassword"];
const WRITE_CALL = /\b(adminCreateUser|adminDeactivateUser|adminDeleteUser|adminResetPassword|updateUserProfile)\(/g;
const AUDIT = /\b(writeUserAudit|appendAuditWithUser)\(/;

// Branches [{start,end}] of every `if (…isSupabaseEnabled()…) {…} else (if (…))? {…}` chain in [a,b].
function supabaseChains(m, a, b) {
  const chains = [];
  const re = /\bif\s*\(/g;
  re.lastIndex = a;
  let hit;
  while ((hit = re.exec(m)) && hit.index < b) {
    const pOpen = hit.index + hit[0].length - 1;
    const pClose = matchClose(m, pOpen, "(", ")");
    if (!/isSupabaseEnabled\(\)/.test(m.slice(pOpen, pClose))) continue;
    if (/\belse\s*$/.test(m.slice(Math.max(a, hit.index - 10), hit.index))) continue;   // part of a chain already taken
    const branches = [];
    let at = pClose + 1;
    for (;;) {
      const bOpen = m.indexOf("{", at);
      const bClose = matchClose(m, bOpen);
      branches.push({ start: bOpen, end: bClose });
      const rest = m.slice(bClose + 1);
      const els = /^\s*else\s*/.exec(rest);
      if (!els) break;
      at = bClose + 1 + els[0].length;
      if (m.startsWith("if", at)) { const o = m.indexOf("(", at); at = matchClose(m, o, "(", ")") + 1; }
    }
    chains.push({ start: hit.index, end: branches[branches.length - 1].end, branches });
    re.lastIndex = branches[branches.length - 1].end;
  }
  return chains;
}
function innermostBlock(m, a, b, pos) {
  let best = [a, b];
  for (let j = a + 1; j < pos; j++) if (m[j] === "{") { const e = matchClose(m, j); if (e > pos && e - j < best[1] - best[0]) best = [j, e]; }
  return best;
}
function umAuditProblems(src) {
  const m = codeMask(src);
  const problems = [];
  for (const name of MUTATIONS) {
    const body = fnBody(src, name);
    if (!body) { problems.push(`${name}: not found in ${UM}`); continue; }
    const [a, b] = body;
    const chains = supabaseChains(m, a, b);
    for (const c of chains) {
      const after = src.slice(c.end, b);
      if (AUDIT.test(after)) continue;
      c.branches.forEach((br, k) => { if (!AUDIT.test(src.slice(br.start, br.end))) problems.push(`${name}: branch ${k + 1} of its isSupabaseEnabled() if/else writes no audit row (and none follows the if/else)`); });
    }
    for (const w of m.slice(a, b).matchAll(WRITE_CALL)) {
      const pos = a + w.index;
      const [s, e] = innermostBlock(m, a, b, pos);
      if (chains.some((c) => c.branches.some((br) => br.start === s))) continue;   // covered by the chain rule
      if (s === a) { if (!AUDIT.test(src.slice(pos, b))) problems.push(`${name}: ${w[1]} writes no audit row after it`); continue; }
      if (!AUDIT.test(src.slice(s, e))) problems.push(`${name}: the block with ${w[1]} writes no audit row (e.g. the Edit window's status / password step)`);
    }
  }
  return problems;
}

test("chaukidar 28 self-test: the OLD toggleStatus (audit only in the local branch) is caught", () => {
  const old = `const toggleStatus = async (user) => {\n  try {\n    if (isSupabaseEnabled()) {\n      const res = await adminDeactivateUser({ userId: user.id, status });\n      if (!res.success) { return false; }\n      refreshUsers();\n    } else {\n      appendAuditWithUser({ type: "user_disabled" });\n    }\n    return true;\n  } finally { x(); }\n};`;
  const p = umAuditProblems(old).filter((x) => x.startsWith("toggleStatus"));
  assert.ok(p.some((x) => /branch 1/.test(x)), p.join("\n"));
  const fixed = old.replace("refreshUsers();\n    } else {\n      appendAuditWithUser({ type: \"user_disabled\" });\n    }", "refreshUsers();\n    }\n    writeUserAudit(userStatusAudit(user));");
  assert.deepEqual(umAuditProblems(fixed).filter((x) => x.startsWith("toggleStatus")), []);
  const oldEdit = `const saveForm = async () => {\n  if (editUser && isSupabaseEnabled()) {\n    if (plan.statusChange) {\n      const res = await adminDeactivateUser({ userId: 1 });\n    }\n    writeUserAudit({});\n  } else { writeUserAudit({}); }\n};`;
  assert.ok(umAuditProblems(oldEdit).some((x) => /saveForm: the block with adminDeactivateUser/.test(x)));
});

test("chaukidar 28: every User Management write audits in both modes, through writeUserAudit, never a password", () => {
  const src = readSrc(UM);
  assert.deepEqual(umAuditProblems(src), []);
  const m = codeMask(src);
  // Only writeUserAudit (sanitising) calls appendAuditWithUser.
  const direct = [...m.matchAll(/appendAuditWithUser\(/g)].map((x) => src.slice(0, x.index).split("\n").length);
  assert.equal(direct.length, 1, `appendAuditWithUser must be called only inside writeUserAudit (lines ${direct.join(", ")})`);
  assert.match(src, /const writeUserAudit = \(entry\) => appendAuditWithUser\(sanitizeUserAudit\(entry\)\);/);
  // No audit call hands over a typed password.
  for (const x of m.matchAll(/writeUserAudit\(/g)) {
    const open = x.index + x[0].length - 1;
    const args = src.slice(open, matchClose(m, open, "(", ")") + 1);
    assert.doesNotMatch(args, /(?<!!!)form\.password|resetPw\.pw|resetPw\.confirm|newPassword/, `audit row with a password value: ${args.slice(0, 120)}`);
  }
});

// ── 28b: every bulk / import handler is locked ────────────────────────────
test("chaukidar 28: every bulk / import write handler holds an in-flight lock", () => {
  const bad = [];
  const files = ["src/app/App.jsx", ...srcFiles("src/modules").filter((f) => f.endsWith("/handlers.js"))];
  let seen = 0;
  for (const f of files) {
    for (const line of readSrc(f).split("\n")) {
      const d = /^\s*const (handle(?:Bulk\w+|\w*Import\w*))\s*=(.*)$/.exec(line);
      if (!d) continue;
      seen++;
      if (!/=>\s*(locked|\w+\.run)\(/.test(d[2])) bad.push(`${f}: ${d[1]} — define it as (rows) => locked("<key>", () => body(rows))`);
    }
  }
  assert.ok(seen >= 2, "handleBulkAddVendors / handleBulkAddItems not found");
  assert.deepEqual(bad, [], bad.join("\n"));
});

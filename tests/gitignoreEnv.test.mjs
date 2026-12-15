// SEC-010: every .env variant is git-ignored; only the placeholder .env.example stays tracked.
import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

const cwd = new URL("..", import.meta.url).pathname;
const isGit = (() => {
  try { execFileSync("git", ["rev-parse", "--git-dir"], { cwd, stdio: "ignore" }); return true; } catch { return false; }
})();
// `git check-ignore --no-index` exits 0 when the path is ignored, 1 when it is not.
const ignored = (p) => {
  try { execFileSync("git", ["check-ignore", "-q", "--no-index", p], { cwd, stdio: "ignore" }); return true; } catch (e) {
    if (e.status === 1) return false;
    throw e;
  }
};

const SECRET_VARIANTS = [
  ".env", ".env.local", ".env.production", ".env.development", ".env.staging",
  ".env.trial", ".env.live", ".env.test", ".env.development.local", ".env.backup",
];

test("every .env variant is git-ignored (SEC-010)", { skip: !isGit && "not a git checkout" }, () => {
  for (const p of SECRET_VARIANTS) assert.ok(ignored(p), `${p} must be ignored by .gitignore`);
});

test(".env.example stays tracked and not ignored (SEC-010)", { skip: !isGit && "not a git checkout" }, () => {
  assert.equal(ignored(".env.example"), false, ".env.example must not be ignored");
  const tracked = execFileSync("git", ["ls-files", ".env.example"], { cwd }).toString().trim();
  assert.equal(tracked, ".env.example");
});

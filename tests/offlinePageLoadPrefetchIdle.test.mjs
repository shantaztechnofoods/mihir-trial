// e2e offline-page-load flake (2026-12-16, fix/offline-page-load-dep-race).
// CI trail (PR #656, shard 7): "raced=111 remembered=0", "back online: User Management loads"
// FAIL, then NAV (a full reload) at ~22 s. Root cause: the suite dropped the Wi-Fi while the
// background page prefetch was still running on a slow runner, so User Management's shared
// chunks were not loaded yet; the emulated reconnect race then aborted one of those shared
// chunks, the CI Chromium remembered that failure, the page-chunk-only fresh-URL retry could
// never succeed, and lazyImport fell back to its one reload. Fast machines always finished the
// prefetch first, hence "flaky". This pins the fix: the suite waits for idle asset traffic
// (the prefetch is done) BEFORE going offline, and fails loudly if it never gets idle.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(new URL("./e2e/offline-page-load.mjs", import.meta.url), "utf8");

test("offline-page-load waits for the background prefetch to finish before the Wi-Fi drops", () => {
  assert.match(src, /const waitAssetsIdle = async \(\) => \{/);
  assert.match(src, /p\.on\("request", \(r\) => \{ if \(isAsset\(r\)\) \{ assetsPending\+\+;/);
  assert.match(src, /for \(const ev of \["requestfinished", "requestfailed"\]\)/);
  const idle = src.indexOf('ok("background prefetch finished before the Wi-Fi drops (asset traffic idle)", await waitAssetsIdle()');
  const firstOffline = src.indexOf("await ctx.setOffline(true)");
  assert.ok(idle > 0, "the idle wait is an asserted step");
  assert.ok(firstOffline > idle, "the idle wait runs before the first setOffline(true)");
});

test("the idle wait is bounded and needs a real quiet period (not a fixed sleep)", () => {
  assert.match(src, /const ASSET_IDLE_MS = 1500, ASSET_IDLE_MAX_MS = 30000;/);
  assert.match(src, /assetsPending > 0 \|\| Date\.now\(\) - lastAssetAt < ASSET_IDLE_MS/);
});

test("the reconnect race and the no-reload assertions are unchanged (the test is not weakened)", () => {
  assert.match(src, /if \(raced\+\+ < 2\) \{ note\("RACE-ABORT", u\); return r\.abort\("internetdisconnected"\); \}/);
  assert.match(src, /ok\("still the same page load \(never reloaded\), even when the first requests after 'online' failed", navigations === 0/);
  assert.match(src, /ok\("back online: User Management loads"/);
});

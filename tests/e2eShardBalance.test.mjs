// 2027-01-02 (owner 12:01, "make our test checks much faster so work reaches me sooner") — the full e2e run is as slow as
// its slowest shard. Measured over the last 12 green main runs: shards took 4.7-14.3 min (median slowest 11.9 min) because
// 24 suites had no CI timing (counted as 30 s; mt-receiver-owns really ~230 s) and the one "alone" suite held a whole shard
// idle. Pinned here (scripts/e2e-pick.py + scripts/e2e-ci.sh + tests/e2e/timings.txt, refreshed by scripts/e2e-timings.py):
//   * every suite that must run alone (e2e-pick.py --alone) is FIRST in its shard, and no shard holds two of them;
//   * e2e-ci.sh runs the alone suites before it starts the parallel ones (no second browser beside them);
//   * by the committed timings, the busiest shard is within 10% of the ideal (total / shards), alone suites counted on
//     every lane — a stale or missing timing table shows up here instead of as a 14-minute shard.
// Every suite still runs exactly once: chaukidar 12 (tests/chaukidar.test.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const run = (...a) => spawnSync("python3", ["scripts/e2e-pick.py", ...a], { cwd: ROOT, encoding: "utf8" });
const lines = (s) => s.split("\n").filter(Boolean);
const N = Number(fs.readFileSync(new URL("../scripts/e2e-pick.py", import.meta.url), "utf8").match(/^FULL_SHARDS = (\d+)/m)[1]);

test("e2e shards: alone suites first, one per shard, and e2e-ci.sh runs them before the others", (t) => {
  const a = run("--alone");
  if (a.error) { t.skip("python3 not available"); return; }
  assert.equal(a.status, 0, a.stderr);
  const alone = lines(a.stdout);
  assert.ok(alone.includes("mt-premium-live") && alone.includes("login-festival"), alone.join(" "));
  const shards = Array.from({ length: N }, (_, i) => lines(run("--shard", String(i + 1), String(N)).stdout));
  for (const s of alone) {
    const k = shards.findIndex((sh) => sh.includes(s));
    assert.ok(k >= 0, `${s} is in no shard`);
    assert.equal(shards[k][0], s, `${s} must be first in shard ${k + 1}: ${shards[k].join(" ")}`);
    assert.equal(shards[k].filter((x) => alone.includes(x)).length, 1, `shard ${k + 1} holds two alone suites`);
  }
  const sh = fs.readFileSync(new URL("../scripts/e2e-ci.sh", import.meta.url), "utf8");
  const first = sh.indexOf('for s in "${SUITES[@]}"; do [[ "$ALONE" == *" $s "* ]] && run_one "$s"; done');
  const par = sh.indexOf("run_one \"$s\" &");
  assert.ok(first > 0 && par > first, "e2e-ci.sh must run the alone suites (in the foreground) before starting the parallel ones");
  assert.match(sh, /\[\[ "\$ALONE" == \*" \$s "\* \]\] && continue/, "the parallel loop must skip the alone suites (they already ran)");
});

test("e2e shards: by the committed timings the busiest shard is within 10% of the ideal", (t) => {
  const a = run("--alone");
  if (a.error) { t.skip("python3 not available"); return; }
  const alone = new Set(lines(a.stdout));
  const perf = new Set(lines(run("--perf").stdout));
  const tm = {};
  for (const l of fs.readFileSync(new URL("./e2e/timings.txt", import.meta.url), "utf8").split("\n")) {
    const p = l.trim().split(/\s+/); if (p.length === 2 && !l.startsWith("#")) tm[p[0]] = Number(p[1]);
  }
  const secs = (s) => tm[s] ?? 30;
  const par = 2;
  let total = 0; const shardT = [];
  for (let k = 1; k <= N; k++) {
    const lanes = new Array(par).fill(0);
    for (const s of lines(run("--shard", String(k), String(N)).stdout)) {
      if (perf.has(s)) continue;
      if (alone.has(s)) { const m = Math.max(...lanes) + secs(s); lanes.fill(m); total += secs(s) * par; continue; }
      const i = lanes.indexOf(Math.min(...lanes)); lanes[i] += secs(s); total += secs(s);
    }
    shardT.push(Math.max(...lanes));
  }
  const ideal = total / (N * par), worst = Math.max(...shardT);
  assert.ok(worst <= ideal * 1.1, `busiest shard ${Math.round(worst)} s vs ideal ${Math.round(ideal)} s: ${shardT.map(Math.round).join(" ")}`);
});

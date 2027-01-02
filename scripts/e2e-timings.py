#!/usr/bin/env python3
"""Refresh tests/e2e/timings.txt (the seconds scripts/e2e-pick.py balances the CI shards by) from real CI runs.

  python3 scripts/e2e-timings.py [--runs N] [--repo owner/name] [--dry-run]

Reads the "e2e shard K/N" job logs of the last N green `ci` push runs on main (default 12) with the `gh` CLI
(`gh api repos/<repo>/actions/jobs/<id>/logs`). scripts/e2e-ci.sh prints one line per suite at the end of a
shard ("<suite> <secs>s  <result>"); this takes the MEDIAN per suite and rewrites timings.txt.
PERF suites (never sharded) and suites with no CI sample yet keep their current value; a suite with no value at
all is left out (e2e-pick.py counts it as 30 s and warns). Read-only on GitHub; it writes only timings.txt.
Added 2027-01-02 (owner 12:01, "make our test checks much faster"): 24 suites had no timing and counted as 30 s
(mt-receiver-owns really takes ~230 s), so the 12 shards ran 4.7-14.3 min instead of ~8.5.
"""
import json
import os
import re
import statistics
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TIMINGS = os.path.join(ROOT, "tests", "e2e", "timings.txt")
LINE = re.compile(r"^\S+Z ([a-z0-9][a-z0-9-]*) +(\d+)s  ")
PERF = {"frame-budget", "inp-guard", "dashboard-3d-phone-4x", "page-speed"}   # = PERF in scripts/e2e-pick.py


def gh(path):
    r = subprocess.run(["gh", "api", path], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f"gh api {path} failed: {r.stderr.strip()}")
    return r.stdout


def main():
    args = sys.argv[1:]
    runs_n = int(args[args.index("--runs") + 1]) if "--runs" in args else 12
    repo = args[args.index("--repo") + 1] if "--repo" in args else "shantaztechnofoods/mihir-trial"
    runs = json.loads(gh(f"repos/{repo}/actions/workflows/ci.yml/runs?branch=main&event=push&status=success&per_page={runs_n}"))["workflow_runs"][:runs_n]
    jobs = []
    for run in runs:
        data = json.loads(gh(f"repos/{repo}/actions/runs/{run['id']}/jobs?per_page=100"))
        jobs += [j["id"] for j in data["jobs"] if j["name"].startswith("e2e shard ") and j["conclusion"] == "success"]
    with ThreadPoolExecutor(8) as ex:
        logs = list(ex.map(lambda j: gh(f"repos/{repo}/actions/jobs/{j}/logs"), jobs))
    samples = {}
    for log in logs:
        for ln in log.splitlines():
            m = LINE.match(ln)
            if m:
                samples.setdefault(m.group(1), []).append(int(m.group(2)))
    old = {}
    for ln in open(TIMINGS):
        p = ln.split()
        if len(p) == 2 and not ln.startswith("#"):
            old[p[0]] = p[1]
    suites = sorted(f[:-4] for f in os.listdir(os.path.dirname(TIMINGS)) if f.endswith(".mjs"))
    out, kept = [], []
    for s in suites:
        if s in samples and s not in PERF:
            out.append(f"{s} {round(statistics.median(samples[s]))}")
        elif s in old:
            out.append(f"{s} {old[s]}")
            kept.append(s)
    header = (f"# seconds per suite on a GitHub CI runner (2 cores, 2 suites at a time): MEDIAN of the last {len(runs)} green main"
              f" `ci` runs ({len(jobs)} shard logs), written by scripts/e2e-timings.py - balances the CI shards"
              " (scripts/e2e-pick.py); a suite missing here counts as 30 s and e2e-pick.py warns. Kept from before (PERF"
              " suites are never sharded, or no CI sample yet): " + (" ".join(kept) or "none"))
    text = header + "\n" + "\n".join(out) + "\n"
    if "--dry-run" in args:
        sys.stdout.write(text)
    else:
        open(TIMINGS, "w").write(text)
        print(f"wrote {TIMINGS}: {len(out)} suites from {len(jobs)} shard logs of {len(runs)} runs", file=sys.stderr)


if __name__ == "__main__":
    main()

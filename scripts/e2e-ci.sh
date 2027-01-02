#!/usr/bin/env bash
# CI: run this shard's share of the browser suites (tests/e2e/*.mjs) against an already built
# local-mode production bundle.   Usage: scripts/e2e-ci.sh <shard 1..N> <N> <dist-dir>
#                                  or: scripts/e2e-ci.sh perf 1 <dist-dir>   (the frame-time / INP suites, PERF in e2e-pick.py)
# Env: E2E_PAR (suites at a time, default 2), E2E_PORT (default 5183), E2E_LOGS (default e2e-logs),
#      E2E_SUITES ("a b c": shard only these suites, from the CI plan job; empty = every suite),
#      E2E_REPORT_ONLY=1: a failing suite prints its result + a ::warning:: annotation and the script exits 0
#      (CI job "e2e perf"; the functional shards never set it, so they stay blocking).
#      EXCEPT the GATED suites below (2026-12-17, owner 16:32 "the ERP must never get slower"): page-speed
#      (median time to first usable screen vs docs/perf/speed-budget.json) fails the script even in
#      report-only mode — it is the one thing the perf job gates on.
set -uo pipefail
cd "$(dirname "$0")/.."
SHARD=${1:?shard}; TOTAL=${2:?total}; DIST=${3:?dist}
PORT=${E2E_PORT:-5183}; PAR=${E2E_PAR:-2}; LOGS=${E2E_LOGS:-e2e-logs}
mkdir -p "$LOGS"
export E2E_BASE="http://localhost:$PORT/"

npx vite preview --outDir "$DIST" --port "$PORT" --strictPort >"$LOGS/preview.log" 2>&1 &
PREVIEW=$!
trap 'kill $PREVIEW 2>/dev/null || true' EXIT
for _ in $(seq 1 60); do curl -s "localhost:$PORT" >/dev/null && break; sleep 0.5; done
curl -s "localhost:$PORT" >/dev/null || { cat "$LOGS/preview.log"; echo "::error::preview server did not start"; exit 1; }

if [ "$SHARD" = perf ]; then
  if [ -n "${E2E_SUITES:-}" ]; then PICK=$(python3 scripts/e2e-pick.py --perf --from "$E2E_SUITES"); else PICK=$(python3 scripts/e2e-pick.py --perf); fi \
    || { echo "::error::cannot pick the perf suites"; exit 1; }
elif [ -n "${E2E_SUITES:-}" ]; then
  PICK=$(python3 scripts/e2e-pick.py --shard "$SHARD" "$TOTAL" --from "$E2E_SUITES") || { echo "::error::cannot shard E2E_SUITES"; exit 1; }
else
  PICK=$(python3 scripts/e2e-pick.py --shard "$SHARD" "$TOTAL") || { echo "::error::cannot shard the suites"; exit 1; }
fi
mapfile -t SUITES < <(printf '%s\n' "$PICK" | grep -v '^$')
[ "${#SUITES[@]}" -gt 0 ] || { echo "::error::shard $SHARD/$TOTAL got no suites"; exit 1; }   # an empty shard must never pass silently
echo "shard $SHARD/$TOTAL: ${#SUITES[@]} suites, $PAR at a time: ${SUITES[*]}"

run_one(){ local s=$1 t0 rc; t0=$(date +%s)
  setsid timeout -k 10 420 node "tests/e2e/$s.mjs" >"$LOGS/$s.log" 2>&1 & local pid=$!
  wait $pid; rc=$?; kill -KILL -- "-$pid" 2>/dev/null
  echo "$rc $(( $(date +%s) - t0 ))" >"$LOGS/$s.rc"; }
SOLO=" frame-budget dashboard-3d-phone-4x inp-guard page-speed "   # frame-time suites run alone, after the others (no second browser on the box)
# 2027-01-02: suites that must never have a second browser beside them (e2e-pick.py --alone: 300 s+ or ALONE, e.g.
# mt-premium-live) run FIRST, one at a time; e2e-pick.py balances the shard as "every lane waits for them".
if [ "$SHARD" != perf ]; then ALONE=" $(python3 scripts/e2e-pick.py --alone | tr '\n' ' ')" || { echo "::error::cannot list the alone suites"; exit 1; }; else ALONE=" "; fi
for s in "${SUITES[@]}"; do [[ "$ALONE" == *" $s "* ]] && run_one "$s"; done
for s in "${SUITES[@]}"; do
  [[ "$SOLO" == *" $s "* ]] && continue
  [[ "$ALONE" == *" $s "* ]] && continue
  while [ "$(jobs -rp | wc -l)" -ge $(( PAR + 1 )) ]; do wait -n 2>/dev/null || true; done   # +1: the preview server
  run_one "$s" &
done
while [ "$(jobs -rp | wc -l)" -gt 1 ]; do wait -n 2>/dev/null || true; done
for s in "${SUITES[@]}"; do [[ "$SOLO" == *" $s "* ]] && run_one "$s"; done

bad=0; RO=${E2E_REPORT_ONLY:-0}
GATED=" page-speed "   # gate even when RO=1 (see the header)
SUM=${GITHUB_STEP_SUMMARY:-/dev/null}
[ "$RO" = 1 ] && printf '### e2e perf (frame-time / INP: report-only; page-speed: GATES the e2e check)\n\n| suite | result | secs |\n|---|---|---|\n' >>"$SUM"
for s in "${SUITES[@]}"; do
  read -r rc secs <"$LOGS/$s.rc" 2>/dev/null || { rc=99; secs=0; }
  printf '%-30s %4ss  %s\n' "$s" "$secs" "$(tail -1 "$LOGS/$s.log" | tr -d '\n')"
  grep -h "^cpu benchmark" "$LOGS/$s.log" 2>/dev/null | sort -u | sed "s/^/  /" || true
  if [ "$RO" = 1 ] && [[ "$GATED" == *" $s "* ]]; then
    # the speed gate: its full report (every page, median, budget, how to fix) is always printed
    echo "::group::$s (GATING, exit $rc)"; grep -vE "^\s*$" "$LOGS/$s.log" | grep -v "^::" | tail -60; echo "::endgroup::"
    grep -h "^::error" "$LOGS/$s.log" || true
    if [ "$rc" = 0 ]; then echo "| $s (gate) | pass | $secs |" >>"$SUM"
    else bad=1; echo "| $s (gate) | **FAILED** (exit $rc) | $secs |" >>"$SUM"; echo "::error title=Speed gate::$s failed (exit $rc): a page got slower than its budget — see the report above"; fi
    continue
  fi
  if [ "$RO" = 1 ]; then
    # every measured line (frame times, p95, INP) is printed, pass or miss
    echo "::group::$s results (exit $rc)"; grep -E "ok |OK|FAIL|p95|INP|ms" "$LOGS/$s.log" | head -80; echo "::endgroup::"
    if [ "$rc" = 0 ]; then echo "| $s | pass | $secs |" >>"$SUM"
    else
      miss=$(grep -m3 "FAIL" "$LOGS/$s.log" | tr '\n' ' ' | cut -c1-600)
      echo "| $s | MISS (exit $rc): ${miss//|//} | $secs |" >>"$SUM"
      echo "::warning title=perf budget missed (report-only)::$s (exit $rc): ${miss:-see the e2e-perf log artifact}"
    fi
    continue
  fi
  if [ "$rc" != 0 ]; then bad=1; echo "::group::FAILED $s (exit $rc)"; grep -E "FAIL|Error|error" "$LOGS/$s.log" | head -40; tail -30 "$LOGS/$s.log"; echo "::endgroup::"; echo "::error::e2e suite $s failed (exit $rc)"; fi
done
exit $bad

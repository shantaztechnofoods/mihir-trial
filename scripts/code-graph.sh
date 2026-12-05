#!/usr/bin/env bash
# Session-start code map for Claude sessions (owner rule 2026-12-05: Claude
# must always know the whole ERP). Installs graphify (pip "graphifyy") if
# missing and rebuilds the code graph OUTSIDE the repo, in ~/erp-map.
# Never fails the session: every step is best-effort.
set -u
OUT="${HOME}/erp-map"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
command -v graphify >/dev/null 2>&1 || pip install -q --break-system-packages graphifyy >/dev/null 2>&1 || exit 0
( cd "$ROOT" && timeout 300 graphify update src >/dev/null 2>&1 \
  && mkdir -p "$OUT" && cp -r src/graphify-out/. "$OUT"/ && rm -rf src/graphify-out ) || true
echo "Code map ready: graphify query \"<question>\" --graph $OUT/graph.json  |  feature map: docs/FEATURE-MAP.md  |  quick grep: scripts/code-map.sh <word>"
exit 0

#!/usr/bin/env bash
# scripts/preflight.sh — run the cheap CI gates locally BEFORE a push (docs/DEVELOPMENT-SPEED-PROTOCOL.md §4,
# owner 2026-12-21 19:10). Catches most `ci` / `health` failures ~15 minutes before CI does.
#
#   bash scripts/preflight.sh              all gates
#   PREFLIGHT_BASE=origin/x bash scripts/preflight.sh   logic lock against another base (default origin/main)
#
# Gates (one PASS/FAIL line each; exit 1 when any FAILS; every gate runs even after a failure):
#   1. npm test
#   2. build with VITE_USE_SUPABASE=false into a /tmp folder (never touches ./dist)
#   3. chunk size budget   node scripts/size-budget.mjs --report <build>.chunks.json
#   4. logic lock          node scripts/logic-lock.mjs --base $PREFLIGHT_BASE
#   5. health              npm run health (imports, wiring, db, env, bundle on the /tmp build)
#   6. FEATURE-MAP §22 numbering: no number used twice
#   7. migration numbering: no two supabase/migrations files share a number (rollback files excluded)
#
# Read-only for the repo: it writes only under /tmp. No browser e2e (CI runs those), no network
# except what `git`/npm already use, no secrets, no deploy. Needs node_modules (run `npm ci` first).
set -u
cd "$(dirname "$0")/.."
BASE="${PREFLIGHT_BASE:-origin/main}"
TMP="$(mktemp -d /tmp/preflight.XXXXXX)"
OUT="$TMP/dist"
FAILS=0
RESULTS=()

gate() {   # gate <name> <command...> — runs the command, logs to $TMP/<name>.log, records PASS/FAIL
  local name="$1"; shift
  local start=$SECONDS
  if "$@" > "$TMP/$name.log" 2>&1; then
    RESULTS+=("PASS  $name ($((SECONDS - start)) s)")
  else
    RESULTS+=("FAIL  $name ($((SECONDS - start)) s) — log: $TMP/$name.log")
    FAILS=$((FAILS + 1))
  fi
}

featuremap_numbers() {
  local dups
  dups="$(awk '/^## 22\./{f=1;next} /^## [0-9]+\./{f=0} f' docs/FEATURE-MAP.md \
          | grep -oE '^[0-9]+[a-z]?\.' | sort | uniq -d)"
  [ -z "$dups" ] || { echo "FEATURE-MAP §22 numbers used twice:"; echo "$dups"; return 1; }
  echo "FEATURE-MAP §22: no duplicate numbers"
}

migration_numbers() {
  local dups
  dups="$(ls supabase/migrations | grep -E '\.sql$' | grep -v '_rollback\.sql$' \
          | grep -oE '^[0-9]+[a-z]?' | sort | uniq -d)"
  [ -z "$dups" ] || { echo "migration numbers used twice:"; for n in $dups; do ls supabase/migrations | grep -E "^${n}_" | grep -v _rollback; done; return 1; }
  echo "migrations: no duplicate numbers"
}

build() { VITE_USE_SUPABASE=false npx vite build --outDir "$OUT" --emptyOutDir; }

echo "preflight: base $BASE · logs in $TMP"
gate "npm-test"          npm test
gate "build"             build
if [ -f "$OUT.chunks.json" ]; then
  gate "size-budget"     node scripts/size-budget.mjs --report "$OUT.chunks.json"
else
  RESULTS+=("FAIL  size-budget — no $OUT.chunks.json (build failed?)"); FAILS=$((FAILS + 1))
fi
gate "logic-lock"        node scripts/logic-lock.mjs --base "$BASE"
gate "health"            env HEALTH_DIST="$OUT" npm run health -- --require-dist
gate "featuremap-22"     featuremap_numbers
gate "migration-numbers" migration_numbers

echo
printf '%s\n' "${RESULTS[@]}"
if [ "$FAILS" -gt 0 ]; then echo "preflight: $FAILS gate(s) FAILED"; exit 1; fi
echo "preflight: all gates PASS"

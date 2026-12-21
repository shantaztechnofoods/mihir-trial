#!/bin/bash
# Rebuild erp_test from the repo migrations. Usage: build.sh [last_migration_number]
set -e
LAST=${1:-060}
# DB name: erp_test unless ERP_TEST_DB is set (lets parallel builders keep their own database).
DB=${ERP_TEST_DB:-erp_test}
MIG=${MIG:-$(cd "$(dirname "$0")/../.." && pwd)/supabase/migrations}
su postgres -c "psql -q -c 'DROP DATABASE IF EXISTS $DB' -c 'CREATE DATABASE $DB'" >/dev/null
su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB -f $(cd "$(dirname "$0")" && pwd)/supabase_stubs.sql" >/dev/null
for f in $(ls $MIG/*.sql | grep -v rollback | sort); do
  n=$(basename $f | cut -c1-3)
  [ "$n" \> "$LAST" ] && break
  src=$f; if [ "$n" = "036" ]; then sed "s/^RELEASE FROM THE RACK/-- RELEASE FROM THE RACK/" $f > /tmp/erp_036_fixed.sql; chmod 644 /tmp/erp_036_fixed.sql; src=/tmp/erp_036_fixed.sql; fi
  if ! out=$(su postgres -c "psql -q -v ON_ERROR_STOP=1 -d $DB -f $src" 2>&1); then echo "FAILED: $(basename $f)"; echo "$out" | tail -5; exit 1; fi
done
echo "built through $LAST ($DB)"

#!/usr/bin/env bash
# Applies every migration to a throwaway local PostgreSQL database, loads the demo seed,
# then runs the security tests.
#
# Needs a local PostgreSQL 15+ you can connect to as a superuser, for example:
#   PGHOST=localhost PGPORT=5432 PGUSER=postgres ./scripts/test-db.sh
# It creates and drops a database called aegis_test.
set -euo pipefail

cd "$(dirname "$0")/.."
DB="${TEST_DB_NAME:-aegis_test}"

psql -v ON_ERROR_STOP=1 -q -d postgres -c "DROP DATABASE IF EXISTS ${DB};" -c "CREATE DATABASE ${DB};"

run() { psql -v ON_ERROR_STOP=1 -q -d "${DB}" -f "$1"; }

echo "→ Supabase stand-in"
run supabase/tests/local-postgres-stub.sql

for migration in supabase/migrations/*.sql; do
  echo "→ $(basename "$migration")"
  run "$migration"
done

echo "→ demo seed (checks it still loads)"
run supabase/seed.sql

# Each test file sets up its own data, so every file starts from a fresh database.
for test in supabase/tests/*.test.sql; do
  psql -v ON_ERROR_STOP=1 -q -d postgres -c "DROP DATABASE ${DB};" -c "CREATE DATABASE ${DB};"
  run supabase/tests/local-postgres-stub.sql
  for migration in supabase/migrations/*.sql; do run "$migration"; done
  echo "→ $(basename "$test")"
  psql -v ON_ERROR_STOP=1 -q -o /dev/null -d "${DB}" -f "$test" 2>&1 | sed 's/^psql:[^ ]* NOTICE:  /  /'
done

psql -q -d postgres -c "DROP DATABASE ${DB};"

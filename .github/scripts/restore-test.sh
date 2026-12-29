#!/usr/bin/env bash
# Monthly restore test: take the newest backup of each project, decrypt it, restore it into a
# throwaway Postgres, and compare table row counts with the manifest taken at backup time.
# Quiet on purpose (public repo): prints only PASS/FAIL and counts, never names or data.
set -euo pipefail

FAILED=0
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
PG="postgresql://postgres:test@127.0.0.1:5432"

COUNT_SQL="select table_name||'|'||(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1;"

decrypt() { # in out
  printf %s "$BACKUP_PASSPHRASE" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
    -o "$2" --decrypt "$1" 2>/dev/null
}
pgdocker() { docker run --rm --network host -v "$WORK":/w postgres:17 "$@"; }

for i in 1 2; do
  label="project-$i"
  latest="$(aws s3 ls "s3://$BACKUP_BUCKET/$label/" | awk '{print $4}' | grep '\.dump\.gpg$' | sort | tail -1 || true)"
  if [ -z "$latest" ]; then
    echo "::error::$label: no backup found"
    FAILED=1
    continue
  fi
  base="${latest%.dump.gpg}"
  aws s3 cp "s3://$BACKUP_BUCKET/$label/$base.dump.gpg" "$WORK/in.dump.gpg" --only-show-errors
  aws s3 cp "s3://$BACKUP_BUCKET/$label/$base.manifest.txt.gpg" "$WORK/in.manifest.gpg" --only-show-errors
  if ! decrypt "$WORK/in.dump.gpg" "$WORK/in.dump" || ! decrypt "$WORK/in.manifest.gpg" "$WORK/expected.txt"; then
    echo "::error::$label: could not decrypt (wrong passphrase?)"
    FAILED=1
    continue
  fi

  db="restore_$i"
  pgdocker psql "$PG/postgres" -q -c "drop database if exists $db" -c "create database $db" >/dev/null
  # Supabase roles that policies and grants refer to
  pgdocker psql "$PG/$db" -q >/dev/null 2>&1 <<'SQL' || true
do $$ declare r text; begin
  foreach r in array array['anon','authenticated','service_role','authenticator','supabase_admin','supabase_auth_admin','dashboard_user'] loop
    if not exists (select 1 from pg_roles where rolname = r) then execute format('create role %I', r); end if;
  end loop; end $$;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;
SQL
  # Errors on Supabase-only objects are expected; the real check is the row counts below.
  pgdocker pg_restore --no-owner --no-privileges -d "$PG/$db" /w/in.dump >/dev/null 2>&1 || true
  pgdocker psql "$PG/$db" -At -c "$COUNT_SQL" > "$WORK/actual.txt" 2>/dev/null || true

  tables="$(wc -l < "$WORK/expected.txt" | tr -d ' ')"
  bad="$(diff <(sort "$WORK/expected.txt") <(sort "$WORK/actual.txt") | grep -c '^[<>]' || true)"
  if [ "$tables" -gt 0 ] && [ "$bad" -eq 0 ]; then
    echo "$label: PASS ($tables tables, all row counts match, backup $base)"
  else
    echo "::error::$label: FAIL ($tables tables expected, $bad differing lines, backup $base)"
    FAILED=1
  fi
  rm -f "$WORK"/in.* "$WORK"/expected.txt "$WORK"/actual.txt
done

exit "$FAILED"

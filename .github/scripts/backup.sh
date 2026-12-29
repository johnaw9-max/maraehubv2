#!/usr/bin/env bash
# Nightly database backup for each marae project.
# Output is deliberately quiet: this repo is public, so logs must never show marae names or data.
# Per project: pg_dump (public + auth schemas) -> row-count manifest -> encrypt -> private S3 bucket.
set -euo pipefail

STAMP="$(date -u +%Y-%m-%dT%H%MZ)"
FAILED=0
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

COUNT_SQL="select table_name||'|'||(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1;"

encrypt() { # in out
  printf %s "$BACKUP_PASSPHRASE" | gpg --batch --yes --pinentry-mode loopback --passphrase-fd 0 \
    --symmetric --cipher-algo AES256 -o "$2" "$1"
}

for i in 1 2; do
  var="BACKUP_DB_URL_$i"
  url="${!var:-}"
  label="project-$i"
  if [ -z "$url" ]; then
    echo "::error::$label: connection secret is missing"
    FAILED=1
    continue
  fi
  name="$label-$STAMP"

  if ! docker run --rm -e DB_URL="$url" postgres:17 \
        sh -c 'pg_dump "$DB_URL" -Fc --no-owner --no-privileges -n public -n auth' \
        > "$WORK/$name.dump" 2>"$WORK/err.txt"; then
    echo "::error::$label: pg_dump failed"
    FAILED=1
    continue
  fi
  size="$(stat -c %s "$WORK/$name.dump")"
  if [ "$size" -lt 20000 ]; then
    echo "::error::$label: dump is suspiciously small ($size bytes)"
    FAILED=1
    continue
  fi

  if ! docker run --rm -e DB_URL="$url" postgres:17 \
        sh -c 'psql "$DB_URL" -At -c "$0"' "$COUNT_SQL" > "$WORK/$name.manifest.txt" 2>>"$WORK/err.txt"; then
    echo "::error::$label: row-count manifest failed"
    FAILED=1
    continue
  fi

  encrypt "$WORK/$name.dump" "$WORK/$name.dump.gpg"
  encrypt "$WORK/$name.manifest.txt" "$WORK/$name.manifest.txt.gpg"
  aws s3 cp "$WORK/$name.dump.gpg" "s3://$BACKUP_BUCKET/$label/$name.dump.gpg" --sse AES256 --only-show-errors
  aws s3 cp "$WORK/$name.manifest.txt.gpg" "s3://$BACKUP_BUCKET/$label/$name.manifest.txt.gpg" --sse AES256 --only-show-errors
  rm -f "$WORK/$name".*
  echo "$label: backup uploaded ($size bytes before encryption)"
done

exit "$FAILED"

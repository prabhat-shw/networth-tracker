#!/usr/bin/env bash
# Restores an encrypted backup (ADR-0123). Runs in the `restore` compose service.
#   restore                    list the backups in ./backups
#   restore <file>             restore into an empty database
#   restore <file> --replace   drop everything in the database first
# The age identity (private key) is read from stdin and is never written to disk.
# All or nothing: one transaction, committed only after the whole file decrypted and loaded.
set -euo pipefail
export LC_ALL=C

DIR=/backups

die() {
  printf 'restore: ERROR: %s\n' "$*" >&2
  exit 1
}

replace=false
file=
for arg in "$@"; do
  case $arg in
  --replace) replace=true ;;
  -*) die "unknown option $arg" ;;
  *)
    [[ -z $file ]] || die "give one file"
    file=$DIR/$(basename "$arg")
    ;;
  esac
done
if [[ -z $file ]]; then
  printf 'usage: restore <file> [--replace]\nBackups (names are UTC):\n' >&2
  find "$DIR" -maxdepth 1 -name 'networth-*.age' | sed 's|.*/||' | sort
  exit 2
fi
[[ -f $file ]] || die "no such file in ./backups: $(basename "$file")"

# Any table, view or extra schema counts: an app that has started once is not empty.
used=$(psql -XAtc "
  SELECT (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname !~ '^pg_' AND n.nspname <> 'information_schema')
       + (SELECT count(*) FROM pg_namespace
          WHERE nspname !~ '^pg_' AND nspname NOT IN ('information_schema', 'public'))") ||
  die "can't reach the database"
if [[ $used != 0 && $replace == false ]]; then
  die "the database is not empty; nothing was changed. Add --replace to drop what it holds and restore over it"
fi

if [[ -t 0 ]]; then
  printf 'Paste the age identity (AGE-SECRET-KEY-...) and press Enter; it stays hidden: ' >&2
  silent=(-s)
else
  silent=()
fi
identity=
while IFS= read -r "${silent[@]}" line || [[ -n $line ]]; do
  line=${line//[[:space:]]/}
  if [[ $line == AGE-SECRET-KEY-* ]]; then
    identity=$line
    break
  fi
done
[[ ! -t 0 ]] || echo >&2
[[ -n $identity ]] || die "no AGE-SECRET-KEY-... line on stdin; nothing was changed"

dump() { printf '%s\n' "$identity" | age -d -i - "$file" | gunzip; }

# First pass: read the file to its end, so a bad one is refused before the database is touched.
dump | tail -n 20 | grep '^-- PostgreSQL database dump complete' >/dev/null ||
  die "can't read this backup: wrong identity, or the file is damaged or cut short. Nothing was changed"

load() {
  echo 'BEGIN;'
  if [[ $replace == true ]]; then
    cat <<'SQL'
SET LOCAL lock_timeout = '30s';
DO $$ DECLARE s text; BEGIN
  FOR s IN SELECT nspname FROM pg_namespace
           WHERE nspname !~ '^pg_' AND nspname <> 'information_schema'
  LOOP EXECUTE format('DROP SCHEMA %I CASCADE', s); END LOOP;
END $$;
CREATE SCHEMA public AUTHORIZATION pg_database_owner;
COMMENT ON SCHEMA public IS 'standard public schema';
GRANT USAGE ON SCHEMA public TO PUBLIC;
SQL
  fi
  # No COMMIT unless the whole dump came through; psql then hits end of input and rolls back.
  dump || return
  # Devices may have synced past this backup. A new sequence era, later than any before it, keeps
  # their pull position valid and tells them to compare (ADR-0124, src/domain/restore-era.ts).
  cat <<'SQL'
UPDATE public.households SET record_seq = floor(extract(epoch FROM now()) / 60)::bigint * 10000000;
COMMIT;
SQL
}
load | PGOPTIONS='-c client_min_messages=warning' psql -X -q -v ON_ERROR_STOP=1 -o /dev/null ||
  die "the restore failed and was rolled back; the database is as it was"

psql -XAt -F ' ' -c "SELECT 'restore: done:', count(*), 'records,', count(DISTINCT household_id), 'household(s)' FROM public.records"

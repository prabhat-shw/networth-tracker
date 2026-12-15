#!/usr/bin/env bash
# Backup round trip against the real compose file and migrations (ADR-0123): dump, wipe, restore,
# compare every row. Run by .github/workflows/backup.yml. It wipes volumes, so it uses its own
# project name and refuses to run where a .env (a real deployment) exists.
# Needs: docker, `pnpm install`, passwordless sudo (the backup files belong to root).
# shellcheck disable=SC2119,SC2120 # backup() gets its arguments through refuses()
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ ! -e .env ]] || { echo "refusing to run next to a real .env" >&2; exit 1; }

work=$(mktemp -d)
export COMPOSE_PROJECT_NAME=nwt-backup-test
export COMPOSE_FILE="docker-compose.yml:$work/test.yml"
export POSTGRES_USER=nwt POSTGRES_PASSWORD=nwt POSTGRES_DB=nwt APP_DB_PASSWORD=unused
export BETTER_AUTH_SECRET=unused APP_ORIGIN=http://localhost SMTP_HOST=unused SMTP_FROM=unused
export DATABASE_URL=postgres://nwt:nwt@127.0.0.1:55432/nwt
export BACKUP_DIR="$work/backups" BACKUP_SSH_FILES="$work/ssh"
mkdir "$work/backups" "$work/ssh" "$work/other-device"
cat >"$work/test.yml" <<YML
services:
  db:
    ports: ["127.0.0.1:55432:5432"]
  other-device:
    image: alpine:3.24
    volumes: ["$work/ssh/id_ed25519.pub:/key.pub:ro", "$work/other-device:/root/networth-backups"]
    command:
      - sh
      - -c
      - |
        apk add --no-cache openssh-server >/dev/null && ssh-keygen -A && mkdir -p /root/.ssh &&
        sed 's/^/restrict,command="internal-sftp" /' /key.pub > /root/.ssh/authorized_keys &&
        chmod -R go-rwx /root/.ssh && passwd -u root; exec /usr/sbin/sshd -D -e
YML
trap 'docker compose --profile "*" down -v --timeout 5 >/dev/null 2>&1 || true; sudo rm -rf "$work"' EXIT

step() { printf '\n=== %s\n' "$*"; }
fail() { echo "::error::backup round trip: $*" >&2; exit 1; }
sql() { docker compose exec -T db psql -U nwt -d nwt -XqAt -v ON_ERROR_STOP=1 "$@"; }
backup() { docker compose run --rm -T "$@" backup backup now; }
restore() { docker compose run --rm -T restore "$@"; }
age_image() { docker run --rm -i networth-backup "$@"; }
files() { sudo find "$1" -maxdepth 1 -name 'networth-*' -printf '%f\n' | sort; }
newest() { files "$BACKUP_DIR" | tail -n 1; }
no_partials() { [[ -z $(sudo find "$BACKUP_DIR" "$work/other-device" -name '.partial-*' -o -name '*.part') ]]; }
# Runs a command that must fail, with the wanted exit code and message.
refuses() {
  local want=$1 text=$2 out code=0
  shift 2
  out=$("$@" 2>&1) || code=$?
  echo "$out"
  [[ $code == "$want" && $out == *"$text"* ]] || fail "wanted exit $want and '$text', got exit $code"
}

# Every row of every table, the indexes and constraints; records also line by line. Without
# households.record_seq, which a restore moves on purpose (ADR-0124).
fingerprint() {
  sql <<'SQL'
SELECT format('SELECT %L, count(*), md5(coalesce(string_agg((to_jsonb(t) - ''record_seq'')::text, chr(10) ORDER BY (to_jsonb(t) - ''record_seq'')::text COLLATE "C"), '''')) FROM %I.%I t',
              schemaname || '.' || tablename, schemaname, tablename)
FROM pg_tables WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1 \gexec
SELECT indexdef FROM pg_indexes WHERE schemaname NOT IN ('pg_catalog', 'information_schema') ORDER BY 1;
SELECT conrelid::regclass::text, pg_get_constraintdef(oid) FROM pg_constraint
WHERE connamespace = 'public'::regnamespace ORDER BY 1, 2;
SELECT id, household_id, version, seq, updated_at, deleted, encode(sha256(ciphertext), 'hex')
FROM records ORDER BY id;
SQL
}
# Retention so tight that an old file survives only because pruning was skipped.
keep_one=(-e BACKUP_KEEP_DAILY=1 -e BACKUP_KEEP_WEEKLY=0 -e BACKUP_KEEP_MONTHLY=0)
same_as_before() { fingerprint >"$work/now.txt"; diff "$work/before.txt" "$work/now.txt" || fail "$1"; }
# The sequence era of every household: 0 before any restore, then the minute of the last one.
era() { sql -c "SELECT DISTINCT record_seq / 10000000 FROM households WHERE record_seq % 10000000 = 0"; }
is_empty() { [[ $(sql -c "SELECT count(*) FROM pg_tables WHERE schemaname IN ('public', 'drizzle')") == 0 ]]; }

step "A stack without backup settings still resolves, with no backup service in it"
services=$(docker compose config --services)
! grep -qxE 'backup|restore' <<<"$services" || fail "backup services are on by default"

step "Start Postgres and the other device"
docker compose build backup
ssh-keygen -q -t ed25519 -N "" -f "$work/ssh/id_ed25519"
age_image age-keygen >"$work/identity.txt" 2>/dev/null
age_image age-keygen >"$work/wrong-identity.txt" 2>/dev/null
BACKUP_AGE_RECIPIENT=$(age_image age-keygen -y <"$work/identity.txt")
export BACKUP_AGE_RECIPIENT
export BACKUP_SSH_HOST=other-device BACKUP_SSH_USER=root BACKUP_SSH_DIR=networth-backups
docker compose up -d --wait db
docker compose up -d other-device
for _ in {1..60}; do
  key=$(docker compose exec -T other-device cat /etc/ssh/ssh_host_ed25519_key.pub 2>/dev/null) && break
  sleep 1
done
echo "other-device $key" >"$work/ssh/known_hosts"
for _ in {1..30}; do
  docker compose exec -T other-device nc -z 127.0.0.1 22 && break
  sleep 1
done

step "A database that was never migrated is not backed up"
refuses 1 "can't read the records table" backup
[[ -z $(newest) ]] || fail "a file was written"

step "Migrate and seed"
pnpm db:migrate
sql <<'SQL'
INSERT INTO households (id, record_seq) SELECT gen_random_uuid(), 300 FROM generate_series(1, 2);
INSERT INTO "user" (name, email) SELECT 'Test ' || i, 'test' || i || '@example.com' FROM generate_series(1, 3) i;
INSERT INTO session (expires_at, token, ip_address, user_agent, user_id)
  SELECT now() + interval '7 days', md5(random()::text), '192.0.2.1', 'test ''agent''', id FROM "user";
INSERT INTO identity_vaults (user_id, public_key, vault) SELECT id, sha256(email::bytea), '{"v":3}' FROM "user";
INSERT INTO records (id, household_id, version, seq, ciphertext, deleted)
  SELECT gen_random_uuid(), h.id, 1 + (random() * 40)::int, s,
         (SELECT string_agg(sha256((h.id::text || s || k || random())::bytea), ''::bytea)
          FROM generate_series(1, 8 * (1 + s % 4)) k), s % 17 = 0
  FROM households h, generate_series(1, 300) s;
CREATE ROLE limited LOGIN PASSWORD 'limited';
GRANT SELECT ON records TO limited;
SQL
fingerprint >"$work/before.txt"
grep -q '^public.records|600|' "$work/before.txt" || fail "the seed is not what this test expects"

step "A backup is written, encrypted and copied off"
backup
first=$(newest)
[[ -n $first ]] || fail "no backup file"
sudo head -c 21 "$BACKUP_DIR/$first" | grep -q '^age-encryption.org/v1' || fail "not an age file"
sudo cmp "$BACKUP_DIR/$first" "$work/other-device/$first" || fail "the copy differs"

step "A failed pg_dump leaves no file and prunes nothing"
old=networth-20200101T000000Z.sql.gz.age
sudo touch "$BACKUP_DIR/$old"
refuses 1 "the dump failed" backup -e PGUSER=limited -e PGPASSWORD=limited "${keep_one[@]}"
[[ $(files "$BACKUP_DIR") == "$old"$'\n'"$first" ]] || fail "the folder changed"
no_partials || fail "a partial file was left"

step "A private key in place of the public one is refused"
refuses 1 "holds a PRIVATE key" backup -e BACKUP_AGE_RECIPIENT="$(grep ^AGE "$work/identity.txt")" >/dev/null

step "An unknown host key fails the copy loudly, keeps the local file and prunes nothing"
cp "$work/ssh/known_hosts" "$work/known_hosts.good"
echo "other-device $(cut -d' ' -f1,2 "$work/ssh/id_ed25519.pub")" >"$work/ssh/known_hosts"
refuses 3 "the off-machine copy failed" backup "${keep_one[@]}"
second=$(newest)
[[ $second != "$first" && ! -e $work/other-device/$second ]] || fail "unexpected files"
[[ $(files "$BACKUP_DIR" | head -n 1) == "$old" ]] || fail "old files were pruned"

step "The nightly service catches up on start, sends the missed file, prunes and turns healthy"
cp "$work/known_hosts.good" "$work/ssh/known_hosts"
sudo touch "$work/other-device/$old"
sudo rm -f "$BACKUP_DIR/.last-success"
BACKUP_KEEP_DAILY=1 BACKUP_KEEP_WEEKLY=0 BACKUP_KEEP_MONTHLY=0 docker compose up -d backup
for _ in {1..40}; do
  state=$(docker inspect -f '{{.State.Health.Status}}' "$(docker compose ps -q backup)")
  [[ $state != healthy ]] || break
  sleep 5
done
docker compose logs --no-log-prefix backup | tee "$work/nightly.log"
[[ $state == healthy ]] || fail "the nightly service is $state"
grep -q "copied $second" "$work/nightly.log" || fail "the missed file was not sent"
docker compose rm -sf backup
last=$(newest)
[[ $last != "$second" && $(files "$BACKUP_DIR") == "$last" ]] || fail "local retention is wrong"
[[ $(files "$work/other-device") == "$last" ]] || fail "retention on the other device is wrong"
no_partials || fail "a partial file was left"

step "Restoring over a database in use is refused"
refuses 1 "not empty" restore "$last" <"$work/identity.txt"
same_as_before "a refused restore changed the database"

step "An emptied database prunes nothing, here or on the other device"
sql -c "DELETE FROM records"
for dir in "$BACKUP_DIR" "$work/other-device"; do sudo touch "$dir/$old"; done
backup "${keep_one[@]}"
empty=$(newest)
for dir in "$BACKUP_DIR" "$work/other-device"; do
  [[ $(files "$dir") == "$old"$'\n'"$last"$'\n'"$empty" ]] || fail "backups were pruned in $dir"
done

step "Broken files for the failure cases"
sudo cat "$BACKUP_DIR/$last" | head -c -100 >"$work/cut"
# Well encrypted and complete, but the SQL fails half way through.
printf 'CREATE TABLE half (i int);\nSELECT 1/0;\n-- PostgreSQL database dump complete\n' | gzip |
  age_image age -r "$BACKUP_AGE_RECIPIENT" >"$work/half"
# Well encrypted, but the dump inside stops early.
printf 'CREATE TABLE half (i int);\n' | gzip | age_image age -r "$BACKUP_AGE_RECIPIENT" >"$work/short"
for f in cut half short; do sudo mv "$work/$f" "$BACKUP_DIR/$f.age"; done

step "Wipe: containers and volumes go, the backups stay"
docker compose --profile "*" down -v
docker compose up -d --wait db
is_empty || fail "the wipe left tables behind"

step "A wrong key or a broken file leaves the empty database empty"
refuses 1 "wrong identity" restore "$last" <"$work/wrong-identity.txt"
refuses 1 "no AGE-SECRET-KEY" restore "$last" </dev/null
refuses 1 "cut short" restore cut.age <"$work/identity.txt"
refuses 1 "cut short" restore short.age <"$work/identity.txt"
refuses 1 "rolled back" restore half.age <"$work/identity.txt"
is_empty || fail "a failed restore left tables behind"

step "Restore: the same rows, versions and ciphertext; migrations have nothing left to do"
restore "$last" <"$work/identity.txt"
same_as_before "the restored database differs"
first_era=$(era)
[[ $first_era =~ ^[0-9]{8}$ ]] || fail "the restore did not start a new sequence era: $first_era"
pnpm db:migrate
same_as_before "migrating after the restore changed something"

[[ $(era) == "$first_era" ]] || fail "migrating moved the sequence era"

step "--replace: a broken file changes nothing, a good one replaces everything"
sql -c "DELETE FROM records WHERE seq > 100; CREATE TABLE later (i int)"
fingerprint >"$work/changed.txt"
refuses 1 "rolled back" restore half.age --replace <"$work/identity.txt"
fingerprint | diff "$work/changed.txt" - || fail "a failed --replace changed the database"
restore "$last" --replace <"$work/identity.txt"
same_as_before "--replace did not give back the backup"
(($(era) >= first_era)) || fail "a second restore went back an era"

step "A backup of a restored database restores too"
BACKUP_SSH_HOST='' backup
again=$(newest)
docker compose down -v
docker compose up -d --wait db
restore "$again" <"$work/identity.txt"
same_as_before "the second round trip differs"

step "All passed"

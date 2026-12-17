#!/usr/bin/env bash
# Starts the real home stack (docker-compose.yml) and checks what only a running one can show
# (ADR-0127): the app works read-only, without capabilities and with its own database role, and
# Caddy cuts off large bodies. Run by .github/workflows/stack.yml. It wipes volumes, so it uses its
# own project name and refuses to run where a .env (a real deployment) exists.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ ! -e .env ]] || { echo "refusing to run next to a real .env" >&2; exit 1; }

export COMPOSE_PROJECT_NAME=nwt-stack-test
export POSTGRES_PASSWORD=stack-test-owner APP_DB_PASSWORD=stack-test-app-role
export BETTER_AUTH_SECRET=stack-test-only-not-a-real-secret-000000 APP_ORIGIN=https://networth.example.ts.net
# As Tailscale Serve does it (ADR-0129): plain HTTP to 127.0.0.1, with the real name and address.
export CADDY_PORT=18480
base=http://127.0.0.1:$CADDY_PORT
device=100.64.0.7
# Nothing listens there: a sign-in code can't be sent, which must not show in the answer.
export SMTP_HOST=127.0.0.1 SMTP_PORT=1025 SMTP_FROM=test@example.test PRICE_INGEST=off
work=$(mktemp -d)
trap 'docker compose down -v --timeout 5 >/dev/null 2>&1 || true; rm -rf "$work"' EXIT

step() { printf '\n=== %s\n' "$*"; }
fail() { echo "::error::stack test: $*" >&2; docker compose logs --tail 40 app migrate caddy >&2; exit 1; }
app() { docker compose exec -T app "$@"; }
call() {
  curl -s --max-time 30 -o "$work/body" -w '%{http_code}' -H "host: ${APP_ORIGIN#https://}" \
    -H "x-forwarded-for: $device" -H 'x-forwarded-proto: https' "$@" || true
}

step "Start the stack"
docker compose up -d --build || fail "the stack did not start"
for _ in {1..60}; do
  [[ $(call "$base/api/health") != 200 ]] || break
  sleep 2
done
grep -q '"db":"ok"' "$work/body" || fail "health: $(cat "$work/body")"
[[ $(call "$base/") == 200 ]] || fail "the first page does not load"

step "The app container: not root, no capabilities, no new privileges, read-only"
[[ $(app id -u) == 1001 ]] || fail "the app runs as $(app id -u)"
status=$(app cat /proc/1/status)
grep -qE '^CapBnd:\s+0+$' <<<"$status" || fail "capabilities are left: $status"
grep -qE '^NoNewPrivs:\s+1$' <<<"$status" || fail "no-new-privileges is off"
! app touch /app/evil 2>/dev/null || fail "the filesystem is writable"

step "The app signs in to Postgres as its own role, which can't change tables"
app printenv DATABASE_URL | grep -q '^postgres://networth_app:' || fail "the app uses another role"
as_app() { docker compose exec -T -e PGPASSWORD="$APP_DB_PASSWORD" db psql -h 127.0.0.1 -U networth_app -d networth -XqAtc "$1" 2>&1; }
[[ $(as_app "SELECT count(*) FROM records") == 0 ]] || fail "the app's role can't read records"
for bad in "CREATE TABLE evil (i int)" "DROP TABLE records"; do
  out=$(as_app "$bad") && fail "the app's role could: $bad"
  grep -qE 'permission denied|must be owner' <<<"$out" || fail "unexpected: $out"
done

step "A sign-in request writes to the database and answers 200 though no mail can be sent"
otp=$base/api/auth/email-otp/send-verification-otp
post=(-X POST -H 'content-type: application/json' -H "origin: $APP_ORIGIN")
code=$(call "${post[@]}" -d '{"email":"nobody@example.test","type":"sign-in"}' "$otp")
[[ $code == 200 ]] || fail "sign-in answered $code: $(cat "$work/body")"
for _ in {1..10}; do
  docker compose logs app | grep -q '"event":"mail-failed"' && break
  sleep 1
done
docker compose logs app >"$work/app.log"
grep -q '"event":"mail-failed"' "$work/app.log" || fail "the failed mail is not in the log"
! grep -q 'nobody@example' "$work/app.log" || fail "the log names the address"

step "The sign-in rate limit counts the device's address, not a proxy's"
keys=$(docker compose exec -T db psql -U networth -d networth -XqAtc "SELECT key FROM rate_limit")
grep -qF "$device" <<<"$keys" || fail "rate limit keys: $keys"

step "Caddy is published on 127.0.0.1 only"
[[ $(docker compose port caddy 80) == "127.0.0.1:$CADDY_PORT" ]] || fail "published on $(docker compose port caddy 80)"

step "Caddy cuts off a body over 5 MB"
{ printf '{"email":"'; head -c 6000000 /dev/zero | tr '\0' a; printf '"}'; } >"$work/large"
code=$(call "${post[@]}" -H 'transfer-encoding: chunked' --data-binary "@$work/large" "$otp")
[[ $code == 413 ]] || fail "a 6 MB body got $code"

step "Starting again repeats the migrations and the role without an error"
docker compose up -d --force-recreate migrate app || fail "a second start failed"

step "All passed"

#!/usr/bin/env bash
# Encrypted Postgres backups (ADR-0123). Runs in the `backup` compose service.
#   backup now      one backup: dump, encrypt, copy off this machine, prune
#   backup nightly  `now` every day at BACKUP_AT, catching up after downtime
#   backup healthy  exit 0 if a backup fully succeeded in the last 26 hours
#   backup stale    file names on stdin -> the ones retention would delete
# Exit codes of `now`: 0 done · 1 no new backup · 3 backup kept here, off-machine copy failed.
set -euo pipefail
umask 077
export LC_ALL=C

DIR=/backups
SSH_FILES=/ssh
NAME_RE='networth-[0-9]{8}T[0-9]{6}Z\.sql\.gz\.age'

log() { printf '%s backup: %s\n' "$(date +%FT%T%z)" "$*"; }
die() {
  log "ERROR: $*" >&2
  exit 1
}

# Keeps the newest file of each of the last N days, weeks (Monday, UTC) and months that have one.
stale() {
  sort -r | awk -v nd="${BACKUP_KEEP_DAILY:-7}" -v nw="${BACKUP_KEEP_WEEKLY:-4}" \
    -v nm="${BACKUP_KEEP_MONTHLY:-12}" '
    function epoch_day(y, m, d) { # civil date -> days since 1970-01-01
      if (m <= 2) { y--; m += 12 }
      return 365 * y + int(y / 4) - int(y / 100) + int(y / 400) + int((153 * (m - 3) + 2) / 5) + d - 719469
    }
    {
      day = substr($0, 10, 8); month = substr(day, 1, 6); keep = 0
      week = int((epoch_day(substr(day, 1, 4) + 0, substr(day, 5, 2) + 0, substr(day, 7, 2) + 0) + 3) / 7)
      if (!(day in days) && cd < nd) { days[day]; cd++; keep = 1 }
      if (!(week in weeks) && cw < nw) { weeks[week]; cw++; keep = 1 }
      if (!(month in months) && cm < nm) { months[month]; cm++; keep = 1 }
      if (!keep) print
    }'
}

local_names() { find "$DIR" -maxdepth 1 -type f | sed 's|.*/||' | { grep -xE "$NAME_RE" || true; } | sort; }

# Runs SFTP commands (one per argument) on the other device. Any failing command fails the batch.
remote() {
  printf '%s\n' "cd \"$BACKUP_SSH_DIR\"" "$@" |
    sftp -b - -o LogLevel=ERROR -P "${BACKUP_SSH_PORT:-22}" -i /tmp/ssh_key \
      -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes \
      -o UserKnownHostsFile="$SSH_FILES/known_hosts" -o GlobalKnownHostsFile=/dev/null \
      -o ConnectTimeout=20 -o ServerAliveInterval=15 -o ServerAliveCountMax=4 \
      "$BACKUP_SSH_USER@$BACKUP_SSH_HOST"
}

# Sends the new file and any earlier ones a failed night left behind, then prunes over there.
# Called from an `if`, where `set -e` is off: every step returns explicitly.
copy_off() {
  local new=$1 records=$2 listing there newest name old
  local -a deletes=()
  [[ -n ${BACKUP_SSH_USER:-} && -n ${BACKUP_SSH_DIR:-} ]] || {
    log "ERROR: BACKUP_SSH_HOST is set but BACKUP_SSH_USER or BACKUP_SSH_DIR is not" >&2
    return 1
  }
  # ssh refuses a key others can read, and a bind mount from Windows always looks that way.
  install -m 600 "$SSH_FILES/id_ed25519" /tmp/ssh_key || return 1
  listing=$(remote "ls -1") || return 1
  there=$(tr -d '\r' <<<"$listing" | { grep -xE "$NAME_RE" || true; } | sort)
  newest=$(tail -n 1 <<<"$there")
  while IFS= read -r name; do
    [[ $name > $newest || $name == "$new" ]] || continue
    # Upload under another name first, so a cut connection never leaves a plausible file.
    remote "put \"$DIR/$name\" \"$name.part\"" "rename \"$name.part\" \"$name\"" >/dev/null || return 1
    log "copied $name to the other device"
    there+=$'\n'$name
  done < <(local_names)
  # An empty database must not push out backups that hold real records, here or there.
  [[ $records != 0 ]] || return 0
  old=$(sed '/^$/d' <<<"$there" | stale) || return 1
  while IFS= read -r name; do
    [[ -z $name || $name == "$new" ]] || deletes+=("rm \"$name\"")
  done <<<"$old"
  if ((${#deletes[@]})); then
    remote "${deletes[@]}" >/dev/null || return 1
    log "pruned ${#deletes[@]} old file(s) on the other device"
  fi
}

now() {
  local recipient records name old
  local -a to=()
  for name in BACKUP_KEEP_DAILY BACKUP_KEEP_WEEKLY BACKUP_KEEP_MONTHLY; do
    [[ ${!name:-0} =~ ^[0-9]+$ ]] || die "$name must be a whole number"
  done
  # shellcheck disable=SC2086 # several recipients, separated by spaces
  for recipient in ${BACKUP_AGE_RECIPIENT:-}; do
    case $recipient in
    age1*) to+=(-r "$recipient") ;;
    AGE-SECRET-KEY-*) die "BACKUP_AGE_RECIPIENT holds a PRIVATE key. Remove it, make a new key pair, and set the public key (age1...)" ;;
    *) die "BACKUP_AGE_RECIPIENT must be age public keys (age1...)" ;;
    esac
  done
  ((${#to[@]})) || die "BACKUP_AGE_RECIPIENT is not set"

  # Also stops a database that was never migrated from being saved as if it were a backup.
  records=$(psql -XAtc 'SELECT count(*) FROM public.records') ||
    die "can't read the records table: is the database up and migrated?"

  find "$DIR" -maxdepth 1 -name '.partial-*' -mmin +1440 -delete
  partial=$(mktemp "$DIR/.partial-XXXXXX")
  trap 'rm -f "$partial"' EXIT
  name="networth-$(date -u +%Y%m%dT%H%M%SZ).sql.gz.age"
  [[ ! -e $DIR/$name ]] || die "$name already exists"
  # pipefail: a failure anywhere in the pipe ends here, before the file gets its real name.
  pg_dump --no-owner --no-privileges | gzip | age "${to[@]}" >"$partial" ||
    die "the dump failed; no backup was written and nothing was pruned"
  sync
  mv "$partial" "$DIR/$name"
  log "wrote $name ($(stat -c %s "$DIR/$name") bytes, $records records)"

  if [[ -z ${BACKUP_SSH_HOST:-} ]]; then
    log "WARNING: BACKUP_SSH_HOST is not set, so this backup exists only on this machine" >&2
  elif ! copy_off "$name" "$records"; then
    log "ERROR: the off-machine copy failed; $name is kept here, nothing was pruned here" >&2
    exit 3
  fi

  if [[ $records == 0 ]]; then
    log "WARNING: the database holds no records; no old backups were pruned" >&2
  else
    old=$(local_names | stale)
    while IFS= read -r recipient; do
      [[ -z $recipient || $recipient == "$name" ]] || rm -f -- "${DIR:?}/$recipient"
    done <<<"$old"
  fi
  touch "$DIR/.last-success"
  log "done"
}

# The last attempt is kept on disk, so a machine that was off at BACKUP_AT catches up on start.
# One attempt per night: a failure shows in the log and as "unhealthy" until a run succeeds.
nightly() {
  local at=${BACKUP_AT:-02:30} time slot last
  [[ $at =~ ^([01][0-9]|2[0-3]):[0-5][0-9]$ ]] || die "BACKUP_AT must be HH:MM"
  log "nightly at $at ($(date +%Z))"
  while :; do
    time=$(date +%s)
    slot=$(date -d "$(date +%F) $at" +%s)
    ((slot <= time)) || slot=$((slot - 86400))
    last=$(cat "$DIR/.last-attempt" 2>/dev/null || true)
    [[ $last =~ ^[0-9]+$ ]] && ((last <= time)) || last=0
    if ((last < slot)); then
      "$0" now || log "ERROR: tonight's backup did not complete (exit $?)" >&2
      date +%s >"$DIR/.last-attempt"
    fi
    sleep 60
  done
}

case ${1:-} in
now) now ;;
nightly) nightly ;;
healthy) [[ -n $(find "$DIR/.last-success" -mmin -1560 2>/dev/null) ]] ;;
stale) stale ;;
*) die "usage: backup now|nightly|healthy|stale" ;;
esac

# Encrypted backups (ADR-0123): pg_dump, age and an SFTP client. Same Postgres major as `db`.
# The base is pinned by digest; apk checks Alpine's signature on every package it installs.
FROM postgres:17.12-alpine3.24@sha256:df4939fd88f9ee26401fafed5288c170bd5898da6bf640aa904192aed8f18c1c
RUN apk add --no-cache 'age=~1.3' openssh-client-default tzdata
COPY --chmod=755 backup.sh /usr/local/bin/backup
COPY --chmod=755 restore.sh /usr/local/bin/restore
ENTRYPOINT []
CMD ["backup", "nightly"]

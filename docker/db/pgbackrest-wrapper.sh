#!/bin/sh
# Installed as /usr/local/bin/pgbackrest, ahead of the real binary on PATH, so every
# caller goes through it: archive_command, the mgmt server, the initdb script and
# `docker exec ... pgbackrest`.
#
# docker-compose passes every optional PGBACKREST_REPO1_* option, and an option the
# operator did not set arrives as an empty string. pgBackRest rejects empty option
# env vars ("must have a value"), so drop them and let pgbackrest.conf / the
# built-in defaults apply.
for var in $(env | sed -n 's/^\(PGBACKREST_[A-Za-z0-9_]*\)=.*/\1/p'); do
    # $var only matches [A-Za-z0-9_], so the eval is safe.
    eval "value=\${$var}"
    if [ -z "$value" ]; then
        unset "$var"
    fi
done

# BACKUP_RETAIN_DAYS switches retention from a number of full backups to days;
# pgBackRest supports only one of the two per repo. Empty or 0 = off.
if [ "${BACKUP_RETAIN_DAYS:-0}" != "0" ]; then
    export PGBACKREST_REPO1_RETENTION_FULL_TYPE=time
    export PGBACKREST_REPO1_RETENTION_FULL="$BACKUP_RETAIN_DAYS"
fi

exec /usr/bin/pgbackrest "$@"

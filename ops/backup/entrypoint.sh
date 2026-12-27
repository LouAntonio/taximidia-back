#!/bin/sh
# Agenda o backup diário (cron do contentor, TZ=Africa/Luanda via ambiente).
set -eu

CRON_EXPR="${BACKUP_CRON:-30 2 * * *}"
printf '%s /usr/local/bin/backup.sh\n' "$CRON_EXPR" | crontab -

if [ "${BACKUP_RUN_ON_START:-false}" = "true" ]; then
	echo "entrypoint: BACKUP_RUN_ON_START=true; a executar backup imediato" >&2
	/usr/local/bin/backup.sh
fi

echo "entrypoint: backup agendado ($CRON_EXPR)" >&2
if command -v crond >/dev/null 2>&1; then
	exec crond -f -l 8
fi
exec cron -f

#!/bin/sh
# archive_command do PostgreSQL: `wal-archive.sh %p`.
# Sem WALG_S3_PREFIX (dev local sem credenciais B2) o arquivo é ignorado
# explicitamente; em produção definir BACKBLAZE_B2_* (ver docs/05-backup-restauro.md).
set -eu

if [ -z "${WALG_S3_PREFIX:-}" ]; then
	echo "wal-archive: WALG_S3_PREFIX não definida; WAL $1 não arquivado (dev)" >&2
	exit 0
fi

exec wal-g wal-push "$1"

#!/bin/bash
# Backup frio diário (ver docs/05-backup-restauro.md):
#   1. pg_dump | zstd | age  -> Backblaze B2 (s3://$BACKBLAZE_B2_BUCKET/pgdump/)
#   2. wal-g backup-push     -> Backblaze B2 (s3://$BACKBLAZE_B2_BUCKET/walg/, PITR)
# O WAL contínuo é enviado pelo archive_command do Postgres (docker/postgres/).
# Variáveis obrigatórias: AGE_RECIPIENT (chave pública age1...), BACKBLAZE_B2_*.
# A chave privada age e a WALG_LIBSODIUM_KEY vivem FORA do servidor/repo.
set -euo pipefail

log() { echo "[backup] $*"; }

ping_healthchecks() {
	# $1 = sufixo vazio (sucesso), /start ou /fail
	[ -n "${HEALTHCHECKS_IO_UUID:-}" ] || return 0
	url="https://hc-ping.com/${HEALTHCHECKS_IO_UUID}$1"
	curl -fsS -m 10 --retry 3 "$url" >/dev/null 2>&1 || \
		log "aviso: ping Healthchecks.io$1 falhou (segue sem bloquear o backup)"
}

on_error() {
	log "erro durante o backup; a notificar Healthchecks.io /fail"
	ping_healthchecks "/fail"
}
trap on_error ERR

: "${AGE_RECIPIENT:?AGE_RECIPIENT (chave pública age) é obrigatória}"
: "${BACKBLAZE_B2_BUCKET:?BACKBLAZE_B2_BUCKET é obrigatório}"
: "${BACKBLAZE_B2_KEY_ID:?BACKBLAZE_B2_KEY_ID é obrigatório}"
: "${BACKBLAZE_B2_APPLICATION_KEY:?BACKBLAZE_B2_APPLICATION_KEY é obrigatório}"
: "${PGHOST:?PGHOST é obrigatório}"
: "${PGUSER:?PGUSER é obrigatório}"
: "${PGDATABASE:?PGDATABASE é obrigatório}"

ping_healthchecks "/start"

STAMP="$(date +%Y%m%dT%H%M%S)"
DUMP_NAME="taximidia-${PGDATABASE}-${STAMP}.sql.zst.age"
TMP_DUMP="$(mktemp /tmp/${DUMP_NAME}.XXXXXX)"
cleanup_tmp() { rm -f "$TMP_DUMP"; }
trap 'cleanup_tmp; on_error' ERR
trap cleanup_tmp EXIT

log "pg_dump ${PGDATABASE}@${PGHOST} -> zstd -> age"
pg_dump --no-password --format=plain --clean --if-exists \
	| zstd -q \
	| age -r "$AGE_RECIPIENT" -o "$TMP_DUMP"

SHA_FILE="$(mktemp /tmp/${DUMP_NAME}.sha256.XXXXXX)"
trap 'rm -f "$SHA_FILE"; cleanup_tmp; on_error' ERR
trap 'rm -f "$SHA_FILE"; cleanup_tmp' EXIT
sha256sum "$TMP_DUMP" | sed "s| .*|  ${DUMP_NAME}|" > "$SHA_FILE"

ENDPOINT="${BACKBLAZE_B2_ENDPOINT:-}"
ENDPOINT="${ENDPOINT#https://}"
ENDPOINT="${ENDPOINT#http://}"
REMOTE="b2backup:${BACKBLAZE_B2_BUCKET}/pgdump"

upload_b2() {
	# $1 = origem local, $2 = destino remoto
	if [ -n "$ENDPOINT" ]; then
		rclone copyto --s3-endpoint="$ENDPOINT" "$1" "$2"
	else
		rclone copyto "$1" "$2"
	fi
}

log "upload ${DUMP_NAME} para ${REMOTE} (via rclone)"
upload_b2 "$TMP_DUMP" "${REMOTE}/${DUMP_NAME}"
upload_b2 "$SHA_FILE" "${REMOTE}/${DUMP_NAME}.sha256"
rm -f "$TMP_DUMP" "$SHA_FILE"
trap - EXIT
trap on_error ERR

if [ -n "${WALG_S3_PREFIX:-}" ]; then
	log "wal-g backup-push (base streaming para PITR, via PGHOST=${PGHOST})"
	wal-g backup-push
	# Object Lock no B2 pode recusar apagar objectos dentro da retenção
	# (30 dias): falha aqui é aviso, nunca invalida o backup acabado de fazer.
	wal-g delete retain FULL "${BACKUP_RETAIN_COUNT:-7}" --confirm \
		|| log "aviso: wal-g delete retain falhou (ver docs/05, Object Lock)"
else
	log "aviso: WALG_S3_PREFIX vazia; backup-push/PITR ignorados"
fi

trap - ERR
ping_healthchecks ""
log "backup concluído: ${DUMP_NAME}"

#!/bin/bash
# Permite ao serviço `backup` correr wal-g backup-push em modo streaming
# (ligação replication remota a partir da rede Docker).
# Só corre na PRIMEIRA inicialização do volume (docker-entrypoint-initdb.d);
# em volumes já inicializados aplicar manualmente — ver docs/05-backup-restauro.md §7.
set -euo pipefail

LINE="host    replication     all             all                     scram-sha-256"

if ! grep -Eq "^host[[:space:]]+replication[[:space:]]+all[[:space:]]+all[[:space:]]+scram-sha-256" "${PGDATA}/pg_hba.conf"; then
	echo "${LINE}" >> "${PGDATA}/pg_hba.conf"
fi

# O servidor temporário de init ainda está a correr: recarregar sem restart.
psql -v ON_ERROR_STOP=1 -c "SELECT pg_reload_conf();"

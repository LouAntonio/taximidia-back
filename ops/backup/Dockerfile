# Agente de backup frio: pg_dump + zstd + age para Backblaze B2 e WAL-G/PITR.
# Base postgres:17 (Debian/glibc, pg_dump da mesma major do servidor); o binário
# WAL-G é glibc-only e não corre em Alpine/musl.
FROM postgres:17

ARG WALG_VERSION=3.0.10
ARG TARGETARCH

RUN apt-get update \
	&& apt-get install -y --no-install-recommends age ca-certificates cron curl rclone zstd \
	&& rm -rf /var/lib/apt/lists/*

RUN set -eu; \
	case "${TARGETARCH:-amd64}" in \
		amd64) arch=amd64 ;; \
		arm64) arch=aarch64 ;; \
		*) arch="${TARGETARCH}" ;; \
	esac; \
	asset="wal-g-pg-20.04-${arch}"; \
	cd /tmp; \
	curl -fsSLO "https://github.com/wal-g/wal-g/releases/download/v${WALG_VERSION}/${asset}"; \
	curl -fsSLO "https://github.com/wal-g/wal-g/releases/download/v${WALG_VERSION}/${asset}.sha256"; \
	sha256sum -c "${asset}.sha256"; \
	install -m 0755 "${asset}" /usr/local/bin/wal-g; \
	rm -f "${asset}" "${asset}.sha256"

COPY backup.sh entrypoint.sh /usr/local/bin/
RUN chmod +x /usr/local/bin/backup.sh /usr/local/bin/entrypoint.sh

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]

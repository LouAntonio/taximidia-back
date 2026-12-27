# Postgres do TaxiMidia com WAL-G para PITR (WAL contínuo + base backups no B2).
# A imagem base mantém PostGIS 17-3.5; o binário wal-g vem de um stage Alpine
# (o apt da imagem base está arquivado) e é verificado por checksum.
FROM alpine:3.20 AS walg

ARG WALG_VERSION=3.0.10
ARG TARGETARCH

RUN apk add --no-cache ca-certificates curl && \
	set -eu; \
	case "${TARGETARCH:-amd64}" in \
		amd64) arch=amd64 ;; \
		arm64) arch=aarch64 ;; \
		*) arch="${TARGETARCH}" ;; \
	esac; \
	# Asset 20.04: a imagem base (bullseye) tem glibc 2.31; os assets 22.04/24.04 exigem ≥2.35/2.34.
	asset="wal-g-pg-20.04-${arch}"; \
	cd /tmp; \
	curl -fsSLO "https://github.com/wal-g/wal-g/releases/download/v${WALG_VERSION}/${asset}"; \
	curl -fsSLO "https://github.com/wal-g/wal-g/releases/download/v${WALG_VERSION}/${asset}.sha256"; \
	sha256sum -c "${asset}.sha256"; \
	install -m 0755 "${asset}" /wal-g

FROM postgis/postgis:17-3.5

COPY --from=walg /wal-g /usr/local/bin/wal-g
COPY wal-archive.sh /usr/local/bin/wal-archive.sh
COPY 10-walg-replication.sh /docker-entrypoint-initdb.d/10-walg-replication.sh

RUN chmod +x /usr/local/bin/wal-g /usr/local/bin/wal-archive.sh \
	/docker-entrypoint-initdb.d/10-walg-replication.sh

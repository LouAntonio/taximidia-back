# Backups Frios — Backblaze B2, WAL-G/PITR e Restauro

Fonte: `docker/postgres/Dockerfile` + `wal-archive.sh`, `ops/backup/` (`Dockerfile`, `backup.sh`, `entrypoint.sh`), secção `backup`/`postgres` de `docker-compose.yml`, `.env.example`.

## 1. O que corre, onde

| Peça | Onde | Periodicidade |
| :--- | :--- | :--- |
| `archive_command` (`wal-archive.sh %p` → `wal-g wal-push`) | Contentor `postgres` (imagem customizada `docker/postgres`, PostGIS 17-3.5 + binário WAL-G `3.0.10` verificado por SHA-256) | Contínuo, ao fechar cada segmento WAL (~5 min em carga normal) |
| `wal-g backup-push` (base streaming via `PGHOST=postgres`) | Serviço `backup` (profile Compose) | Diário, com o dump |
| `pg_dump --format=plain \| zstd \| age` | Serviço `backup` | Diário às `02:30` (`BACKUP_CRON`), `Africa/Luanda` |
| Ping Healthchecks.io (`/start`, sucesso, `/fail`) | `backup.sh` | Cada execução |

Destino único: bucket Backblaze B2 com **Object Lock (retenção 30 dias)**, prefixos `walg/` (WAL-G/PITR) e `pgdump/` (dumps lógicos `.sql.zst.age` + `.sha256`). O serviço só arranca explicitamente:

> Pré-requisito: rede externa `taximidia` (`make network`). Não há target `make backup` — usa-se o Compose directamente, sempre com `-f docker-compose.yml` para não carregar o override de dev.

```bash
docker compose -f docker-compose.yml --profile backup up -d --build backup
```

Sem `BACKBLAZE_B2_BUCKET`, o `archive_command` regista um aviso e **descarta** o WAL (dev local): em produção estas variáveis são obrigatórias e a ausência de objectos em `walg/` no primeiro dia é sinal de alarme.

## 2. Activação (uma vez, fora do repositório)

1. **Bucket B2:** criar bucket activando **Object Lock** (retenção mínima 30 dias no painel), anotar **endpoint** (`https://s3.<região>.backblazeb2.com`) e **região**. Criar uma *application key* limitada a esse bucket (read/write).
2. **Chave `age` do dump lógico** (na máquina do operador, nunca no servidor):
   ```bash
   age-keygen -o taximidia-backup.key   # guardar a chave PRIVADA offline/cofre
   # AGE_RECIPIENT = linha "public key: age1..." desse ficheiro
   ```
   Perder a chave privada torna os dumps `pgdump/` ilegíveis (o PITR WAL-G usa outra chave, ver ponto 3).
3. **Chave libsodium do WAL-G** (opcional mas recomendado; sem ela os objectos `walg/` ficam apenas protegidos pelo bucket privado + Object Lock):
   ```bash
   openssl rand -hex 32   # WALG_LIBSODIUM_KEY — guardar no mesmo cofre
   ```
4. **`.env` do servidor** (nunca commitado): `BACKBLAZE_B2_KEY_ID`, `BACKBLAZE_B2_APPLICATION_KEY`, `BACKBLAZE_B2_BUCKET`, `BACKBLAZE_B2_ENDPOINT`, `BACKBLAZE_B2_REGION`, `HEALTHCHECKS_IO_UUID`, `AGE_RECIPIENT`, `WALG_LIBSODIUM_KEY`, `BACKUP_CRON`, `BACKUP_RETAIN_COUNT`. Reiniciar `postgres` e `backup` após a primeira definição (o `archive_command` lê o ambiente no arranque do Postgres).
5. **Healthchecks.io:** criar check com período de 1 dia e graça de 2 h; colar o UUID. O ping de sucesso só é enviado depois de upload do dump **e** `backup-push` terminarem.

Retenção: `wal-g delete retain FULL <BACKUP_RETAIN_COUNT>` corre no fim de cada execução, mas o Object Lock recusa apagar objectos antes de 30 dias — a falha é registada como aviso e não invalida o backup. A limpeza física efectiva acontece quando a retenção do Object Lock expira; não baixar a retenção do bucket para "ajudar" o `delete`.

## 3. Verificação da primeira execução

```bash
docker compose -f docker-compose.yml --profile backup up -d --build backup postgres
docker compose -f docker-compose.yml logs -f backup postgres   # sem erros de archive/rclone/wal-g
docker compose -f docker-compose.yml exec backup wal-g wal-show
docker compose -f docker-compose.yml exec postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" \
  -c "SELECT count(*) FROM pg_stat_archiver;"   # archived_count a crescer, failed_count = 0
```

Confirmar no B2 objectos recentes em `walg/` e `pgdump/`, e o ping no Healthchecks.io. Correr já um backup fora do horário com `BACKUP_RUN_ON_START=true` (requer reiniciar o serviço `backup`).

## 4. Restauro lógico (dump `age`)

```bash
# Descarregar <ficheiro>.sql.zst.age e .sha256 do prefixo pgdump/ (rclone/B2 CLI)
sha256sum -c <ficheiro>.sql.zst.age.sha256
age -d -i taximidia-backup.key <ficheiro>.sql.zst.age | zstd -d \
  | psql -h <host> -U <user> -d <db> -v ON_ERROR_STOP=1
```

O dump é SQL plain (com `--clean --if-exists`); restaurar numa base vazia do Postgres customizado. Validar contagens/`prisma migrate status` antes de apontar a API.

## 5. Restauro PITR (WAL-G, ponto no tempo)

Na máquina de restauro, com as mesmas `BACKBLAZE_B2_*` e `WALG_LIBSODIUM_KEY` (prompt de segredos, nunca em ficheiros do repo):

```bash
wal-g backup-fetch /restore LATEST
cat >> /restore/postgresql.auto.conf <<'EOF'
restore_command = 'wal-g wal-fetch %f %p'
recovery_target_time = '2026-12-27 14:30:00+01'
EOF
touch /restore/recovery.signal
# Arrancar um Postgres (imagem docker/postgres) com PGDATA=/restore e WALG_* no ambiente;
# acompanhar logs até "recovery done", validar dados e promover:
psql -c "SELECT pg_promote();"
```

Usar sempre uma marca temporária explícita para o simulacro e parar a API antes de promover uma base restaurada em produção.

## 6. Simulacro mensal de restauro (obrigatório)

| Data | Tipo (lógico/PITR) | Destino temporário | Resultado | Notas |
| :--- | :--- | :--- | :--- | :--- |
| _preencher_ | | | | |

Passos: restauro completo (§4 ou §5) em volume temporário, `SELECT count(*)` em tabelas-chave, `npm run prisma:migrate:deploy`/`status` sem drift, destruição do volume temporário e registo na tabela.

## 7. Problemas frequentes

- **WAL não arquiva:** `WALG_S3_PREFIX` vazia = bucket por definir (ambiente lido no arranque do `postgres`); confirmar `AWS_ENDPOINT`/`AWS_REGION` do bucket e `failed_count` em `pg_stat_archiver`.
- **`backup-push` falha com `no pg_hba.conf entry for replication`:** a imagem adiciona `host replication all all scram-sha-256` via `/docker-entrypoint-initdb.d/10-walg-replication.sh`, mas só na primeira inicialização do volume. Num volume já inicializado, acrescentar essa linha a `pg_hba.conf` (secção final das regras `host`) e correr `SELECT pg_reload_conf();`.
- **`wal-g delete retain` falha:** esperado dentro da retenção Object Lock de 30 dias (§2).
- **Upload do dump falha no rclone:** provider `Backblaze` via `RCLONE_CONFIG_B2BACKUP_*`; confirmar endpoint sem path e app-key limitada ao bucket.
- **Chaves perdidas:** sem a privada `age` só resta o PITR; sem `WALG_LIBSODIUM_KEY` só restam os dumps lógicos. As duas chaves vivem no mesmo cofre, fora do servidor.

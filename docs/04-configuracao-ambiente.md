# Configuração de Ambiente

Fonte: `.env.example`, `src/config/env.validation.ts`, `docker-compose.yml`, `Caddyfile`, `Dockerfile`, `src/main.ts`, `src/app.module.ts`, `src/auth/auth.ts`, `src/notifications/*`.

## 1. Validação e timezone

`ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` em `src/app.module.ts` valida o ambiente ao arrancar com Zod (`envSchema` em `src/config/env.validation.ts`). Variáveis inválidas impedem o arranque com `Invalid environment variables: ...`.

**Todo o projecto opera em `Africa/Luanda` (UTC+1, sem DST):** `TZ` é validado com `z.literal('Africa/Luanda').default('Africa/Luanda')`, definido nos scripts de `package.json`, em `src/main.ts`, no `Dockerfile`, em todos os serviços do `docker-compose.yml` (`TZ`/`PGTZ`) e no PostgreSQL (`ALTER DATABASE ... SET timezone TO 'Africa/Luanda'` na migration `20261225120000_luanda_timezone`). Os timestamps dos logs Pino são emitidos em ISO-8601 com offset `+01:00`.

`auth.config.ts` (usado apenas pela CLI `auth generate`) lê o mesmo `Env` com valores de desenvolvimento por omissão para `BETTER_AUTH_SECRET` e `BETTER_AUTH_URL`.

## 2. Variáveis activas

| Variável | Obrigatória | Valor por omissão | Uso |
| :--- | :---: | :--- | :--- |
| `PORT` | Não | `3000` | Porta HTTP em `src/main.ts` |
| `TZ` | Não (validado) | `Africa/Luanda` | Timezone da API, scripts, contentores, Postgres e logs |
| `POSTGRES_USER` | Não | `taximidia` | `docker-compose.yml` |
| `POSTGRES_PASSWORD` | Não | `taximidia` | `docker-compose.yml` |
| `POSTGRES_DB` | Não | `taximidia` | `docker-compose.yml` |
| `DATABASE_URL` | **Sim** | — | URL `postgresql://` usada pelo `PrismaPg`, `prisma.config.ts` e `auth.config.ts` |
| `REDIS_PASSWORD` | Não | `taximidia` | Senha do Redis (`--requirepass` no `docker-compose.yml`) |
| `REDIS_URL` | Não | `redis://:taximidia@localhost:6379` | `ioredis` para throttler/health e ligação própria do BullMQ |
| `BETTER_AUTH_SECRET` | **Sim** (mín. 32 caracteres) | — | Segredo do Better Auth |
| `BETTER_AUTH_URL` | **Sim** (URL) | — | `baseURL` do Better Auth |
| `TRUSTED_ORIGINS` | Não | — | Lista separada por vírgulas; CORS em `src/main.ts` e `trustedOrigins` do Better Auth |
| `GOOGLE_CLIENT_ID` | Não | — | Activa Google OAuth em `src/auth/auth.ts` (em conjunto com o secret) |
| `GOOGLE_CLIENT_SECRET` | Não | — | Idem |
| `RESEND_API_KEY` | Não | — | Activa envio real via Resend; sem chave os e-mails são apenas logados em dev |
| `MAIL_FROM` | Não | `no-reply@taximidia.ao` | Remetente dos e-mails transaccionais |
| `R2_ACCOUNT_ID` | Não | — | Conta Cloudflare R2; deriva `https://<account>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID` | Não | — | Token de API R2 (permissões Object Read & Write nos buckets) |
| `R2_SECRET_ACCESS_KEY` | Não | — | Segredo do token R2 |
| `R2_ENDPOINT` | Não | derivado de `R2_ACCOUNT_ID` | Endpoint S3 personalizado |
| `R2_RAW_BUCKET` | Não | `raw-uploads` | Bucket privado dos uploads Direct-to-R2 |
| `R2_READY_BUCKET` | Não | `ready-media` | Bucket público via CDN (`240×80`, H.264/JPEG) |
| `R2_PUBLIC_BASE_URL` | Não | — | Base URL do CDN usada em `MediaService` para `url` do criativo |
| `R2_PRESIGN_EXPIRES_IN` | Não | `900` | Validade em segundos do URL presignado de PUT/GET |
| `MEDIA_PENDING_TTL_HOURS` | Não | `24` | Idade máxima de um upload `UPLOADING` não confirmado (cleanup) |
| `MEDIA_PROCESSING_STALE_MINUTES` | Não | `30` | Tempo sem progresso em `PROCESSING` antes de re-enfileirar |
| `MEDIA_FAILED_RAW_TTL_DAYS` | Não | `7` | Retenção do ficheiro raw de criativos `FAILED` |
| `MEDIA_RAW_RETENTION_DAYS` | Não | `15` | Retenção do ficheiro raw após `READY` (re-crop) |
| `MEDIA_DELETED_RETENTION_DAYS` | Não | `30` | Retenção de tombstones antes do purge físico (só sem campanhas) |
| `MEDIA_ORPHAN_GRACE_HOURS` | Não | `24` | Graça mínima de objectos R2 sem linha na BD antes de apagar |
| `MEDIA_CLEANUP_CRON` | Não | `0 * * * *` | Cron (Africa/Luanda) da fila `media-cleanup`; vazio desliga o scheduler |
| `CADDY_DOMAIN` | Não | `localhost` | Domínio servido pelo `Caddyfile` (TLS automático em produção) |
| `OBSERVE_APP_KEY` | Não | — | Chave do NestJS Observe; sem ela não há telemetria |
| `OBSERVE_APP_SECRET` | Não | — | Segredo do NestJS Observe |
| `BACKBLAZE_B2_*` | Serviço backup | — | Bucket B2 com Object Lock: `KEY_ID`, `APPLICATION_KEY`, `BUCKET`, `ENDPOINT` (S3), `REGION`; ver [05-backup-restauro.md](./05-backup-restauro.md) |
| `HEALTHCHECKS_IO_UUID` | Serviço backup | — | *Dead man's switch* dos backups diários |
| `AGE_RECIPIENT` | Serviço backup | — | Chave **pública** `age1...` do dump lógico; a privada nunca entra no servidor |
| `WALG_LIBSODIUM_KEY` | Serviço backup | — | Chave hex de encriptação WAL-G (opcional, recomendado) |
| `BACKUP_CRON` / `BACKUP_RETAIN_COUNT` / `BACKUP_RUN_ON_START` | Não | `30 2 * * *` / `7` / `false` | Agendamento/retenção WAL-G do serviço `backup` |

Copiar `.env.example` para `.env` e preencher `BETTER_AUTH_SECRET` (ex.: `openssl rand -base64 32`).

## 3. Serviços locais & proxy

`docker compose up -d` sobe `postgres` (imagem customizada `./docker/postgres`: PostGIS 17-3.5 + WAL-G para PITR, ver [05-backup-restauro.md](./05-backup-restauro.md)), `redis` (7-alpine com AOF e `--requirepass`), `api` (Dockerfile) e `caddy` (Caddyfile, portas 80/443). O serviço `backup` só arranca com `docker compose --profile backup up -d backup`. Apenas o Caddy publica portas no `docker-compose.yml`; o `docker-compose.override.yml` abre `127.0.0.1:5432` e `127.0.0.1:6379` para desenvolvimento local, e na Contabo deve-se usar `COMPOSE_FILE=docker-compose.yml`. O `Caddyfile` limita o corpo dos pedidos a 15 MB, envia HSTS, encaminha para `taximidia-api:3000`, preserva `X-Request-Id`, usa `encode zstd gzip` e regista logs JSON.

`/health` (liveness), `/ready` (Postgres + Redis + filas BullMQ) e `/admin/queues` (Bull Board protegido por `ADMIN`) estão disponíveis no mesmo servidor.

## 4. Bloco planeado (SD DT)

`.env.example` mantém comentadas apenas as variáveis dos serviços previstos no [SD DT](./01-system-design.md) e ainda não implementados: `MAPBOX_ACCESS_TOKEN`, `MULTICAIXA_API_KEY`. Os backups frios (Backblaze B2 + WAL-G + Healthchecks.io) já estão implementados — ver [05-backup-restauro.md](./05-backup-restauro.md).

Sem `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`, os endpoints de upload em `MediaModule` devolvem `503 Service Unavailable`.

## 5. NestJS Observe

`ObserveModule.forRoot({ appKey, appSecret, serviceId: 'taximidia', enabled: Boolean(OBSERVE_APP_KEY), http: { ignore: ['/health', '/ready'] } })` está configurado em `src/app.module.ts`, e `NestFactory.create(AppModule, { instrument: ObserveInstrument, bufferLogs: true })` em `src/main.ts`.

Sem `OBSERVE_APP_KEY` definido (em `.env` ou no ambiente) a aplicação **não envia telemetria**. Para ligar:

```bash
npx @nestjs/observe link
```

O comando pede aprovação de um código no browser (signup gratuito se necessário) e escreve o par de chaves em `.env`. Em produção, definir `OBSERVE_APP_KEY` e `OBSERVE_APP_SECRET` directamente no ambiente.

# Configuração de Ambiente

Fonte: `.env.example`, `src/config/env.validation.ts`, `docker-compose.yml`, `Caddyfile.template` (gerado para `Caddyfile.active` pelo `Makefile`), `Dockerfile`, `src/main.ts`, `src/app.module.ts`, `src/auth/auth.ts`, `src/notifications/*`, `src/settings/*`.

## 1. Validação e timezone

`ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` em `src/app.module.ts` valida o ambiente ao arrancar com Zod (`envSchema` em `src/config/env.validation.ts`). Variáveis inválidas impedem o arranque com `Invalid environment variables: ...`. Só as variáveis do env **validado** devem ser lidas no código (`ConfigService<Env, true>`); não ler `process.env` antes de o `.env` ser carregado (ex.: wiring do Observe é `forRootAsync`).

**Todo o projecto opera em `Africa/Luanda` (UTC+1, sem DST):** `TZ` é validado com `z.literal('Africa/Luanda').default('Africa/Luanda')`, definido em `src/main.ts` (`process.env.TZ ??= LUANDA_TIME_ZONE`), no `Dockerfile`, em todos os serviços do `docker-compose.yml` (`TZ`/`PGTZ`) e no PostgreSQL (`ALTER DATABASE ... SET timezone TO 'Africa/Luanda'` na migration `20261225120000_luanda_timezone`). Os timestamps dos logs Pino são emitidos em ISO-8601 com offset `+01:00` (`luandaIsoTimestamp()`).

`auth.config.ts` (usado apenas pela CLI `auth generate`) lê o mesmo `Env` com valores de desenvolvimento por omissão para `BETTER_AUTH_SECRET` e `BETTER_AUTH_URL`.

### Settings operacionais (BD > env)

Para além do env, nove valores de limpeza/retenção são editáveis em `/settings` (ADMIN + step-up) e gravados em `PlatformSetting`: o valor em BD vence, sem linha usa-se a variável env equivalente. A lista completa de chaves está em [06](./06-modulos-api.md) §7. **Segredos e infra nunca vivem na BD** — só no env.

## 2. Variáveis activas

Paridade verificada contra `envSchema` (defaults do Zod) e os defaults do Compose (indicados quando diferem):

| Variável | Obrigatória | Valor por omissão | Uso |
| :--- | :---: | :--- | :--- |
| `PORT` | Não | `3000` | Porta HTTP em `src/main.ts` |
| `TZ` | Não (validado) | `Africa/Luanda` | Timezone da API, contentores, Postgres, crons e logs |
| `LOG_LEVEL` | Não | `info` em prod (`debug` fora de prod) | Nível Pino (`logger.config.ts`; em dev é sempre `debug`) |
| `SWAGGER_ENABLED` | Não | activa fora de produção | `true`/`false` (transformado para boolean); força/oculta a Swagger UI em `/docs` também em produção |
| `POSTGRES_USER` | Não | `taximidia` | Só Compose (não está no `envSchema`) |
| `POSTGRES_PASSWORD` | Não | `taximidia` | Só Compose |
| `POSTGRES_DB` | Não | `taximidia` | Só Compose |
| `DATABASE_URL` | **Sim** | — | URL `postgresql://` (protocolo validado por regex) usada pelo `PrismaPg`, `prisma.config.ts` e `auth.config.ts`; no Compose para `api-*` é construída a partir de `POSTGRES_*` com host `postgres` |
| `REDIS_PASSWORD` | Não | `taximidia` | Senha do Redis (`--requirepass` no Compose) e do `REDIS_URL` do `.env.example` |
| `REDIS_URL` | Não | `redis://:taximidia@localhost:6379` | `ioredis` para throttler/health e ligação própria do BullMQ |
| `BETTER_AUTH_SECRET` | **Sim** (mín. 32 caracteres) | — | Segredo do Better Auth |
| `BETTER_AUTH_URL` | **Sim** (URL) | — | `baseURL` do Better Auth |
| `PUBLIC_SITE_URL` | Não | `BETTER_AUTH_URL` | Base pública do frontend nos emails (logo e CTAs); em dev `http://localhost:5173` |
| `TRUSTED_ORIGINS` | Não | — | Lista separada por vírgulas; CORS em `src/main.ts` (**só activa CORS se não-vazia**) e `trustedOrigins` do Better Auth |
| `GOOGLE_CLIENT_ID` | Não | — | Activa Google OAuth **e** OneTap em `src/auth/auth.ts` (em conjunto com o secret) |
| `GOOGLE_CLIENT_SECRET` | Não | — | Idem |
| `RESEND_API_KEY` | Não | — | Activa envio real via Resend; sem chave os e-mails são apenas registados em log |
| `MAIL_FROM` | Não | `no-reply@taximidia.ao` (Zod); `TaxiMidia <no-reply@taximidia.ao>` no `.env.example` | Remetente dos e-mails transaccionais |
| `R2_ACCOUNT_ID` | Não | — | Conta Cloudflare R2; deriva `https://<account>.r2.cloudflarestorage.com` |
| `R2_ACCESS_KEY_ID` | Não | — | Token de API R2 (permissões Object Read & Write nos buckets) |
| `R2_SECRET_ACCESS_KEY` | Não | — | Segredo do token R2 |
| `R2_ENDPOINT` | Não | derivado de `R2_ACCOUNT_ID` | Endpoint S3 personalizado |
| `R2_RAW_BUCKET` | Não | `raw-uploads` | Bucket privado dos uploads Direct-to-R2 (criativos, avatares, logos antes de processar) |
| `R2_READY_BUCKET` | Não | `ready-media` | Bucket público via CDN (`240×80`, H.264/JPEG; avatares/logos 512×512) |
| `R2_PUBLIC_BASE_URL` | Não | — | Base URL do CDN: `url` dos criativos prontos e `avatarUrl`/`logo` públicos. Sem ela, avatares/logos falham com 503 e criativos usam Presigned GET |
| `R2_PRESIGN_EXPIRES_IN` | Não | `900` | Validade em segundos do URL presignado de PUT/GET |
| `MEDIA_PENDING_TTL_HOURS` | Não | `24` | Idade máxima de um upload `UPLOADING` não confirmado (cleanup) — editável em `/settings` |
| `MEDIA_PROCESSING_STALE_MINUTES` | Não | `30` | Tempo sem progresso em `PROCESSING` antes de re-enfileirar — editável |
| `MEDIA_FAILED_RAW_TTL_DAYS` | Não | `7` | Retenção do ficheiro raw de criativos `FAILED` — editável |
| `MEDIA_RAW_RETENTION_DAYS` | Não | `15` | Retenção do ficheiro raw após `READY` (re-crop) — editável |
| `MEDIA_DELETED_RETENTION_DAYS` | Não | `30` | Retenção de tombstones antes do purge físico (só sem campanhas) — editável |
| `MEDIA_ORPHAN_GRACE_HOURS` | Não | `24` | Graça mínima de objectos R2 sem linha na BD antes de apagar — editável |
| `MEDIA_CLEANUP_CRON` | Não | `0 * * * *` | Cron (Africa/Luanda) do scheduler `media-cleanup`; vazio desliga o scheduler |
| `MAINTENANCE_CLEANUP_CRON` | Não | `0 0 * * *` | Cron (Africa/Luanda) do scheduler `midnight-cleanup` (Maintenance); vazio desliga |
| `NOTIFICATION_READ_RETENTION_DAYS` | Não | `90` | Retenção de notificações lidas (Maintenance) — editável em `/settings` |
| `NOTIFICATION_UNREAD_RETENTION_DAYS` | Não | `180` | Retenção de notificações não lidas (Maintenance) — editável |
| `GPS_POSITION_RETENTION_DAYS` | Não | `90` | Retenção de `GpsPosition` (Maintenance) — editável |
| `CADDY_DOMAIN` | Não | `localhost` | Domínio servido pelo `Caddyfile.active` (gerado de `Caddyfile.template`; TLS automático em produção) |
| `OBSERVE_APP_KEY` | Não | — | Chave do NestJS Observe; sem ela não há telemetria |
| `OBSERVE_APP_SECRET` | Não | — | Segredo do NestJS Observe |
| `BACKBLAZE_B2_*` | Serviço backup | — | Bucket B2 com Object Lock: `KEY_ID`, `APPLICATION_KEY`, `BUCKET`, `ENDPOINT` (S3), `REGION`; ver [05-backup-restauro.md](./05-backup-restauro.md) |
| `HEALTHCHECKS_IO_UUID` | Serviço backup | — | *Dead man's switch* dos backups diários |
| `AGE_RECIPIENT` | Serviço backup | — | Chave **pública** `age1...` do dump lógico; a privada nunca entra no servidor |
| `WALG_LIBSODIUM_KEY` | Serviço backup | — | Chave hex de encriptação WAL-G (opcional, recomendado) |
| `BACKUP_CRON` / `BACKUP_RETAIN_COUNT` / `BACKUP_RUN_ON_START` | Não | `30 2 * * *` / `7` / `false` | Agendamento/retenção WAL-G do serviço `backup` |

Copiar `.env.example` para `.env` e preencher `BETTER_AUTH_SECRET` (ex.: `openssl rand -base64 32`).

## 3. Serviços locais & proxy

A containerização é operada pelo **`Makefile`** da raiz (`make help`), que usa sempre `docker compose -f docker-compose.yml`. Todos os serviços comunicam **exclusivamente pela rede externa `taximidia`** (criada por `make network`; sem ela qualquer `docker compose up` falha de propósito). **Só o Caddy publica portas no host (80/443)**; Postgres, Redis, `api-blue`/`api-green` e o serviço `backup` (profile `--profile backup`, ver [05-backup-restauro.md](./05-backup-restauro.md)) não têm `ports:` — a API expõe `3000` apenas dentro da rede, por nome DNS. O `postgres` usa a imagem customizada `./docker/postgres` (PostGIS 17-3.5 + WAL-G). Não há target `make backup`: o serviço sobe com o comando Compose do doc 05.

**Deploy zero-downtime blue/green:** `make up` faz o deploy inicial na cor **blue**; `make recreate` constrói a outra cor (`taximidia-api:green`/`blue`), corre as migrations Prisma one-off, sobe a nova cor, aguarda o healthcheck `GET /ready` (HEALTHCHECK da imagem), e só então troca o upstream do Caddy e para a cor antiga (**sem a remover** — `make rollback` volta a ela). O upstream ativo vive em `Caddyfile.active` (gerado pelo Makefile a partir de `Caddyfile.template`, gitignored, tal como `.active-color`); o swap é `caddy reload` via admin `localhost:2019` **dentro do contentor Caddy** (nunca publicado), sem reiniciar o edge. Migrations durante o deploy têm de ser compatíveis com a cor antiga ainda a servir (expandir antes de contrair). Outros targets: `build/build-blue/build-green`, `swap`, `migrate`, `health CONTAINER=...`, `logs/ps/config`, `down/start/stop/restart`, `clean`.

O `Caddyfile.active` (gerado de `Caddyfile.template` pelo `Makefile`) limita o corpo dos pedidos a 15 MB, envia HSTS, preserva `X-Request-Id`, usa `encode zstd gzip` e regista logs JSON. Para desenvolvimento local, `docker compose up` sem `-f` carrega o `docker-compose.override.yml`, que abre loopback `127.0.0.1:5432`, `127.0.0.1:6379` e `127.0.0.1:3000` (api-blue); na Contabo usar o Makefile (override nunca é aplicado).

`/health` (liveness), `/ready` (Postgres + Redis + filas BullMQ) e `/admin/queues` (BullStudio protegido por `ADMIN`) estão disponíveis no mesmo servidor.

## 4. Bloco planeado (SD DT)

`.env.example` mantém comentadas apenas as variáveis dos serviços previstos no [SD DT](./01-system-design.md) e ainda não implementados: `MAPBOX_ACCESS_TOKEN`, `MULTICAIXA_API_KEY`. Os backups frios (Backblaze B2 + WAL-G + Healthchecks.io) já estão implementados — ver [05-backup-restauro.md](./05-backup-restauro.md).

Sem `R2_ACCESS_KEY_ID`/`R2_SECRET_ACCESS_KEY`, os endpoints de upload em `MediaModule` devolvem `503 Service Unavailable` (avatares/logos exigem também `R2_PUBLIC_BASE_URL`).

## 5. NestJS Observe

Em `src/app.module.ts`: `createObserveModule()` com `ObserveModule.forRootAsync` a ler o `ConfigService` já validado — `{ appKey, appSecret, serviceId: 'taximidia', enabled: Boolean(OBSERVE_APP_KEY), http: { ignore: ['/health', '/ready'] } }`. Em `src/main.ts`: `NestFactory.create(AppModule, { instrument: ObserveInstrument, bufferLogs: true })`.

Sem `OBSERVE_APP_KEY` definido (em `.env` ou no ambiente) a aplicação **não envia telemetria**. Para ligar:

```bash
npx @nestjs/observe link
```

O comando pede aprovação de um código no browser (signup gratuito se necessário) e escreve o par de chaves em `.env`. Em produção, definir `OBSERVE_APP_KEY` e `OBSERVE_APP_SECRET` directamente no ambiente. Nunca escrever as chaves em código, `.env.example` ou na BD.

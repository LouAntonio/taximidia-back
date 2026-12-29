# Módulos da API — inventário actual

Fonte: `src/app.module.ts` e `src/<modulo>/*.controller.ts` / `*.service.ts`. Todas as rotas (excepto raiz, `/health`, `/ready` e ingestão GPS do dispositivo) exigem sessão Better Auth (cookie ou `Authorization: Bearer` do `set-auth-token`). Respostas usam o envelope `{ statusCode, success, data, message }` de `src/common/response.util.ts` — **excepção deliberada**: `GET /` (probe `{ status, uptime, timestamp }`, ver `src/app.controller.ts`).

> Swagger UI em `/docs` só fora de produção ou com `SWAGGER_ENABLED=true` (ver [04](./04-configuracao-ambiente.md)). Esta página é o inventário estável; o contrato fino (schemas Zod) está em `src/<modulo>/<modulo>.schemas.ts` e no OpenAPI gerado.

## 1. Mapa de módulos (`src/app.module.ts`)

| Módulo | Papel |
| :--- | :--- |
| `CommonModule` | `RequestIdMiddleware` (`X-Request-Id` → `AsyncLocalStorage`, reutiliza header/pino ou gera UUIDv7) |
| `AuditModule` | Escrita (`AuditService.record`) e leitura escopada (`GET /audit`) de `AuditLog` |
| `SettingsModule` | Definições operacionais editáveis (`PlatformSetting`, ver §7) |
| `DashboardModule` | BFF de KPIs/séries por papel e por organização (§8) |
| `GeoModule` | `GeoRepository` PostGIS (§4) |
| `ZonesModule` | Zonas/polígonos e atribuição de viaturas (§4) |
| `FleetModule` | Viaturas, ecrãs, SIM cards, tracking e ingestão GPS de dispositivo (§3) |
| `MediaModule` | Criativos: upload R2, transcode 240×80, moderação, cleanup (§5) |
| `MaintenanceModule` | Limpeza nocturna: sessões/verificações/convites expirados, notificações e GPS antigos (§6) |
| `BetterAuthModule` | Better Auth (`/api/auth/*`) — ver [03](./03-autenticacao-rbac.md) |
| `UsersModule`, `OrganizationsModule` | Conta própria, admin, organizações, membros, convites — ver [03](./03-autenticacao-rbac.md) |
| `QueuesModule` | Filas BullMQ + BullStudio em `/admin/queues` (§2) |
| `ThrottlingModule` | Rate limit global em Redis, depois do Better Auth (§9 em [03](./03-autenticacao-rbac.md)) |
| `HealthModule` | `GET /health` (liveness) e `GET /ready` (Postgres+Redis+filas) |

Não existem módulos de `Campaigns`, `Billing`, `Huidu` nem rotas de faturas/pagamentos/payouts: esses domínios estão apenas modelados no Prisma (`Campaign`, `Invoice`, `Payment`, `PaymentProof`, `Payout`, `DeviceSyncLog`, `ProofScreenshot`, `VehicleDailyMetric`) e são lidos em contagens pelo Dashboard e pelo seed. Ver [01](./01-system-design.md) «Estado actual vs alvo».

## 2. Filas BullMQ e workers

6 filas registadas (`src/queues/queues.constants.ts`): `media-transcode`, `media-cleanup`, `huidu-dispatch`, `fleet-health`, `midnight-cleanup`, `notifications`. Job options comuns: 3 tentativas, backoff exponencial 2 s, retenção complete 24 h/10 000, fail 7 dias. `QueuesService.enqueue` propaga o `X-Request-Id` do request para o payload (sem sobrescrever um já presente).

| Fila | Worker | Agendamento |
| :--- | :--- | :--- |
| `notifications` | `EmailProcessor` (job `send-email` → Resend) | — (enfileirado) |
| `media-transcode` | `MediaTranscodeProcessor`, concorrência 2 | — (enfileirado em `complete`/`retry`) |
| `media-cleanup` | `MediaCleanupProcessor`, concorrência 1 | BullMQ scheduler `MEDIA_CLEANUP_CRON` (default horário) + passagem no arranque |
| `midnight-cleanup` | `MaintenanceCleanupProcessor`, concorrência 1 | BullMQ scheduler `MAINTENANCE_CLEANUP_CRON` (default `0 0 * * *`) + passagem no arranque |
| `huidu-dispatch` | **sem worker** | registada (também no health/BullStudio) |
| `fleet-health` | **sem worker** | registada |

Não há `@nestjs/schedule`/`@Cron` em uso (o `app.module.ts` regista-o explicitamente): o único agendamento são os dois **BullMQ Job Schedulers** acima, com `tz: 'Africa/Luanda'`; cron vazio desliga cada scheduler. A dependência `@nestjs/schedule` continua no `package.json` sem imports.

**BullStudio:** `@bullstudio/bullmq-adapter` + `@bullstudio/express` montados em `/admin/queues` (não é `@bull-board/nestjs`). Protecção própria (`bullstudio.middleware.ts`): sessão Better Auth + `User.role === 'ADMIN'` (401 sem sessão, 403 outro papel); o `protection: { type: 'disabled' }` do BullStudio não dispensa esse middleware. O `QueuesModule` ainda força um CSP permissivo só nessa rota (o script inline de config do BullStudio seria bloqueado pelo `helmet` global).

## 3. Frota (`FleetModule`, controlador sem prefixo)

Rotas: `GET/POST /vehicles`, `POST /vehicles/bundle` (viatura+ecrã+SIM numa transacção), `GET/PATCH/DELETE /vehicles/:id`, `PATCH /vehicles/:id/gps`, `GET /vehicles/options/partner-organizations`, `GET/POST/PATCH/DELETE /sim-cards`, `GET/POST/PATCH/DELETE /screens`, `POST /fleet/screens/:id/device-token`, `POST /fleet/device/gps`, `GET /fleet/tracking/vehicles`, `GET /fleet/tracking/drivers`, `GET /fleet/tracking/vehicles/:id/trajectory`.

**Escopo de leitura (`orgScope`):**

- `ADMIN`/`FLEET_MANAGER`: tudo. `MODERATOR`: viaturas/ecrãs/zonas, **sem SIM cards**. `FINANCE`: sem acesso à frota (403).
- `USER`: só a organização **ativa** se for `FLEET_PARTNER` e o utilizador for membro; `ADVERTISER` → 403; organização suspensa → 403; sem membership → lista vazia/404.
- Mutações: `@Roles(['ADMIN','FLEET_MANAGER'])`. Viatura/SIM têm de pertencer a organização `FLEET_PARTNER` não suspensa (`requirePartnerOrganization`).

**Privacidade:** `Vehicle.driverPhone` (dado pessoal, Lei APD 22/11) só é devolvido a staff de frota e a membros da própria organização parceira; outros vêem `null`. `Screen.authTokenHash` nunca é selecionado nas respostas (projecções públicas `SCREEN_PUBLIC_SELECT`/`SIM_PUBLIC_SELECT`).

**Device-GPS (sem sessão):** `POST /fleet/screens/:id/device-token` (staff) gera token aleatório de 32 bytes, guarda só o SHA-256 em `Screen.authTokenHash` e devolve o token uma vez. `POST /fleet/device/gps` (`@AllowAnonymous`) valida `deviceCode` + token (compara hash), actualiza `Vehicle.latitude/longitude/lastSeenAt`, cria `GpsPosition` no máximo a cada 30 s e marca `Screen.lastHeartbeatAt/lastSyncAt`.

**Tracking (leitura):** live = viaturas visíveis ordenadas por `lastSeenAt` desc com `hasPosition`; drivers = nomes distintos (`driverName not null`, máx. 200); trajectory = pontos `GpsPosition` entre `from`/`to` ordenados asc, com downsample por passo quando excede `maxPoints` (default 1000, máx. 5000) e `totalPoints/returnedPoints/startAt/endAt`.

**Soft delete:** ver [02](./02-arquitetura-dados.md) — apagar viatura liberta matrícula/código e desassocia o ecrã (mantém o SIM no ecrã); apagar SIM liberta `iccid` (se existir) e `phoneNumber` e desassocia do ecrã; apagar ecrã liberta `deviceCode`.

## 4. Zonas e Geo (`ZonesModule` / `GeoModule`)

`GET /zones?city=`, `GET /zones/:id`, `POST|PATCH|DELETE /zones` (ADMIN/FLEET_MANAGER), `GET /zones/:id/vehicles`, `POST /zones/:id/vehicles` (atribuir, `isPrimary` opcional desmarca as outras), `DELETE /zones/:id/vehicles/:vehicleId`. Criação/actualização valida polígono GeoJSON no PostGIS (`ST_IsValid`, `POLYGON`) via `GeoRepository.insertZone/updateZoneBoundary`; o trigger `zone_geojson_sync` mantém `Zone.geojson`.

`GET /zones/:id/vehicles`: papéis privilegiados (`ADMIN`, `FLEET_MANAGER`, `MODERATOR`) recebem viaturas atribuídas (sem `deletedAt`) + `withinPolygonCount/Ids`; restantes só agregados (`assignedCount`, `withinPolygonCount`) — sem matrículas/GPS.

`GeoRepository` (sem rotas próprias): `findVehiclesWithinRadius` (`ST_DWithin`) e `findVehiclesInZone` (`ST_Within`), ambos com `"deletedAt" IS NULL`. Não há Redis GEO em uso.

## 5. Media (`MediaModule`, `/media`)

Header de acesso: papéis (`role` global) e organização ativa (`activeOrganizationId` da sessão) decidem tudo no service — ver matriz em [03](./03-autenticacao-rbac.md) §6. Sem R2 configurado, os endpoints de upload devolvem `503`.

| Rota | Função |
| :--- | :--- |
| `POST /media/uploads` | Regista criativo `UPLOADING` e devolve Presigned PUT para `raw-uploads/{orgId}/{creativeId}.{ext}` |
| `POST /media/uploads/:id/complete` | Idempotente: valida HEAD no R2 (tamanho ≤ 100 MB, content-type), reclama `PROCESSING` (claim `updateMany`) e enfileira transcode |
| `POST /media/creatives/:id/retry` | Re-enfileira a partir de `UPLOADING`/`FAILED` (jobId distinto) |
| `GET /media/creatives` / `GET /media/creatives/:id` | Lista paginada com `statusCounts` e `url` resolvida (público `R2_PUBLIC_BASE_URL` ou Presigned GET); 404 deliberado para org alheia |
| `POST /media/creatives/:id/submit-review` | `DRAFT`/`REJECTED` + `READY` → `PENDING_REVIEW` |
| `POST /media/creatives/:id/review` | ADMIN/MODERATOR aprovam/rejeitam (motivo obrigatório ao rejeitar); notifica o autor in-app |
| `DELETE /media/creatives/:id`, `POST /media/creatives/delete-many` (1–100 ids, valida todos antes de apagar) | Soft delete com preservação de chaves partilhadas (dedupe MD5) |
| `POST /media/cleanup` (ADMIN) | Dispara o cleanup completo já (§6) |

**Transcode (worker):** descarrega do bucket raw com limite rígido de 100 MB para `/tmp`, `MediaTranscoder` via `execa` (`ffmpeg`/`ffprobe`: H.264 `-crf 23`, preset `veryfast`, `yuv420p`, 30 fps, sem áudio, `+faststart`, máx. 120 s) ou `sharp` para imagem (JPEG q85, `rotate()` EXIF primeiro); saída sempre 240×80 (+ thumbnail). Calcula MD5 do ficheiro pronto: se já existir outro criativo `READY` com o mesmo MD5, reutiliza `readyStorageKey/thumbnailKey`. No fim marca `READY`, `confirmedAt` e — repare-se — `status: PENDING_REVIEW` automaticamente.

**Cleanup (`runCleanup`, também em `POST /media/cleanup`):** sem R2 configurado não toca na BD. Por ordem: (1) uploads `UPLOADING` expirados → tombstone+destroy; (2) `PROCESSING` parado → re-enfileira ou marca `FAILED`; (3) raw de `FAILED` além da retenção → apaga objecto, mantém linha; (4) raw de `READY` além da retenção → idem (re-crop deixa de ser suportado); (5) **órfãos** nos dois buckets sem referência em `Creative`, `User.avatarKey`, `Organization.logoKey`, `ProofScreenshot.storageKey` ou `PaymentProof.storageKey`, além da graça; (6) purge físico de tombstones só sem `CampaignCreative` associado. Retenções vêm das Settings (§7) com fallback env — ver [04](./04-configuracao-ambiente.md).

Tipos/mime aceites: imagem JPEG/PNG/WebP, vídeo MP4/QuickTime (`src/media/media.schemas.ts`: `MAX_UPLOAD_BYTES = 100 MB`, `240×80`).

## 6. Notifications e Maintenance

**In-app** (`/users/me/notifications`): `GET` (lista paginada com `unreadCount`, filtros `unreadOnly`/`type`), `GET /unread-count`, `PATCH /:id/read`, `POST /read-all`. Fan-out no service: `createForUser` (1 linha/utilizador) e `createForOrganizationMembers` (1 linha/membro não apagado; org inexistente/apagada → 0). Tipos: `CAMPAIGN_REVIEW`, `CREATIVE_REVIEW`, `PAYMENT`, `FLEET_ALERT`, `SYSTEM`.

**E-mail:** `NotificationsService.enqueueEmail` → fila `notifications` → `EmailProcessor` → `ResendService`. Sem `RESEND_API_KEY`, regista aviso (em dev inclui o texto) e não envia. Templates branded em `email-template.ts` (logo, escape HTML); Better Auth e convites enfileiram por aqui — ver [03](./03-autenticacao-rbac.md).

**Maintenance (job diário):** apaga sessões/verificações expiradas, convites `pending` expirados, notificações lidas/não lidas além da retenção e `GpsPosition` além da retenção GPS. Valores efectivos via Settings com fallback env (§7).

## 7. Settings (`/settings`, ADMIN)

`GET /settings` e `PATCH /settings` (step-up: sessão fresca < 15 min ou `currentPassword`; auditoria `settings.updated` com anterior/novo). Só valores operacionais, nunca segredos. 9 definições (`settings.registry.ts`), cada uma com chave, grupo, min/max e `envName` de fallback:

| Chave | Env de fallback | Default |
| :--- | :--- | :--- |
| `media.pendingTtlHours` | `MEDIA_PENDING_TTL_HOURS` | 24 |
| `media.processingStaleMinutes` | `MEDIA_PROCESSING_STALE_MINUTES` | 30 |
| `media.failedRawTtlDays` | `MEDIA_FAILED_RAW_TTL_DAYS` | 7 |
| `media.rawRetentionDays` | `MEDIA_RAW_RETENTION_DAYS` | 15 |
| `media.deletedRetentionDays` | `MEDIA_DELETED_RETENTION_DAYS` | 30 |
| `media.orphanGraceHours` | `MEDIA_ORPHAN_GRACE_HOURS` | 24 |
| `maintenance.notificationReadRetentionDays` | `NOTIFICATION_READ_RETENTION_DAYS` | 90 |
| `maintenance.notificationUnreadRetentionDays` | `NOTIFICATION_UNREAD_RETENTION_DAYS` | 180 |
| `tracking.gpsRetentionDays` | `GPS_POSITION_RETENTION_DAYS` | 90 |

Precedência: linha em `PlatformSetting` (BD) vence; sem linha usa o env. `GET` devolve `value` + `source: 'database' | 'env'`.

## 8. Dashboard (`/dashboard`, BFF de leitura)

Query comum `?days=7..90` (default 30) e `organizationId` opcional (advertiser/partner). Resposta: `{ organization?, kpis[], series, tables, recent }` com séries preenchidas a zero nos dias em falta (datas em `Africa/Luanda`).

| Rota | Papel | Conteúdo |
| :--- | :--- | :--- |
| `GET /dashboard/admin` | ADMIN | utilizadores/orgs/viaturas/ecrãs/SIMs, pendentes moderação, eventos 7d, auditoria recente |
| `GET /dashboard/fleet` | ADMIN, FLEET_MANAGER | por estado, online, heartbeat > 15 min, SIMs a expirar 30d, métricas diárias |
| `GET /dashboard/moderation` | ADMIN, MODERATOR | criativos por estado, pendentes mais antigos, submetidos/revistos/dia |
| `GET /dashboard/finance` | ADMIN, FINANCE | faturas/comprovativos/payouts por estado e somas (série `invoiceByDay` vazia) |
| `GET /dashboard/advertiser` | org ativa `ADVERTISER` | criativos/campanhas da org, impressões no período |
| `GET /dashboard/partner` | org ativa `FLEET_PARTNER` | viaturas/ecrãs online da org, impressões e minutos online |

Para advertiser/partner: sem org ativa (query ou sessão) → 403; org de outro tipo/suspensa/apagada → 403; ADMIN dispensa membership, restantes precisam de linha em `Member`.

## 9. Audit (`GET /audit`)

Filtros: `page/pageSize`, `scope=mine|organization|global`, `organizationId`, `actorUserId`, `action`, `actionPrefix`, `targetType`, `targetId`, `from/to` (ISO). Escopo por papel (ver [03](./03-autenticacao-rbac.md) §6): ADMIN tudo (filtro de org opcional), MODERATOR/FLEET_MANAGER/FINANCE só o seu domínio + próprias acções, USER só as suas — com `scope=organization`, qualquer membro vê **toda** a actividade da organização (inclui linhas legadas `targetType=Organization` graças ao fallback por `targetId` e ao backfill). Na resposta, metadados sensíveis são removidos (`previousEmail`, `password`, `currentPassword`, `newPassword`, `token`, `secret`, `payoutAccountNumber`).

## 10. Health

`GET /health`: liveness puro (sem dependências). `GET /ready`: Postgres (`PrismaHealthIndicator`), Redis (`ping`) e as 6 filas (`waitUntilReady`). Ambos `@AllowAnonymous` + `@SkipThrottle`, fora do autoLogging do Pino e do `http.ignore` do Observe. É o endpoint do `HEALTHCHECK` da imagem Docker.

## 11. Testes destes módulos

Specs ao lado do código (`npm test`): `fleet.service`, `zones.service`, `geo.repository`, `media.service`, `media-transcode.processor`, `media-cleanup.processor`, `notifications/{service,controller,email.processor,resend.service}`, `settings.service`, `audit.service`, `maintenance.service`, `queues/{service,bullstudio.middleware}`, `redis-throttler.storage`, `config/env.validation`, `logging/logger.config`, `common/{request-id.middleware,time}`, `auth/body-parser`, `app.controller`; e2e mínimo em `test/app.e2e-spec.ts` (só `GET /`, exige BD/Better Auth completos).

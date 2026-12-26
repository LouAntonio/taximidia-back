# Auditoria do Repositório vs. SD DT

Revisão técnica da base `taximidia-back` comparada com a especificação consolidada em [`docs/01-system-design.md`](./01-system-design.md) (**SD DT**).

**Data da revisão:** 25 de dezembro de 2026  
**Estado geral:** Base estrutural muito sólida (RBAC de 2 níveis testado, UUIDv7 em toda a BD, soft delete com política de libertação de chaves `@unique`, PostGIS com triggers, Pino em `Africa/Luanda`, `RedisThrottlerStorage`, Bull Board protegido por sessão `ADMIN`, Terminus `/health` + `/ready` e `@nestjs/observe`).

---

## 1. Correções Urgentes (Antes de Avançar)

### 1.1 Renomear `prisma7.config.ts` para `prisma.config.ts`
- **Problema:** Os scripts em `package.json` executam `prisma generate`, `prisma migrate dev`, `prisma migrate deploy`, `prisma validate` e `prisma studio` sem passar `--config prisma7.config.ts`. Por omissão, o CLI do Prisma 7 procura `prisma.config.ts`.
- **Acções:**
  - [ ] Renomear `prisma7.config.ts` ➔ `prisma.config.ts`.
  - [ ] Atualizar o `COPY` no `Dockerfile` (`COPY package*.json prisma.config.ts ./`).
  - [ ] Atualizar a referência em `docs/04-configuracao-ambiente.md`.

### 1.2 Blindar Portas e Rede no `docker-compose.yml` e `Caddyfile`
- **Problema:** O `docker-compose.yml` expõe `postgres` (`5432:5432`), `redis` (`6379:6379` **sem palavra-passe**) e `api` (`3000:3000`) diretamente em `0.0.0.0`. Numa VPS Contabo na internet, o Redis sem autenticação é comprometido em minutos e a porta `3000` permite contornar o Caddy.
- **Acções:**
  - [ ] Remover `ports:` de `postgres`, `redis` e `api` no `docker-compose.yml` principal (expor apenas `caddy` nas portas `80` e `443`).
  - [ ] Criar `docker-compose.override.yml` (local dev) com bind restrito a `127.0.0.1` (`127.0.0.1:5432:5432`, `127.0.0.1:6379:6379`).
  - [ ] Adicionar senha no Redis (`--requirepass ${REDIS_PASSWORD}`) e atualizar `REDIS_URL`.
  - [ ] No `Caddyfile`, adicionar limite de corpo de pedido (`request_body { max_size 15MB }`) e header `Strict-Transport-Security`.

### 1.3 Remover Código Morto com Dependência Inexistente
- **Problema:** `src/auth/magic-link-sender.ts` importa `nodemailer`, pacote que não existe no `package.json`. O envio de magic links já funciona corretamente via `NotificationsService` (`ResendService`) em `src/auth/auth.ts`.
- **Acções:**
  - [ ] Apagar `src/auth/magic-link-sender.ts`.

### 1.4 Validar `bodyParser` do Express com `@thallesp/nestjs-better-auth`
- **Problema:** `src/main.ts` chama `NestFactory.create(AppModule, { instrument: ObserveInstrument, bufferLogs: true })` sem `bodyParser: false`, enquanto `src/auth/auth.module.ts` configura `bodyParser: { json: { limit: '2mb' } }` dentro do `AuthModule`.
- **Acções:**
  - [ ] Testar `POST /api/auth/sign-up/email` e `POST /api/auth/sign-in/email` em runtime.
  - [ ] Se houver erro de stream já lido nos endpoints `/api/auth/*`, definir `bodyParser: false` no `NestFactory.create` em `src/main.ts`.

### 1.5 Ligação Redis Dedicada para BullMQ & Limpeza de Build/Deploy
- **Problema:** `BullModule.forRootAsync` em `src/app.module.ts` reutiliza a mesma instância `ioredis` (`REDIS`) usada pelo `RedisThrottlerStorage` e `HealthModule`. No shutdown, `RedisModule.onModuleDestroy()` pode fechar o cliente antes dos workers do BullMQ encerrarem.
- **Acções:**
  - [ ] Passar configuração/URL de ligação ao `BullModule.forRootAsync` em vez da instância partilhada do `RedisModule` (deixando o BullMQ gerir o seu pool).
  - [ ] Validar no `Dockerfile` se `COPY --from=builder /app/src/generated ./src/generated` é necessária, uma vez que `tsconfig.build.json` compila `src/generated` para `dist/generated`.
  - [ ] Remover `@nestjs/mau` de `devDependencies` e o script `"deploy": "nest deploy"` caso o deploy oficial seja exclusivamente via Docker na Contabo.

---

## 2. Alinhamento Angola & Evolução do `prisma/schema.prisma`

### 2.1 Contexto de Negócio Angola (Schema, Seed e Ambiente)
- [ ] Alterar moeda por omissão em `Campaign`, `Invoice` e `Payout` de `EUR` para `AOA`.
- [ ] Atualizar `MAIL_FROM` por omissão de `no-reply@taximidia.pt` para o domínio oficial (ex.: `no-reply@taximidia.ao`).
- [ ] Atualizar `prisma/seed.ts` de dados de Lisboa/Portugal (`Centro de Lisboa`, `38.7223, -9.1393`, `MEO`, `Huidu HD-D6`, `@taximidia.pt`) para dados de Luanda/Angola (`Talatona`, `Baixa de Luanda`, `-8.8383, 13.2344`, `Unitel` / `Africell`, `Huidu HD-D16`).

### 2.2 Campos e Modelos em Falta no `prisma/schema.prisma`
- [ ] **`Zone`:** Adicionar `geojson` (`Json?` para entrega rápida ao Mapbox), `colorHex`, `dailyPriceCents` (ou `dailyPriceKz`) e tabela pivô **`VehicleZone`** (atribuição de táxis às zonas/rotas habituais).
- [ ] **`Creative`:** Adicionar campos do pipeline **R2 + FFmpeg + Huidu**:
  - `rawStorageKey`, `readyStorageKey`, `thumbnailKey`
  - `fileMd5` e `fileSizeBytes` *(obrigatórios pela API da Huidu para cache/deduplicação 4G)*
  - `width` (`240`), `height` (`80`), `cropConfigJson`, `processingStatus` (`UPLOADING`, `PROCESSING`, `READY`, `FAILED`), `processingError`.
- [ ] **`Campaign` & Segmentação:**
  - Adicionar regras `playControl` offline da Huidu: `allowedDays`, `timeWindows` (`Json`), `slotDurationSec`.
  - Criar tabela pivô **`CampaignVehicle`** (`campaignId`, `vehicleId`, `screenId`, `huiduProgramUuid`, `syncStatus`, `lastSyncAttemptAt`, `syncedAt`, `lastError`).
- [ ] **Faturação Multicaixa:** Adicionar suporte a **Multicaixa / MCX Express** (tabela `Payment` ou campos `paymentMethod`, `mcxEntity`, `mcxReference`, `gatewayTxId`, `gatewayPayload`) e `pdfUrl` em `Invoice`.
- [ ] **Rastreabilidade & *Proof-of-Play*:**
  - **`DeviceSyncLog`**: histórico de comandos enviados ao Huidu Gateway (`correlationId`, `action`, `fileMd5`, `httpStatus`, `durationMs`).
  - **`ProofScreenshot`**: capturas `/api/screenshot` guardadas no R2.
  - **`VehicleDailyMetric`**: consolidação diária de minutos online e ecrã ativo por viatura.
  - **`Notification`**: centro de notificações in-app ligado ao `Resend`.

---

## 3. Estado dos Módulos & Roadmap de Implementação

| Área do SD DT | Estado Atual | Próximo Passo |
| :--- | :--- | :--- |
| Auth + RBAC + Organizações | ~95% implementado | Apagar `magic-link-sender.ts` e validar `bodyParser` |
| Observabilidade (`Observe`, Pino, Bull Board, Terminus) | ~90% implementado | Ligar `OBSERVE_APP_KEY` e monitor externo em `/health` |
| PostGIS + Prisma 7 + Redis + Throttler | ~80% implementado | Renomear `prisma.config.ts`, blindar Compose, ajustar para `AOA` |
| `ZonesModule` (Mapbox + PostGIS) | 0% implementado | CRUD de zonas GeoJSON, validação `ST_IsValid`, contagem de carros |
| `FleetModule` (Veículos, Ecrãs, SIMs) | 0% implementado | CRUD viaturas/placas/chips + associação `VehicleZone` |
| `MediaModule` (R2 + FFmpeg `240×80` + MD5) | 0% implementado | *Presigned PUT* R2 + Worker `media-transcode` (`execa`/`ffmpeg`, `sharp`, MD5) |
| `CampaignsModule` & Moderação | 0% implementado | Orçamentação, fluxo de moderação, resolução `CampaignVehicle` + `AuditLog` |
| `BillingModule` (Multicaixa + IBAN + PDFKit) | 0% implementado | Webhook MCX, aprovação IBAN, geração de faturas PDF |
| `HuiduModule` & Workers | 0% implementado | Cliente HTTP Gateway + filas `huidu-dispatch`, `fleet-health`, `midnight-cleanup` |
| Infra Contabo + Backup Frio | ~40% implementado | Adicionar container `huidu-gateway` + agente `WAL-G/pg_dump` ➔ Backblaze B2 WORM + `Healthchecks.io` |
| CI / Testes E2E | Parcial | Garantir serviços Postgres/Redis no GitHub Actions para `test/app.e2e-spec.ts` |
# SD DT — System Design & Arquitetura Técnica (TaxiMidia)

Documento oficial da plataforma TaxiMidia: React + NestJS + Better Auth + Prisma 7 + PostgreSQL/PostGIS + Mapbox GL JS + Redis/BullMQ + Cloudflare R2 + Backblaze B2 + Resend + NestJS Observe, alojado na Contabo, sem WhatsApp e sem rastreadores físicos (sem Traccar).

> **Nota de alinhamento:** os papéis e tipos de organização abaixo seguem **o código** (`prisma/schema.prisma`, `src/auth/access-control/`), não uma versão anterior do SD DT. Consultar [03-autenticacao-rbac.md](./03-autenticacao-rbac.md). Este repo é só o backend: o que o diagrama marca como React/Mapbox, Huidu Gateway, gateway Multicaixa e PDFKit é **alvo**, não código presente — ver «Estado actual vs alvo» no fim e o inventário em [06-modulos-api.md](./06-modulos-api.md).

## 1. System Design Final (Arquitetura Consolidada)

```text
  [ Anunciantes / Parceiros de Frota ]          [ Equipa TaxiMidia ]
                        │                                            │
                        └─────────────────────┬──────────────────────┘
                                              ▼
                [ Frontend: React SPA (Cloudflare Pages) ]          <- ALVO (fora deste repo)
                  ├── Portal Anunciante (Mapbox Zonas, Cropper 3:1, Simulador LED)
                  ├── Portal Parceiro Frota (Desempenho dos seus Táxis)
                  └── Backoffice (Editor Mapbox GeoJSON, Moderação, Frota, IBAN, Bull Board)
                         │        └── @nestjs/observe-browser (Erros/Sessão UI)
                         │
        ┌────────────────┼───────────────────────┬─────────────────────────┐
        │ 1. Upload Bruto│ 2. API REST (HTTPS)   │ 3. Preview/Download     │ 4. APM / Tracing
        │ (Presigned PUT)│    + X-Request-Id     │                         │
        ▼                ▼                       ▼                         ▼
[ Cloudflare R2 ]  ┌───────────────────────────────────────────┐  [ R2 Public CDN ]  [ NestJS Observe ]
(raw-uploads)      │        CONTABO VPS (Docker Compose)       │  (ready-media)     (APM, Traces &
(expira 15d)       │  ┌─────────────────────────────────────┐  │        ▲            SQL/BullMQ Prof.)
        ▲          │  │ NestJS API (Express + Better Auth)  │  │        │
        │          │  │ + Pino (AsyncLocalStorage) + /health│  │        │
        │          │  └───┬─────────────────────────────────┘  │        │
        │          │      │                                    │        │
        │          │      ├──► [ PostgreSQL + PostGIS ]        │        │
        │          │      │    (Prisma 7 + AuditLog + Zonas)   │        │
        │          │      │          │                         │        │
        │          │      └──► [ Redis + BullMQ ]              │        │
        │          │           ├── media-transcode ────────────┼────────┘
        │          │           │   (FFmpeg/execa + Sharp+MD5)  │ (Sobe 240x80)
        │          │           ├── huidu-dispatch (sem worker) │
        │          │           ├── fleet-health (sem worker)   │
        │          │           ├── media-cleanup (horário)     │
        │          │           ├── midnight-cleanup (diário)   │
        │          │           └── notifications ──────────────┼──► [ Resend ]
        │          │                  │                        │    (Magic link/
        └──────────┼── (Baixa bruto   │ HTTP local + reqId     │     Faturas/Alertas)
                   │    100MB p/ /tmp)▼                        │
                   │         ┌───────────────────────┐         │
                   │         │ Huidu Gateway (IP)    │         │  <- ALVO (fora deste repo)
                   │         └───────────┬───────────┘         │
                   │  ┌──────────────────┴─────┐               │
                   │  │ Backup Agent          │               │
                   │  │ (WAL-G + pg_dump + age)│               │
                   │  └───────────┬────────────┘               │
                   └──────────────┼─────────────┬──────────────┘
                                  │             │ 4G LTE (B1/B3/B7/B20)
                 Dumps Encriptados│             ▼
                  + WAL (5 min)   │     [ Táxi 001 ... Táxi 250 ]
                                  ▼     (Placas Huidu HD-D16*)
                         [ Backblaze B2 ] (Baixam .mp4 ~2MB do R2 CDN)
                         (Armazenamento Frio
                          Imutável / WORM)
                                  │
                                  ▼ (Ping de confirmação)
                         [ Healthchecks.io ]
```

> **Nota de Hardware (Gate de Compra):** antes de pagar as 3 amostras da Huidu HD-D16, confirmar por escrito se o SDK privado expõe coordenadas GPS (Lat/Lng) em tempo real. Caso não exponha e exijam GPS ao vivo sem rastreador separado, a alternativa direta é a Xixun (Sysolution Y12 / Y12D) (Android 9.0 + SDK Node.js/WebSocket + GPS nativo).

### Resumo dos Fluxos de Sistema

1. **Acessos & Organizações (Better Auth):**
   - Equipa interna (`User.role` / `GlobalRole`): `ADMIN`, `MODERATOR`, `FLEET_MANAGER`, `FINANCE`, `USER`.
   - Clientes & Parceiros (`Organization.type` / `OrganizationType`): `ADVERTISER`, `FLEET_PARTNER` (**sem `AGENCY`**).
   - Membros (`MemberRole`): `owner`, `admin`, `campaign_manager`, `billing_manager`, `viewer`, `fleet_supervisor`, sujeitos à matriz de compatibilidade por tipo de organização (`src/auth/access-control/role-compatibility.ts`):
     - `ADVERTISER`: `owner`, `admin`, `campaign_manager`, `billing_manager`, `viewer`.
     - `FLEET_PARTNER`: `owner`, `admin`, `fleet_supervisor`, `viewer`.
   - Todos os IDs são UUIDv7 gerados no backend (excepções em [02](./02-arquitetura-dados.md)); `User` suporta soft delete via `deletedAt` e não permite novas sessões após apagamento.
2. **Mapas, Zonas & Gestão de Frota (100% no NestJS):**
   - Backoffice desenha os polígonos de Luanda no Mapbox (**frontend, alvo**; guardados aqui como GeoJSON + geometria PostGIS com índice GIST).
   - Cada táxi é gerido internamente (`Vehicle`, `Screen` com o SIM, `SimCard`, zonas). A segmentação por zonas habituais (`VehicleZone`) alimenta campanhas futuras; Redis GEO está **deferido para Fase 2** e depende do gate de hardware — não há `GEOADD/GEOSEARCH` no código.
3. **Mídia Sem Gargalo (R2 + FFmpeg):**
   - Upload direto do React para `raw-uploads` no R2 (Presigned PUT).
   - Worker BullMQ baixa em velocidade de datacenter, converte via `execa` (`ffmpeg`/`ffprobe`) ou `sharp` para `240×80` px (H.264, 30 fps, sem áudio), calcula `fileMd5` e `fileSize`, sobe para `ready-media` no R2 e apaga `/tmp`. Detalhe do pipeline e do cleanup: [06](./06-modulos-api.md) §5.
4. **Faturamento (Angola) & Moderação:**
   - **Alvo:** referência Multicaixa / MCX Express (webhook) ou transferência IBAN (aprovação financeira no Backoffice); faturas fiscais exigem software certificado AGT (ver [Revisão](./Revisão%20do%20SD%20DT.md) §1.1) — **PDFKit não está implementado** nem no `package.json`.
   - Hoje: moderação de criativos implementada; toda a comunicação externa (magic link, verificação/reset, convites, moderação) sai via Resend + centro de notificações in-app.
5. **Despacho & Proof-of-Play (BullMQ -> Gateway):**
   - **Alvo:** playlists segmentadas com regras offline `playControl` + `fileMd5` (deduplicação para poupar 4G). O worker `huidu-dispatch` não existe; existem os modelos (`CampaignVehicle`, `DeviceSyncLog`, `ProofScreenshot`, `VehicleDailyMetric`, `ImpressionEvent`) sem ocupação.
   - Já implementado no perímetro do ecrã: token de dispositivo e ingestão GPS anónima (`POST /fleet/device/gps`) — [06](./06-modulos-api.md) §3.
6. **Observabilidade, Rastreio & Backups Frios Imutáveis:**
   - `X-Request-Id` propagado do React ➔ NestJS (`nestjs-pino` + `AsyncLocalStorage`) ➔ BullMQ ➔ `AuditLog` (o salto para o Huidu Gateway é alvo).
   - `@nestjs/observe` + painel de filas **BullStudio** (`/admin/queues`, `@bullstudio/*` — não `@bull-board/nestjs`) + `GET /health` (liveness) e `GET /ready` (Postgres+Redis+filas, `@nestjs/terminus`).
   - Backblaze B2 recebe logs WAL a cada 5 min (WAL-G/PITR) + `pg_dump` diário encriptado com Object Lock (30 dias), vigiado pelo Healthchecks.io — ver [05](./05-backup-restauro.md). Não há pgBackRest.

## 2. Lista de Tecnologias e Serviços (e Como Serão Usados)

### Aplicação, Mapas & Base de Dados

| Tecnologia | Papel e Uso Exacto no Projecto |
| :--- | :--- |
| **React (Vite) + TanStack Query** (**alvo**, fora deste repo) | SPA dividida em **Portal Anunciante**, **Portal Parceiro de Frota** e **Backoffice**. Inclui **Cropper 3:1**, simulador LED `240×80`, centro de notificações e `@nestjs/observe-browser`. Alternativa a avaliar: MapLibre GL JS (ver [Revisão](./Revisão%20do%20SD%20DT.md) §2). |
| **Mapbox GL JS + `mapbox-gl-draw`** (**alvo**, frontend) | Renderização vetorial de Luanda, seleção interativa de zonas para anunciantes, geocoding e editor de polígonos GeoJSON no Backoffice. O backend apenas guarda/valida o GeoJSON (PostGIS) — `MAPBOX_ACCESS_TOKEN` está comentado no `.env.example`. |
| **NestJS (Express) + Zod** | Backend modular (`Audit`, `BetterAuth`, `Common`, `Dashboard`, `Fleet`, `Geo`, `Health`, `Maintenance`, `Media`, `Notifications`, `Organizations`, `Queues`, `Redis`, `Settings`, `Throttling`, `Users`, `Zones`); validação com `StandardSchemaValidationPipe`; `helmet` e `@nestjs/throttler` em Redis. Express (não NodeAdapter/Fastify) por causa do Better Auth e do BullStudio. |
| **Better Auth** | Sessões, magic link e links de verificação/reset via Resend (sem códigos `emailOTP`), plugin **Organizations** (`ADVERTISER`, `FLEET_PARTNER`) e plugin **Admin/Roles**, OneTap/Google opcionais; geração de IDs UUIDv7. Acesso via wrapper `@thallesp/nestjs-better-auth`. |
| **PostgreSQL + PostGIS + Prisma 7** | Imagem customizada `postgis/postgis:17-3.5` + WAL-G (`docker/postgres`). Configurado via `prisma.config.ts` (`@prisma/adapter-pg`, `pg`) e `prisma/schema.prisma`. Guarda negócio, geometrias GIST mantidas por triggers, `AuditLog`, IDs UUIDv7 e `deletedAt`. |
| **Redis + BullMQ** | Redis para throttler/health e ligações BullMQ (sem Redis GEO — Fase 2). BullMQ gere as 6 filas registadas (`media-transcode`, `media-cleanup`, `huidu-dispatch`, `fleet-health`, `midnight-cleanup`, `notifications`); workers reais em notifications/media-transcode/media-cleanup/midnight-cleanup; `huidu-dispatch` e `fleet-health` apenas registadas. Agendamento só por BullMQ Job Schedulers (sem `@nestjs/schedule`). |
| **FFmpeg (`execa`) + Sharp** | Worker BullMQ executa `ffmpeg`/`ffprobe` via **`execa`** (sem `fluent-ffmpeg`) para vídeos `240×80` (`libx264 -crf 23`, `veryfast`, 30 fps, sem áudio) + **`sharp`** para imagens + `node:crypto` para MD5. |

### Armazenamento, Backup Frio, Hardware, Mensageria & Observabilidade

| Serviço / Ferramenta | Papel e Uso Exacto no Projecto |
| :--- | :--- |
| **Cloudflare Pages** (**alvo**) | Alojamento do frontend React com CDN e SSL (uso comercial gratuito). |
| **Cloudflare R2** | `@aws-sdk/client-s3`: bucket `raw-uploads` (privado, expira em 15 dias) e `ready-media` (público via CDN com egress grátis para os táxis). Sem credenciais, uploads devolvem `503`. |
| **Backblaze B2** | **Armazenamento frio isolado da Base de Dados** com **Object Lock (WORM 30 dias)** para impedir eliminação acidental ou maliciosa. |
| **WAL-G + `pg_dump` + `age`** | Envia WAL contínua (5 min / PITR) + dump diário comprimido (`zstd`) e encriptado (`age`) para o Backblaze B2. Sem pgBackRest. |
| **Healthchecks.io** | *Dead man's switch* para vigiar a execução pontual dos backups no B2 e crons críticos. |
| **Huidu Gateway Service** (**alvo**, não implementado) | Serviço em Docker na Contabo (IP fixo) ligando os táxis 4G ao NestJS via HTTP/JSON *(ou `realtimeServer` Node.js / WebSocket se escolherem Xixun Y12)*. Hoje só existe a fila `huidu-dispatch` sem worker e o token/ingestão GPS por ecrã. |
| **Resend** | Envia todos os e-mails (magic link, verificação/reset, convites, moderação). Sem `RESEND_API_KEY` os e-mails são apenas registados em log. PDF/faturas fiscais: **não implementado** (alvo AGT, ver Revisão §1.1). |
| **Gateway Multicaixa (AppyPay / Proxypay)** (**alvo**, não implementado) | Referências Multicaixa / MCX Express com webhook (complementado por validação manual de comprovativo IBAN). Hoje só o modelo `Payment` (com `gatewayTxId` único) e o comentário no `.env.example` (`MULTICAIXA_API_KEY`). |
| **NestJS Observe + Pino + BullStudio + Terminus** | **`@nestjs/observe`** (tracing APM, SQL `pg`, BullMQ), **`nestjs-pino`** (logs JSON com `X-Request-Id` e timestamps de Luanda), **BullStudio** (`@bullstudio/*` em `/admin/queues`, ADMIN) e **`@nestjs/terminus`** (`GET /health` e `GET /ready`). |

## 3. Infraestrutura (Contabo) e Custos Estimados

> Os valores abaixo são **estimativas do SD DT original (~31-12-2025)** e incluem serviços ainda não implementados. Correções e custos omitidos estão em [Revisão do SD DT](./Revisão%20do%20SD%20DT.md) §3.1 (ex.: tecto diário do Resend Free, preço B2 fora do free tier, pausa diária do Observe Free, SPOF da VPS única, custos AGT/hardware) — revalidar preços antes de orçar.

### Especificação da VPS (Contabo)

- **Servidor Recomendado (Produção até 250+ carros):** Contabo Cloud VPS 20 — 6 vCPU, 12 GB RAM, 100 GB NVMe (escolher sempre NVMe) — €8,95/mês ($9,50 USD/mês).
  - *(Opção mínima apenas para piloto das 3 amostras: Cloud VPS 10 — 4 vCPU, 8 GB RAM, 75 GB NVMe por €4,95/mês ($5,50 USD/mês)).*
- **Região:** Alemanha / União Europeia (EU) — sem taxa adicional de localização ($0).
- **Regras operacionais:**
  - Taxa única de setup na 1.ª fatura mensal (~€5–€10, isenta em planos anuais).
  - Proxy reverso **Caddy** (`Caddyfile.template` → `Caddyfile.active`, SSL automático via `CADDY_DOMAIN`); bloquear portas 5432 (Postgres) e 6379 (Redis) na firewall externa; testar o restauro do Backblaze B2 mensalmente.

### Tabela de Custos Mensais Estimados (em USD)

Considerando Lançamento (100 carros) e Escala (250 carros, 500 anúncios novos/mês de 30s com bruto de 100 MB):

| Item de Infraestrutura / Serviço | Lançamento (100 Carros) | Escala (250 Carros / 500 Vídeos) | Observações |
| :--- | :---: | :---: | :--- |
| **Contabo Cloud VPS 20** *(6 vCPU, 12 GB RAM, 100 GB NVMe)* | **$9,50 / mês** *(ou $5,50 no VPS 10)* | **$9,50 / mês** | Corre NestJS + FFmpeg + Huidu Gateway + PostGIS + Redis |
| **Cloudflare Pages** *(Frontend React)* | **$0,00 / mês** | **$0,00 / mês** | Uso comercial gratuito |
| **Mapbox GL JS** *(Mapas + Geocoding)* | **$0,00 / mês** | **$0,00 / mês** | Grátis até 50.000 loads e 100.000 geocodes/mês |
| **Cloudflare R2** *(Mídia bruta 15d + vídeos prontos CDN)* | **$0,00 / mês** | **$0,00 a $0,76 / mês** | Egress = $0; 10 GB grátis cobrem os vídeos finais (~2 MB cada) |
| **Backblaze B2** *(Backups frios BD + Object Lock)* | **$0,00 / mês** | **$0,00 / mês** | **10 GB sempre grátis** (dumps comprimidos ocupam ~1–5 GB) |
| **Resend** *(E-mails transaccionais, Faturas, Alertas)* | **$0,00 / mês** | **$0,00 a $20,00 / mês** | Grátis até 3.000 e-mails/mês; Pro ($20) até 50.000/mês |
| **NestJS Observe + Healthchecks.io + Monitor Externo** | **$0,00 / mês** | **$0,00 a $29,00 / mês** | Free: 300k eventos/mês (3d retenção); Pro ($29): 30d + log streaming + alertas |
| **Domínio (`.ao` / `.com`)** | **~$3,00 / mês** *(amortizado)* | **~$3,00 / mês** | DNS grátis na Cloudflare |
| **TOTAL MENSAL DE NUVEM / SOFTWARE** | **~$12,50 / mês** | **~$12,50 a $62,26 / mês** | **Começa a ~$12,50/mês; $62 só quando escalar Resend Pro + Observe Pro!** |

### Custos Operacionais Externos (Fora da Nuvem)

1. **Cartões SIM 4G nos Táxis (Unitel / Africell):** ~0,5 GB a 1 GB/mês por viatura (vídeos comprimidos a ~2 MB + deduplicação por MD5).
2. **Gateway Multicaixa (AppyPay / Proxypay):** comissão percentual apenas sobre pagamentos recebidos.

## 4. Estado Actual vs Alvo

O que está **implementado neste repositório** face ao SD DT (alvo de arquitectura):

| Área | Implementado hoje | Alvo SD DT |
| :--- | :--- | :--- |
| Base de dados | PostgreSQL + PostGIS `17-3.5` (imagem customizada com WAL-G), Prisma 7, 11 migrations (init/PostGIS+triggers, timezone Luanda, domínio Luanda/media, lifecycle media, avatar users, perfil org, logo org, audit+settings, backfill audit, frota SIM-no-ecrã, ICCID opcional) | O próprio SD DT devia dizer PG 17 + PostGIS 3.5 (ver Revisão) |
| IDs | UUIDv7 gerados no backend em todas as tabelas com id (`@default(uuid(7))` + `advanced.database.generateId`), incluindo `X-Request-Id`; excepções: `AuditLog.targetId`, `PlatformSetting.key`, joins compostas | — |
| Soft delete | `deletedAt` em 11 modelos (`User`, `Organization`, `Vehicle`, `SimCard`, `Screen`, `Zone`, `Creative`, `Campaign`, `Invoice`, `PaymentProof`, `Payout`), com libertação de unicidade `:deleted:<id>`; `User` não abre sessão após apagamento | — |
| Autenticação | Better Auth (email/password com verificação obrigatória, Google/OneTap opcionais, magic link enfileirado via Resend, bearer assinado, admin, organizations) com RBAC de dois níveis; `UsersModule` (conta/sessões/avatar/admin) e `OrganizationsModule` (membros/convites/perfis/logo) implementados. Password policy 8–128 com letra+número, step-up 15 min | Resend para todos os e-mails |
| Geoespacial | `GeoRepository` com `ST_DWithin`, `ST_Within`, `ST_GeomFromGeoJSON` e índices GiST; CRUD de zonas + atribuição de viaturas | Mapbox GL JS no frontend; Redis GEO deferido (Fase 2) |
| Frota & tracking | CRUD completo `Vehicle`/`Screen`/`SimCard` (SIM no ecrã), bundle viatura+ecrã+SIM, tracking live/condutores/trajecto, token de dispositivo e ingestão GPS anónima com rate-limit 30 s | Huidu Gateway + despacho de playlists (alvo) |
| Observabilidade | `@nestjs/observe` (opcional, `forRootAsync`), `nestjs-pino` JSON com `X-Request-Id`/Luanda e redaction, `@nestjs/throttler` com storage Redis, BullStudio em `/admin/queues` (ADMIN), `/health` e `/ready` (`@nestjs/terminus` + Postgres/Redis/6 filas) | `@nestjs/observe-browser` no frontend |
| Mensageria & agendamento | Redis (`ioredis`) + `@nestjs/bullmq`: workers de e-mail (Resend), media-transcode, media-cleanup (horário) e midnight-cleanup/Maintenance (diário), ambos por BullMQ Job Scheduler; `huidu-dispatch`/`fleet-health` só registadas. **Sem** `@nestjs/schedule` em uso | Workers de domínio (Huidu, fleet-health) |
| Dashboard/Settings/Audit APIs | BFF `/dashboard/*` por papel/org, `/settings` ADMIN+step-up sobre `PlatformSetting` (9 chaves, BD > env), `GET /audit` escopado com sanitização de metadados | — |
| Infraestrutura | `Caddyfile.template` + `Makefile` (deploy blue/green zero-downtime: build, migrate one-off, healthcheck `/ready`, reload do Caddy, rollback), `Dockerfile` (com `ffmpeg`/`curl`, Node 24), `docker-compose.yml` (Postgres custom, Redis, api-blue/green, Caddy, serviço `backup` com profile) numa única rede externa `taximidia` — só o Caddy publica portas (80/443); `TZ=Africa/Luanda` em scripts, contentores, Postgres e logs | Deploy na Contabo |
| Mídia | `MediaModule` implementado (R2 presigned PUT/GET, transcodificação FFmpeg/Sharp 240×80 com deduplicação MD5, moderação, `media-cleanup` horário com retenção/purge/órfãos) | — |
| Campanhas & pagamentos | **Não implementado** (modelos `Campaign*`, `Invoice`, `Payment`, `PaymentProof`, `Payout` apenas; seed e dashboard lêem-nos) | Multicaixa/MCX Express, faturas AGT, repasses, Proof-of-Play |
| Backups frios | Implementado: `pg_dump` diário `zstd`+`age` e WAL-G/PITR para Backblaze B2 (Object Lock), vigiado por Healthchecks.io — ver [05-backup-restauro.md](./05-backup-restauro.md) | — |

**Roles e organizações:** prevalecem sempre os valores do código — `GlobalRole` (`ADMIN`, `MODERATOR`, `FLEET_MANAGER`, `FINANCE`, `USER`), `OrganizationType` (`ADVERTISER`, `FLEET_PARTNER`) e `MemberRole` (`owner`, `admin`, `campaign_manager`, `billing_manager`, `viewer`, `fleet_supervisor`). Não existe `AGENCY`.

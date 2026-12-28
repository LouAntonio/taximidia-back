# SD DT — System Design & Arquitetura Técnica (TaxiMidia)

Documento oficial da plataforma TaxiMidia: React + NestJS + Better Auth + Prisma 7 + PostgreSQL/PostGIS + Mapbox GL JS + Redis/BullMQ + Cloudflare R2 + Backblaze B2 + Resend + NestJS Observe, alojado na Contabo, sem WhatsApp e sem rastreadores físicos (sem Traccar).

> **Nota de alinhamento:** os papéis e tipos de organização abaixo seguem **o código** (`prisma/schema.prisma`, `src/auth/access-control/`), não uma versão anterior do SD DT. Consultar [03-autenticacao-rbac.md](./03-autenticacao-rbac.md) e a secção «Estado actual vs alvo» no fim deste documento.

## 1. System Design Final (Arquitetura Consolidada)

```text
  [ Anunciantes / Parceiros de Frota ]          [ Equipa TaxiMidia ]
                        │                                            │
                        └─────────────────────┬──────────────────────┘
                                              ▼
                [ Frontend: React SPA (Cloudflare Pages) ]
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
 (expira 15d)      │  ┌─────────────────────────────────────┐  │        ▲            SQL/BullMQ Prof.)
        ▲          │  │ NestJS API (Express + Better Auth)  │  │        │
        │          │  │ + Pino (AsyncLocalStorage) + /health│  │        │
        │          │  └───┬─────────────────────────────────┘  │        │
        │          │      │                                    │        │
        │          │      ├──► [ PostgreSQL + PostGIS ]        │        │
        │          │      │    (Prisma 7 + AuditLog + Zonas)   │        │
        │          │      │          │                         │        │
        │          │      └──► [ Redis + Redis GEO + BullMQ ]  │        │
        │          │           ├── media-transcode ────────────┼────────┘
        │          │           │   (FFmpeg/execa + Sharp+MD5)  │ (Sobe 240x80)
        │          │           ├── huidu-dispatch              │
        │          │           ├── fleet-health (5m)           │
        │          │           ├── media-cleanup (horário)     │
        │          │           └── notifications ──────────────┼──► [ Resend ]
        │          │                  │                        │    (Magic link/
        └──────────┼── (Baixa bruto   │ HTTP local + reqId     │     Faturas/Alertas)
                   │    100MB p/ /tmp)▼                        │
                   │         ┌───────────────────────┐         │
                   │         │ Huidu Gateway (IP)    │         │
                   │         └───────────┬───────────┘         │
                   │  ┌──────────────────┴─────┐               │
                   │  │ Backup Agent          │               │
                   │  │ (WAL-G/pgBackRest +    │               │
                   │  │  pg_dump + age/gpg)    │               │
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
   - Todos os IDs são UUIDv7 gerados no backend; `User` suporta soft delete via `deletedAt` e não permite novas sessões após apagamento.
2. **Mapas, Zonas & Gestão de Frota (100% no NestJS):**
   - Backoffice desenha os polígonos de Luanda no Mapbox (guardados como GeoJSON + geometria PostGIS com índice GIST).
   - Cada táxi é gerido internamente (`Vehicle`, `Screen`, `SimCard`, zonas de campanha). A segmentação de campanhas funciona pelas zonas habituais associadas a cada viatura (e alimenta o Redis GEO caso o SDK da placa entregue coordenadas GPS).
3. **Mídia Sem Gargalo (R2 + FFmpeg):**
   - Upload direto do React para `raw-uploads` no R2 (Presigned PUT).
   - Worker BullMQ baixa em velocidade de datacenter, converte via `execa` (`ffmpeg`/`ffprobe`) ou `sharp` para `240×80` px (H.264, 30 fps, sem áudio, ~2 MB), calcula `fileMd5` e `fileSize`, sobe para `ready-media` no R2 e apaga `/tmp`.
4. **Faturamento (Angola) & Moderação:**
   - Referência Multicaixa / MCX Express (webhook) ou transferência IBAN (aprovação financeira no Backoffice); faturas PDF geradas com `pdfkit`.
   - Toda a comunicação externa (magic link, verificação/reset, moderação, faturas, alertas técnicos) sai via Resend + centro de notificações in-app.
5. **Despacho & Proof-of-Play (BullMQ -> Gateway):**
   - Playlists segmentadas enviadas com regras offline `playControl` + `fileMd5` (deduplicação para poupar 4G).
   - Rastreio por `DeviceSyncLog`, capturas visuais via `/api/screenshot` (`ProofScreenshot`) e consolidação diária (`VehicleDailyMetric`).
6. **Observabilidade, Rastreio & Backups Frios Imutáveis:**
   - `X-Request-Id` propagado do React ➔ NestJS (`nestjs-pino` + `AsyncLocalStorage`) ➔ BullMQ ➔ Huidu Gateway ➔ `AuditLog`.
   - APM, tracing distribuído (HTTP ➔ SQL pg ➔ BullMQ) e erros de browser centralizados no `@nestjs/observe` + painel de filas Bull Board (`/admin/queues`) + endpoint `GET /health` (`@nestjs/terminus`).
   - Backblaze B2 recebe logs WAL a cada 5 min (WAL-G/pgBackRest para PITR) + `pg_dump` diário encriptado com Object Lock (30 dias), vigiado pelo Healthchecks.io.

## 2. Lista de Tecnologias e Serviços (e Como Serão Usados)

### Aplicação, Mapas & Base de Dados

| Tecnologia | Papel e Uso Exato no Projeto |
| :--- | :--- |
| **React (Vite) + TanStack Query** | SPA dividida em **Portal Anunciante**, **Portal Parceiro de Frota** e **Backoffice**. Inclui **Cropper 3:1**, simulador LED `240×80`, centro de notificações e `@nestjs/observe-browser`. |
| **Mapbox GL JS + `mapbox-gl-draw`** | Renderização vetorial de Luanda, seleção interativa de zonas para anunciantes, Geocoding de endereços e editor de polígonos GeoJSON no Backoffice. |
| **NestJS (Express) + Zod** | Backend modular (`Auth`, `Zones`, `Media`, `Fleet`, `Campaigns`, `Huidu`, `Billing`, `Notifications`, `Audit`); validação com `StandardSchemaValidationPipe`; proteção com `helmet` e `@nestjs/throttler`. |
| **Better Auth** | Sessões, magic link e links de verificação/reset via Resend (sem códigos `emailOTP`), plugin **Organizations** (`ADVERTISER`, `FLEET_PARTNER`) e plugin **Admin/Roles**; geração de IDs UUIDv7. |
| **PostgreSQL + PostGIS + Prisma 7** | Imagem `postgis/postgis:17-3.5` em dev (`16-3.4` previsto no SD original). Configurado via `prisma.config.ts` (`@prisma/adapter-pg`, `pg`) e `prisma/schema.prisma`. Guarda negócio, geometrias `GIST` (mantidas por triggers), `AuditLog`, IDs `UUID` (UUIDv7) e `deletedAt` nas entidades de domínio. |
| **Redis + Redis GEO + BullMQ** | **Redis** guarda telemetria quente e coordenadas `GEOADD`/`GEOSEARCH`. **BullMQ** gere as 6 filas registadas (`media-transcode`, `media-cleanup`, `huidu-dispatch`, `fleet-health`, `midnight-cleanup`, `notifications`); `midnight-cleanup` está apenas registada, sem worker (a limpeza nocturna futura), enquanto `media-cleanup` corre de hora a hora. |
| **FFmpeg (`execa`) + Sharp** | Worker BullMQ executa binários `ffmpeg`/`ffprobe` via **`execa`** (sem `fluent-ffmpeg`) para vídeos `240×80` + **`sharp`** para imagens + `node:crypto` para `MD5`. |

### Armazenamento, Backup Frio, Hardware, Mensageria & Observabilidade

| Serviço / Ferramenta | Papel e Uso Exato no Projeto |
| :--- | :--- |
| **Cloudflare Pages** | Alojamento do frontend React com CDN e SSL (uso comercial gratuito). |
| **Cloudflare R2** | `@aws-sdk/client-s3`: bucket `raw-uploads` (privado, expira em 15 dias) e `ready-media` (público via CDN com egress grátis para os táxis). |
| **Backblaze B2** | **Armazenamento frio isolado da Base de Dados** com **Object Lock (WORM 30 dias)** para impedir eliminação acidental ou maliciosa. |
| **WAL-G / pgBackRest + `pg_dump` + `age`** | Envia WAL contínua (5 min / PITR) + dump diário comprimido (`zstd`) e encriptado para o Backblaze B2. |
| **Healthchecks.io** | *Dead man's switch* para vigiar a execução pontual dos backups no B2 e crons críticos. |
| **Huidu Gateway Service** | Serviço em Docker na Contabo (IP fixo) ligando os táxis 4G ao NestJS via HTTP/JSON *(ou `realtimeServer` Node.js / WebSocket se escolherem Xixun Y12)*. |
| **Resend + PDFKit** | **Resend** envia todos os e-mails (magic link, verificação/reset, moderação, faturas, alertas técnicos). **PDFKit** gera faturas e relatórios *Proof-of-Play* leves em PDF. |
| **Gateway Multicaixa (AppyPay / Proxypay)** | Referências Multicaixa / MCX Express com webhook (complementado por validação manual de comprovativo IBAN). |
| **NestJS Observe + Pino + Bull Board + Terminus** | **`@nestjs/observe`** (tracing APM, SQL `pg`, BullMQ, profiler), **`nestjs-pino`** (logs JSON com `X-Request-Id`), **`@bull-board/nestjs`** (`/admin/queues`) e **`@nestjs/terminus`** (`GET /health` para monitor externo). |

## 3. Infraestrutura (Contabo) e Custos Estimados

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
| Base de dados | PostgreSQL + PostGIS `17-3.5`, Prisma 7, migration inicial com PostGIS/triggers + migration de timezone `Africa/Luanda` (`ALTER DATABASE ... SET timezone`) | PostgreSQL 16 + PostGIS 3.4 |
| IDs | UUIDv7 gerados no backend em todas as tabelas (`@default(uuid(7)) @db.Uuid` + `advanced.database.generateId` no Better Auth), incluindo `X-Request-Id` | — |
| Soft delete | `deletedAt` em `User` + `Organization` + 9 entidades de domínio (11 modelos no total); `User` não abre sessão após apagamento | — |
| Autenticação | Better Auth (email/password, Google OAuth, magic link enfileirado via Resend, bearer, admin, organizations) com RBAC de dois níveis conforme o código; `UsersModule` e `OrganizationsModule` implementados. Sem senha usa-se **Magic Link** e links de verificação/reset via Resend (sem códigos `emailOTP`) | Resend para todos os e-mails |
| Geoespacial | `GeoRepository` com `ST_DWithin`, `ST_Within`, `ST_GeomFromGeoJSON` e índices GiST | Mapbox GL JS + `mapbox-gl-draw` no frontend |
| Observabilidade | `@nestjs/observe` (opcional), `nestjs-pino` JSON com `X-Request-Id` e timestamps de Luanda, `@nestjs/throttler` com storage Redis, Bull Board em `/admin/queues` (RBAC `ADMIN`), `/health` e `/ready` (`@nestjs/terminus` + Postgres/Redis/BullMQ) | `@nestjs/observe-browser` no frontend |
| Mensageria | Redis (`ioredis`), `@nestjs/bullmq` com as 6 filas registadas (`media-transcode`, `media-cleanup`, `huidu-dispatch`, `fleet-health`, `midnight-cleanup`, `notifications`); workers implementados de e-mail (Resend) e de media (transcode/cleanup), restantes apenas registados; `@nestjs/schedule` | Workers de domínio (Huidu, limpeza nocturna) |
| Infraestrutura | `Caddyfile.template` + `Makefile` (deploy blue/green zero-downtime: build, migrate one-off, healthcheck `/ready`, reload do Caddy, rollback), `Dockerfile` (com `ffmpeg`/`curl`) e `docker-compose.yml` (Postgres, Redis, api-blue/green, Caddy, serviço `backup` com profile) numa única rede externa `taximidia` — só o Caddy publica portas (80/443); `TZ=Africa/Luanda` em scripts, contentores, Postgres e logs | Deploy na Contabo |
| Mídia | `MediaModule` implementado (R2 presigned PUT/GET, transcodificação FFmpeg/Sharp 240×80 com deduplicação MD5, `media-cleanup` horário com retenção/purge) | — |
| Pagamentos | Ainda não implementado | Multicaixa/MCX Express, PDFKit, repasses |
| Backups frios | Implementado: `pg_dump` diário `zstd`+`age` e WAL-G/PITR para Backblaze B2 (Object Lock), vigiado por Healthchecks.io — ver [05-backup-restauro.md](./05-backup-restauro.md) | — |

**Roles e organizações:** prevalecem sempre os valores do código — `GlobalRole` (`ADMIN`, `MODERATOR`, `FLEET_MANAGER`, `FINANCE`, `USER`), `OrganizationType` (`ADVERTISER`, `FLEET_PARTNER`) e `MemberRole` (`owner`, `admin`, `campaign_manager`, `billing_manager`, `viewer`, `fleet_supervisor`). Não existe `AGENCY`.

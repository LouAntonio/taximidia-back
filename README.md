# TaxiMidia Backend

Backend da plataforma TaxiMidia: **NestJS 12 + Better Auth + Prisma 7 + PostgreSQL/PostGIS + Redis/BullMQ**, com media em Cloudflare R2 (transcode FFmpeg/Sharp 240×80), e-mails via Resend, BullStudio, e backups frios WAL-G/pg_dump para Backblaze B2. Alvo de arquitetura em [`docs/01-system-design.md`](./docs/01-system-design.md); inventário de módulos e rotas em [`docs/06-modulos-api.md`](./docs/06-modulos-api.md).

A documentação completa está em [`docs/`](./docs/README.md): dados (02), autenticação/RBAC (03), ambiente (04), backup/restauro (05) e módulos da API (06). O OpenAPI em runtime está em `GET /docs` (Swagger UI) **apenas fora de produção ou com `SWAGGER_ENABLED=true`**.

## Stack e módulos reais

`Audit`, `BetterAuth`, `Common`, `Dashboard` (BFF por papel/org), `Fleet` (viaturas/ecrãs/SIM/tracking), `Geo`, `Health`, `Maintenance` (cleanup diário), `Media`, `Notifications` (in-app + e-mail), `Organizations`, `Queues`, `Redis`, `Settings` (valores operacionais em BD com fallback env), `Throttling`, `Users`, `Zones`. **Não existem** módulos de campanhas/faturação/Huidu neste backend — só modelos Prisma e filas registadas sem worker (`huidu-dispatch`, `fleet-health`); ver `docs/01` «Estado actual vs alvo» e `docs/06` §§1–2.

Pré-requisitos: Node.js 24 (imagem Docker e CI), Docker Compose para dev local com dados.

## Setup

```bash
npm install
cp .env.example .env   # preencher valores reais; ver docs/04-configuracao-ambiente.md
npm run prisma:generate
```

Base de dados local (PostGIS 17-3.5 + Redis, portas só no `docker-compose.override.yml` de dev):

```bash
make network                       # rede externa taximidia (obrigatória)
docker compose up -d               # postgres + redis (dev)
npm run prisma:migrate:deploy      # ou npm run prisma:migrate em desenvolvimento
npm run db:seed                    # dados dev (utilizadores/orgs/zonas de demonstração — nunca em produção)
npm run start:dev
```

Comandos úteis:

```bash
npm run start:dev        # watch (lê .env)
npm run start:prod       # node dist/main
npm run build            # nest build
npm run test             # unitários (Jest, specs ao lado do código)
npm run test:e2e         # e2e mínimo de GET / (exige app completa/BD)
npm run typecheck
npm run lint:check       # oxlint type-aware
npm run lint             # oxlint --fix
npm run format:check
npm run cipipe           # generate + lint + format + typecheck + test + build
npm run prisma:validate
npm run prisma:studio
```

O timezone oficial é `Africa/Luanda` em todo o lado (processo, logs, crons BullMQ, Postgres, contentores) — ver `docs/04` §1.

## Deployment

Produção via Docker Compose + `Makefile` (blue/green zero-downtime, Caddy como único serviço com portas 80/443 na rede externa `taximidia`):

```bash
make network   # uma vez
make up        # deploy inicial (blue)
make recreate  # build + migrate one-off + healthcheck /ready + swap Caddy + rollback disponível
make rollback  # volta à cor anterior (imagem preservada)
```

Detalhes, backups (serviço `backup` com profile) e restauro: [`docs/04-configuracao-ambiente.md`](./docs/04-configuracao-ambiente.md) §3 e [`docs/05-backup-restauro.md`](./docs/05-backup-restauro.md).

## Observabilidade

Traces/erros/logs ao [NestJS Observe](https://observe.nestjs.com) via `OBSERVE_APP_KEY`/`OBSERVE_APP_SECRET` no `.env`; sem chave, **não há telemetria**. Para ligar uma vez:

```bash
npx @nestjs/observe link
```

aprovando o código no browser; as chaves são escritas no `.env` pelo comando. Nunca escreva as chaves manualmente nem em código/dados.

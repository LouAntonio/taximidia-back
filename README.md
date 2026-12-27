# TaxiMidia Backend

Backend da plataforma TaxiMidia (NestJS + Better Auth + Prisma + PostgreSQL/PostGIS + Redis/BullMQ), alinhado ao System Design em [`docs/01-system-design.md`](./docs/01-system-design.md).

A documentação técnica completa está em [`docs/`](./docs/README.md) — arquitectura e dados, RBAC/autenticação e configuração de ambiente. A API está documentada em runtime no Swagger UI: `GET /docs`.

## Setup

```bash
npm install
cp .env.example .env   # preencher valores reais; ver docs/04-configuracao-ambiente.md
npm run prisma:generate
```

Comandos úteis:

```bash
# desenvolvimento (watch) / produção
npm run start:dev
npm run start:prod

# testes unitários e e2e
npm run test
npm run test:e2e

# qualidade
npm run typecheck
npm run lint:check
npm run build
```

O timezone oficial do projeto é `Africa/Luanda` (a app força-o por omissão em `src/main.ts`).

## Deployment

O deployment de produção corre via Docker/Coolify/Caddy — ver `Dockerfile`, `docker-compose.yml` e a documentação em `docs/`.

## Observability

A app reporta traces, erros, logs e métricas ao [NestJS Observe](https://observe.nestjs.com) via `OBSERVE_APP_KEY`/`OBSERVE_APP_SECRET` no `.env`. Sem chave definida, não é enviado telemetria. Para ligar, executar uma vez:

```bash
npx @nestjs/observe link
```

e aprovar o código apresentado no browser; as chaves são escritas no `.env` automaticamente pelo comando.

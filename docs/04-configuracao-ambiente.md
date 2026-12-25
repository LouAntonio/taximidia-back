# Configuração de Ambiente

Fonte: `.env.example`, `src/config/env.validation.ts`, `docker-compose.yml`, `src/main.ts`, `src/app.module.ts`, `src/auth/auth.ts`, `src/auth/magic-link-sender.ts`.

## 1. Validação

`ConfigModule.forRoot({ isGlobal: true, validate: validateEnv })` em `src/app.module.ts` valida o ambiente ao arrancar com Zod (`envSchema` em `src/config/env.validation.ts`). Variáveis inválidas impedem o arranque com `Invalid environment variables: ...`.

`auth.config.ts` (usado apenas pela CLI `auth generate`) lê o mesmo `Env` com valores de desenvolvimento por omissão para `BETTER_AUTH_SECRET` e `BETTER_AUTH_URL`.

## 2. Variáveis activas

| Variável | Obrigatória | Valor por omissão | Uso |
| :--- | :---: | :--- | :--- |
| `PORT` | Não | `3000` | Porta HTTP em `src/main.ts` |
| `POSTGRES_USER` | Não | `taximidia` | `docker-compose.yml` |
| `POSTGRES_PASSWORD` | Não | `taximidia` | `docker-compose.yml` |
| `POSTGRES_DB` | Não | `taximidia` | `docker-compose.yml` |
| `DATABASE_URL` | **Sim** | — | URL `postgresql://` usada pelo `PrismaPg`, `prisma7.config.ts` e `auth.config.ts` |
| `BETTER_AUTH_SECRET` | **Sim** (mín. 32 caracteres) | — | Segredo do Better Auth |
| `BETTER_AUTH_URL` | **Sim** (URL) | — | `baseURL` do Better Auth |
| `TRUSTED_ORIGINS` | Não | — | Lista separada por vírgulas; CORS em `src/main.ts` e `trustedOrigins` do Better Auth |
| `GOOGLE_CLIENT_ID` | Não | — | Activa Google OAuth em `src/auth/auth.ts` (em conjunto com o secret) |
| `GOOGLE_CLIENT_SECRET` | Não | — | Idem |
| `SMTP_HOST` | Não | — | Se ausente, magic link é apenas registado no console |
| `SMTP_PORT` | Não | `587` | Porta SMTP (465 ⇒ `secure: true`) |
| `SMTP_USER` / `SMTP_PASSWORD` | Não | — | Autenticação SMTP |
| `MAIL_FROM` | Não | `no-reply@taximidia.pt` | Remetente do magic link |
| `OBSERVE_APP_KEY` | Não | `'YOUR_APP_KEY'` | Chave do NestJS Observe |
| `OBSERVE_APP_SECRET` | Não | `'YOUR_APP_SECRET'` | Segredo do NestJS Observe |

Copiar `.env.example` para `.env` e preencher `BETTER_AUTH_SECRET` (ex.: `openssl rand -base64 32`).

## 3. Bloco planeado (SD DT)

`.env.example` mantém comentadas as variáveis dos serviços previstos no [SD DT](./01-system-design.md) e ainda não implementados: `RESEND_API_KEY`, `MAPBOX_ACCESS_TOKEN`, `REDIS_URL`, `CLOUDFLARE_R2_*`, `BACKBLAZE_B2_*`, `MULTICAIXA_API_KEY`, `HEALTHCHECKS_IO_UUID`.

## 4. NestJS Observe

`ObserveModule.forRoot({ appKey, appSecret, serviceId: 'taximidia' })` está configurado em `src/app.module.ts`, e `NestFactory.create(AppModule, { instrument: ObserveInstrument })` em `src/main.ts`.

Sem `OBSERVE_APP_KEY` definido (em `.env` ou no ambiente) a aplicação **não envia telemetria**. Para ligar:

```bash
npx @nestjs/observe link
```

O comando pede aprovação de um código no browser (signup gratuito se necessário) e escreve o par de chaves em `.env`. Em produção, definir `OBSERVE_APP_KEY` e `OBSERVE_APP_SECRET` directamente no ambiente.

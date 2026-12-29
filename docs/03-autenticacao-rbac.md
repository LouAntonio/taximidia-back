# Autenticação & Controlo de Acesso (RBAC)

Fonte: `src/auth/auth.ts`, `src/auth/auth.module.ts`, `src/auth/session.ts`, `src/auth/access-control/*`, `prisma/schema.prisma`, `src/users/*`, `src/organizations/*`, `src/notifications/*`, `src/queues/bullstudio.middleware.ts`, `src/settings/*`, `src/media/media.service.ts`, `src/fleet/fleet.service.ts`, `src/zones/zones.service.ts`, `src/dashboard/*`.

> **Regra:** roles e tipos de organização seguem **o código**, não o SD DT. Não existe `AGENCY`.

## 1. Better Auth

`createAuth(prisma, config, notifications?, audit?)` em `src/auth/auth.ts` configura:

- **Adapter:** `prismaAdapter(prisma, { provider: 'postgresql' })`. Montado via `@thallesp/nestjs-better-auth` (`BetterAuthModule`, controller global em `/api/auth/*`), com `bodyParser` JSON/urlencoded limitado a **2mb**.
- **Autenticação:** email/password, Google OAuth opcional (quando `GOOGLE_CLIENT_ID`+`GOOGLE_CLIENT_SECRET` definidos; nesse caso também activa o plugin `oneTap`) e magic link (`POST /api/auth/sign-in/magic-link`). Magic link e emails de verificação/reset são enfileirados na fila `notifications` do BullMQ (`sendAuthEmail`, com `jobId` dedupado por hash do URL) e enviados via `ResendService` com template branded (`email-template.ts`); sem `RESEND_API_KEY`, o URL/conteúdo é apenas registado nos logs. Sem `NotificationsService` (CLI), o mesmo aviso vai para `console.warn`.
- **`PUBLIC_SITE_URL`:** `siteUrl = PUBLIC_SITE_URL ?? BETTER_AUTH_URL` — base dos CTAs de email e do convite (`${siteUrl}/app/convites?convite=<id>`).
- **Verificação de email:** `emailAndPassword.requireEmailVerification: true` e `emailVerification.sendOnSignIn: true`. O email/password exige verificação; utilizadores que entram/criam conta com Google ficam verificados pelo provedor. A mudança de email (`user.changeEmail.enabled`, `POST /api/auth/change-email`) envia confirmação para o **novo** endereço e só aplica a troca após confirmação.
- **Password reset:** `POST /api/auth/request-password-reset` / `POST /api/auth/reset-password` (Better Auth) com email enfileirado por `sendResetPassword`; `onPasswordReset` regista auditoria (`user.passwordResetCompleted`), `revokeSessionsOnPasswordReset: true` e envia aviso «senha alterada» ao utilizador.
- **Account linking:** `account.accountLinking.enabled: true` **sem** `trustedProviders` forçados. Vínculo Google é feito por fluxo explícito (`/users/me/accounts/link`) ou por match já verificado pelo provedor; não há confiança cega em email.
- **Plugins:** `bearer({ requireSignature: true })`, `oneTap()` (só com Google), `admin(...)`, `organization(...)`, `magicLink(...)`.
- **IDs:** `advanced.database.generateId: () => generateUuidV7()` — UUIDv7 em todas as tabelas do Better Auth.
- **Sessões:** `cookieCache: { enabled: false }`, `expiresIn=7d`, `updateAge=24h`, `freshAge=15m`. `databaseHooks.session.create.before` bloqueia a abertura de sessão quando `User.deletedAt` está preenchido.
- **`User.role`:** campo adicional `GlobalRole` (`input: false`, `defaultValue: 'USER'`); `databaseHooks.user.create.before` força `role: 'USER'` na criação.
- **`User.deletedAt` / `User.avatarKey`:** campos adicionais `date`/`string`, opcionais, `input: false`, `returned: false` (a API expõe `avatarUrl` resolvido a partir de `avatarKey`).

## 2. Nível global — `User.role` (`GlobalRole`)

Definido em `enum GlobalRole` e aplicado pelo plugin `admin` com `globalAc` / `globalRoles` / `adminRoles: [...staffGlobalRoles]`. O recurso do painel de filas chama-se **`queueDashboard`** (não `bullBoard`):

| Papel | Permissões (`globalStatement`) |
| :--- | :--- |
| `ADMIN` | `user` (read, create, update, delete, ban), `staff` (read, manage), `creative` (read, review, reject), `campaign` (read, review, reject), `vehicle` / `screen` / `simCard` / `zone` (read, create, update, delete), `invoice` (read, create, update), `paymentProof` (read, review, reject), `payout` (read, create, approve, pay), `queueDashboard` (read, manage), `settings` (read, update), `auditLog` (read) |
| `MODERATOR` | `creative`, `campaign` (read, review, reject); `vehicle`, `screen`, `zone`, `auditLog` (read) |
| `FLEET_MANAGER` | `vehicle`, `screen`, `simCard`, `zone` (read, create, update, delete); `auditLog` (read) |
| `FINANCE` | `invoice` (read, create, update); `paymentProof` (read, review, reject); `payout` (read, create, approve, pay); `auditLog` (read) |
| `USER` | Sem permissões globais — o poder vem da organização (`Member.role`) |

`staffGlobalRoles = ['ADMIN', 'MODERATOR', 'FLEET_MANAGER', 'FINANCE']`.

`allowUserToCreateOrganization`: apenas `user.role === 'USER' || user.role === 'ADMIN'`.

## 3. Nível organização — `Organization.type` e `Member.role`

`enum OrganizationType`: `ADVERTISER`, `FLEET_PARTNER` (campo adicional `type` no schema da organização no Better Auth, `input: true`, `defaultValue: 'ADVERTISER'`).

`enum MemberRole` e permissões (`organizationAc` / `organizationRoles`):

| Papel | `organization` | `member` | `invitation` | `auditLog` | `campaign` | `creative` | `invoice` | `payment` | `fleet` | `report` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `owner` | read, update, delete | read, create, update, delete | create, cancel | read | read, create, update, delete | read, create, update, delete | read, pay | read, create | read, update | read |
| `admin` | read, update | read, create, update, delete | create, cancel | read | read, create, update, delete | read, create, update, delete | read, pay | read, create | read, update | read |
| `campaign_manager` | — | — | — | — | read, create, update | read, create, update | — | — | — | read |
| `billing_manager` | — | — | — | — | — | — | read, pay | read, create | — | read |
| `fleet_supervisor` | — | — | — | — | — | — | — | — | read | read |
| `viewer` | read | — | — | — | read | read | — | — | read | read |

Atenção: os mapas devolvidos pela API (`GET /users/me/permissions`, permissões da org) são **derivados** destas declarações (`permissions-map.ts`), nunca cópias manuais.

### Compatibilidade por tipo de organização

`isMemberRoleAllowedForOrganizationType` (`role-compatibility.ts`), aplicada nos hooks `beforeAddMember` e `beforeUpdateMemberRole` do Better Auth e validada também nas camadas Nest (`Users`/`Organizations`):

| Tipo de organização | `MemberRole` permitidos |
| :--- | :--- |
| `ADVERTISER` | `owner`, `admin`, `campaign_manager`, `billing_manager`, `viewer` |
| `FLEET_PARTNER` | `owner`, `admin`, `fleet_supervisor`, `viewer` |

`beforeCreateOrganization` rejeita qualquer `organization.type` fora de `ADVERTISER` / `FLEET_PARTNER`; `afterCreateOrganization` regista `org.created` em auditoria. Convites de organização são enviados pelo hook `sendInvitationEmail` (email branded via fila, se houver `NotificationsService`).

## 4. Protecção do BullStudio

`/admin/queues` usa BullStudio (`@bullstudio/bullmq-adapter` + `@bullstudio/express`, **não** `@bull-board/nestjs`). A protecção é um middleware Express próprio (`bullStudioAuthMiddleware` em `src/queues/bullstudio.middleware.ts`, montado em `src/queues/queues.module.ts`): resolve a sessão com `authService.api.getSession({ headers })` (cookie ou bearer do Better Auth) e exige `ADMIN` em `User.role` — `401` sem sessão, `403` com outro papel. A opção `protection: { type: 'disabled' }` do BullStudio **não** substitui este middleware (é apenas para o BullStudio não montar a sua própria protecção por cima). O módulo força ainda um CSP próprio só nesta rota (script inline de config do BullStudio vs `helmet` global). Não usa basic auth.

## 5. Módulo Users (`/users/me` e `/admin/users`)

`UsersModule` (`src/users/*`) complementa os endpoints nativos do Better Auth (`/api/auth/*`) com regras do produto, auditoria e respostas saneadas. Envelope `formatResponse` em tudo.

### Conta própria (`/users/me`, sessão obrigatória)

- `GET /users/me` — perfil + `avatarUrl` resolvido, organizações, contas ligadas, contagem de sessões activas e convites pendentes.
- `PATCH /users/me` — actualiza o nome.
- `POST /users/me/change-email` — pede mudança de email (Better Auth envia confirmação para o novo email). Step-up.
- `POST /users/me/send-verification-email` — reenvia verificação.
- `POST /users/me/change-password` — exige senha actual; actualiza o hash `credential` e revoga outras sessões por omissão (`revokeOtherSessions=true`).
- `POST /users/me/set-password` — define senha para contas OAuth sem senha local (falha se já existir).
- `POST /users/me/step-up` — verifica `currentPassword` e regista `user.stepUpVerified` (não cria sessão nova; a «frescura» continua a medir-se por `session.createdAt < 15m`).
- `GET /users/me/accounts`, `POST /users/me/accounts/link`, `POST /users/me/accounts/unlink` — gestão de contas Google; não permite remover a única conta de acesso.
- `GET /users/me/sessions`, `POST /users/me/sessions/revoke`, `POST /users/me/sessions/revoke-others` — sessões activas com metadados de dispositivo (`User-Agent` parseado em `user-agent.ts`: browser/SO/tipo/label) e marcação da sessão actual.
- `GET /users/me/permissions` — `{ global: { role, isStaff, permissions }, organization: { activeOrganizationId, activeRole, permissions, memberships[] }, capabilities }`, derivado de `access-control/permissions-map.ts` (ex.: `canManageUsers`, `canReviewCreative/Campaign`, `canManageFleet/Finance`, `canViewAuditLog`).
- `GET /users/me/organizations`, `POST /users/me/organizations/active` (define `activeOrganizationId` na sessão; `null` limpa), `POST /users/me/organizations/:id/leave` (owner único protegido).
- `GET /users/me/invitations`, `POST /users/me/invitations/:id/accept|reject` — convites pendentes **para o email do utilizador**; aceitar valida a compatibilidade tipo/papel.
- `POST /users/me/avatar/uploads`, `POST /users/me/avatar/confirm`, `DELETE /users/me/avatar` — avatar via R2 (`raw` → Sharp 512×512 JPEG → `ready`), máx. 5 MB, JPEG/PNG/WebP; requer R2 configurado **e** `R2_PUBLIC_BASE_URL` (senão 503/400 com mensagem própria); actualiza `User.avatarKey`/`User.image` e apaga o objecto anterior.
- `DELETE /users/me` — soft-delete da própria conta (exige senha actual quando existe conta `credential`); revoga sessões e liberta o email (`email:deleted:<id>`).

### Administração (`/admin/users`, papel global ADMIN)

- `GET /admin/users` — listagem paginada com filtros `search`, `role`, `banned`, `deleted`, `emailVerified`, `provider` (`credential|google`), `hasActiveSession`, `createdFrom/createdTo` (ISO) e ordenação `sortBy`/`sortOrder`.
- `GET /admin/users/:id` — detalhe com organizações, contas, convites emitidos, contagens e auditoria recente.
- `POST /admin/users` / `PATCH /admin/users/:id` — criação/actualização administrativa. A **password é opcional** na criação: contas sem senha entram por magic link/Google e definem a própria depois.
- `POST /admin/users/:id/change-email` — troca administrativa imediata (`emailVerified=false`) e revoga sessões.
- `POST /admin/users/:id/set-role` — altera papel global; não permite auto-demotion nem remover o último ADMIN.
- `POST /admin/users/:id/ban` / `unban` — bloqueio/desbloqueio (Better Auth admin API; ban aceita `reason`/`expiresInSeconds`).
- `POST /admin/users/:id/set-password` — redefine senha e revoga sessões.
- `GET /admin/users/:id/sessions`, `POST /admin/users/:id/sessions/revoke`, `POST /admin/users/:id/sessions/revoke-all`.
- `POST /admin/users/:id/soft-delete` / `restore` — soft-delete/restauro com protecção do último ADMIN (e do próprio actor); restore só se o email original estiver livre.

Todas as mutações sensíveis registam `AuditLog` (`user.*`) e tentam notificar o utilizador por email (best-effort, fila de notificações; `UsersService.notify`).

## 6. Módulo Organizations (`/organizations` e `/admin/organizations`)

`OrganizationsModule` complementa o Better Auth organization plugin com regras de negócio, auditoria (`org.*`) e perfis por tipo. Regras transversais: organização apagada/suspensa é tratada por `requireOrg`/`requireActiveOrg`; gestão (PATCH, perfil, logo, membros) exige membership com papel de manager (`owner`/`admin` via `requireOrgManager`), salvo leitura para qualquer membro e administração global para `ADMIN`.

### Tipos e papéis

- Tipos: `ADVERTISER`, `FLEET_PARTNER`.
- Papéis de membro: `owner`, `admin`, `campaign_manager`, `billing_manager`, `fleet_supervisor`, `viewer`.
- Compatibilidade tipo/papel é validada na camada Nest e nos hooks Better Auth (§3).

### Self-service (`/organizations/:id`)

- `GET /organizations/:id` — detalhe, membros, convites pendentes, onboarding.
- `PATCH /organizations/:id` — dados comuns (nome, slug, logo URL, billingEmail, phone, taxId, endereço). Step-up.
- `PUT /organizations/:id/profile` — perfil comum + perfil por tipo (`advertiserProfile`/`fleetProfile` dentro de `Organization.profile`), com `markOnboardingComplete` opcional. Step-up.
- `GET /organizations/:id/profile` — perfil comum + `advertiserProfile`, `advertiserBilling`, `fleetProfile`, `fleetPayout` (**`payoutAccountNumber` removido, só `payoutAccountNumberMasked`**) + estado de onboarding calculado.
- `PUT /organizations/:id/advertiser/billing-profile` — billing profile `ADVERTISER` (`legalName`, `taxId`, `billingEmail`, endereço, `poNumber`/`invoiceNotes`). Step-up.
- `PUT /organizations/:id/fleet/payout-profile` — payout profile `FLEET_PARTNER` (`payoutMethod: BANK|MULTICAIXA|MOBILE_MONEY`, beneficiário, conta, banco; fica `verificationStatus: PENDING_VERIFICATION`, sem integração de payout real). Step-up.
- `POST /organizations/:id/logo/uploads|confirm` / `DELETE /organizations/:id/logo` — logo via R2 (máx. 5 MB, JPEG/PNG/WebP → Sharp 512×512 JPEG em `ready`, prefixo `org-logos/{orgId}/` validado na confirmação). Step-up na confirmação/apagamento.
- `GET /organizations/:id/permissions` — permissões do utilizador **nesta** organização (mapa derivado de `organizationRoles`).
- `GET /organizations/:id/members`, `POST /organizations/:id/members/invite`, `PATCH /organizations/:id/members/:memberId/role`, `DELETE /organizations/:id/members/:memberId` (step-up nestas mutações; owner único protegido).
- `POST /organizations/:id/ownership/transfer` — transferência de owner (step-up, transaccional).
- `GET /organizations/:id/invitations`, `POST /organizations/:id/invitations/:invitationId/cancel|resend`.

### Administração (`/admin/organizations`, ADMIN)

- `GET /admin/organizations` — filtros `type`, `status` (`active|suspended|deleted`), `search`, paginação/ordenação (`createdAt|name|slug`).
- `GET/PATCH /admin/organizations/:id`.
- `POST /admin/organizations/:id/suspend|unsuspend|soft-delete|restore` (soft-delete liberta o slug; suspend aceita `reason`).

## 7. Outros controlos por módulo (resumo; detalhe em [06](./06-modulos-api.md))

- **Settings (`/settings`, ADMIN):** leitura livre para ADMIN; escrita com step-up (`SettingsService.requireStepUp`, mesma regra 15 min/`currentPassword`) e auditoria `settings.updated`. Chaves e precedência BD > env em [06](./06-modulos-api.md) §7.
- **Audit (`GET /audit`):** escopo por papel global — ADMIN tudo; MODERATOR só `Creative/Campaign` (+`media.*`) e próprias acções; FLEET_MANAGER só `Vehicle/Screen/SimCard/Zone` e próprias; FINANCE só `Invoice/PaymentProof/Payout`, `org.billingProfileUpdated`/`org.payoutProfileUpdated` e próprias; USER só as suas. `scope=mine` força «só minhas»; `scope=organization` + `organizationId` (sendo membro) mostra **toda** a atividade da organização, incluindo linhas legadas resolvidas por `targetId`. Metadados sensíveis são removidos da resposta.
- **Dashboard:** ADMIN; ADMIN+FLEET_MANAGER; ADMIN+MODERATOR; ADMIN+FINANCE nas variantes staff; advertiser/partner exigem org ativa do tipo certo (membro ou ADMIN) — matriz completa em [06](./06-modulos-api.md) §8.
- **Fleet:** leituras com `orgScope` (staff todo; MODERATOR sem SIMs; FINANCE proibido; USER só `FLEET_PARTNER` ativa com membership, ADVERTISER/suspensa → 403); mutações `ADMIN|FLEET_MANAGER`; `driverPhone` mascarado fora do escopo; ingestão de dispositivo anónima com token por ecrã.
- **Media:** leitura global só ADMIN/MODERATOR (`creative: read`); escrita cross-org **só ADMIN** — FLEET_MANAGER/FINANCE bloqueados, restantes utilizadores só na org ativa `ADVERTISER` com `owner|admin|campaign_manager`; revisão (approve/reject) só ADMIN/MODERATOR. 404 deliberado para criativo de outra organização (UUIDv7 é temporal, não confirmar existência alheia).
- **Zones:** CRUD/atribuições `ADMIN|FLEET_MANAGER`; `GET /zones/:id/vehicles` devolve agregados a quem não é privilegiado (sem matrículas/GPS).

## 8. Rate limiting, sessões e política de senha

- Global: `RedisThrottlerGuard` (registado **depois** do `BetterAuthModule`) conta por `user.id` quando autenticado ou por IP anónimo, com contadores em Redis (`RedisThrottlerStorage`), limite por omissão **100 pedidos / 60 s**.
- Específico (Nest `@Throttle`): limites mais baixos em mutações sensíveis de `/users/me`, `/admin/users`, `/organizations`, `/admin/organizations` e `/media` (senha/email/link/unlink/sessões/avatar/logo/delete/ban/role/restore/uploads/retry/cleanup, etc.).
- Sessão (Better Auth): `expiresIn=7d`, `updateAge=24h`, `freshAge=15m`, `cookieCache` desligado.
- Step-up: sessão fresca (< 15 min) **ou** `currentPassword` (conta `credential`); contas OAuth-only sem senha local exigem reautenticação recente. Implementado em `UsersService`, `OrganizationsService` e `SettingsService` (`requireStepUp` em cada um).
- Password policy (schemas Nest **e** Better Auth): mín. 8, máx. 128, pelo menos 1 letra e 1 número; `revokeSessionsOnPasswordReset=true`.
- `/health` e `/ready` usam `@SkipThrottle()`. `helmet()` protege cabeçalhos e `trust proxy = 1` (atrás do Caddy); o CORS só é activado se `TRUSTED_ORIGINS` for não-vazio (`main.ts`), com a mesma lista como `trustedOrigins` do Better Auth.

## 9. Testes

Specs cobrindo este domínio (Jest ao lado do código, `npm test`):

- `src/auth/access-control/access-control.spec.ts` — permissões globais/organização e matriz tipo×papel.
- `src/auth/access-control/permissions-map.spec.ts` — mapas derivados das declarações.
- `src/auth/body-parser.spec.ts` — limites do body parser do Better Auth.
- `src/users/users.service.spec.ts`, `src/users/user-agent.spec.ts` — regras de conta/admin, step-up, soft-delete/restore, parser de User-Agent.
- `src/organizations/organizations.service.spec.ts`, `organizations.schemas.spec.ts` — membros/convites/perfis/ownership, schemas Zod.
- `src/audit/audit.service.spec.ts`, `src/settings/settings.service.spec.ts`, `src/fleet/fleet.service.spec.ts`, `src/zones/zones.service.spec.ts`, `src/media/media.service.spec.ts` (+processors), `src/notifications/*` — escopos e regras dos módulos em [06](./06-modulos-api.md) §7.

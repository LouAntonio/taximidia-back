# Autenticação & Controlo de Acesso (RBAC)

Fonte: `src/auth/auth.ts`, `src/auth/auth.module.ts`, `src/auth/access-control/*`, `prisma/schema.prisma`, `src/notifications/*`, `src/queues/bull-board.middleware.ts`.

> **Regra:** roles e tipos de organização seguem **o código**, não o SD DT. Não existe `AGENCY`.

## 1. Better Auth

`createAuth(prisma, config, notifications?, audit?)` em `src/auth/auth.ts` configura:

- **Adapter:** `prismaAdapter(prisma, { provider: 'postgresql' })`.
- **Autenticação:** email/password, Google OAuth (opcional, quando `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` estão definidos) e magic link (`POST /api/auth/sign-in/magic-link`). Magic link e emails de verificação/reset são enfileirados na fila `notifications` do BullMQ e enviados via `ResendService` (em dev sem `RESEND_API_KEY`, o URL é apenas registado nos logs).
- **Verificação de email:** `emailAndPassword.requireEmailVerification: true` e `emailVerification.sendOnSignIn: true`. O email/password exige verificação; utilizadores que entram/criam conta com Google ficam verificados pelo provedor. A mudança de email (`POST /api/auth/change-email`) envia confirmação para o **novo** endereço e só aplica a troca após confirmação.
- **Password reset:** `POST /api/auth/request-password-reset` / `POST /api/auth/reset-password` (Better Auth) com email enfileirado por `sendResetPassword`; `onPasswordReset` revoga as sessões activas do utilizador.
- **Account linking:** `account.accountLinking.enabled: true` sem `trustedProviders` forçados. Vínculo Google é feito por fluxo explícito (`/users/me/accounts/link`) ou por match já verificado pelo provedor; não há confiança cega em email.
- **Plugins:** `bearer({ requireSignature: true })`, `admin(...)`, `organization(...)`, `magicLink(...)`.
- **IDs:** `advanced.database.generateId: () => generateUuidV7()` — UUIDv7 em todas as tabelas do Better Auth.
- **Sessões:** `cookieCache: { enabled: false }`. `databaseHooks.session.create.before` bloqueia a abertura de sessão quando `User.deletedAt` está preenchido.
- **`User.role`:** campo adicional `GlobalRole` (`input: false`, `defaultValue: 'USER'`); `databaseHooks.user.create.before` força `role: 'USER'` na criação.
- **`User.deletedAt`:** campo adicional `date`, opcional, `input: false`, `returned: false`.
- **`User.avatarKey`:** chave R2 do avatar confirmado (`ready-media/avatars/...`), opcional, `input: false`, `returned: false` (a API expõe `avatarUrl` resolvido).

## 2. Nível global — `User.role` (`GlobalRole`)

Definido em `enum GlobalRole` e aplicado pelo plugin `admin` com `globalAc` / `globalRoles` / `adminRoles: [...staffGlobalRoles]`.

| Papel | Permissões (`globalStatement`) |
| :--- | :--- |
| `ADMIN` | `user` (read, create, update, delete, ban), `staff` (read, manage), `creative` (read, review, reject), `campaign` (read, review, reject), `vehicle` / `screen` / `simCard` / `zone` (read, create, update, delete), `invoice` (read, create, update), `paymentProof` (read, review, reject), `payout` (read, create, approve, pay), `bullBoard` (read, manage), `settings` (read, update), `auditLog` (read) |
| `MODERATOR` | `creative`, `campaign` (read, review, reject); `vehicle`, `screen`, `zone`, `auditLog` (read) |
| `FLEET_MANAGER` | `vehicle`, `screen`, `simCard`, `zone` (read, create, update, delete); `auditLog` (read) |
| `FINANCE` | `invoice` (read, create, update); `paymentProof` (read, review, reject); `payout` (read, create, approve, pay); `auditLog` (read) |
| `USER` | Sem permissões globais — o poder vem da organização (`Member.role`) |

`staffGlobalRoles = ['ADMIN', 'MODERATOR', 'FLEET_MANAGER', 'FINANCE']`.

`allowUserToCreateOrganization`: apenas `user.role === 'USER' || user.role === 'ADMIN'`.

## 3. Nível organização — `Organization.type` e `Member.role`

`enum OrganizationType`: `ADVERTISER`, `FLEET_PARTNER` (campo adicional `type` no schema da organização no Better Auth, `input: true`, `defaultValue: 'ADVERTISER'`).

`enum MemberRole` e permissões (`organizationAc` / `organizationRoles`):

| Papel | `organization` | `member` | `campaign` | `creative` | `invoice` | `payment` | `fleet` | `report` |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `owner` | read, update, delete | read, create, update, delete | read, create, update, delete | read, create, update, delete | read, pay | read, create | read, update | read |
| `admin` | read, update | read, create, update, delete | read, create, update, delete | read, create, update, delete | read, pay | read, create | read, update | read |
| `campaign_manager` | — | — | read, create, update | read, create, update | — | — | — | read |
| `billing_manager` | — | — | — | — | read, pay | read, create | — | read |
| `fleet_supervisor` | — | — | — | — | — | — | read | read |
| `viewer` | read | — | read | read | read | — | read | read |

### Compatibilidade por tipo de organização

`isMemberRoleAllowedForOrganizationType` (`role-compatibility.ts`), aplicada nos hooks `beforeAddMember` e `beforeUpdateMemberRole`:

| Tipo de organização | `MemberRole` permitidos |
| :--- | :--- |
| `ADVERTISER` | `owner`, `admin`, `campaign_manager`, `billing_manager`, `viewer` |
| `FLEET_PARTNER` | `owner`, `admin`, `fleet_supervisor`, `viewer` |

`beforeCreateOrganization` rejeita qualquer `organization.type` fora de `ADVERTISER` / `FLEET_PARTNER`.

## 4. Protecção do Bull Board

`/admin/queues` usa um middleware Express (`bullBoardAuthMiddleware`) que resolve a sessão com `authService.api.getSession({ headers })` (cookie ou bearer do Better Auth) e exige `ADMIN` em `User.role`: `401` sem sessão, `403` com outro papel. Não usa basic auth.

## 5. Módulo Users (/users/me e /admin/users)

UsersModule (src/users/*) complementa os endpoints nativos do Better Auth (/api/auth/*) com regras do produto, auditoria e respostas saneadas.

### Conta própria (/users/me, sessão obrigatória)

- GET /users/me — perfil + organizações, contas ligadas, contagem de sessões activas e convites pendentes.
- PATCH /users/me — actualiza nome.
- POST /users/me/change-email — pede mudança de email (Better Auth envia confirmação para o novo email).
- POST /users/me/send-verification-email — reenvia verificação.
- POST /users/me/change-password — exige senha actual; actualiza hash credential e revoga outras sessões por omissão.
- POST /users/me/set-password — define senha para contas OAuth sem senha local (falha se já existir).
- GET /users/me/accounts / POST /users/me/accounts/link / POST /users/me/accounts/unlink — gestão de contas Google; não permite remover a única conta de acesso.
- GET /users/me/sessions / POST /users/me/sessions/revoke / POST /users/me/sessions/revoke-others — sessões activas com metadados de dispositivo (User-Agent parseado) e marcação da sessão actual.
- POST /users/me/avatar/uploads / POST /users/me/avatar/confirm / DELETE /users/me/avatar — avatar via R2 (aw-uploads/avatars/{userId}/{uuid} -> processamento Sharp 512×512 JPEG -> eady-media/avatars/...), actualiza User.avatarKey/User.image; requer R2 e R2_PUBLIC_BASE_URL.
- DELETE /users/me — soft-delete da própria conta (exige senha actual quando existe conta credential); revoga sessões e liberta o email (email:deleted:<id>).

### Administração (/admin/users, papel global ADMIN)

- GET /admin/users — listagem paginada com filtros (search, ole, anned, deleted).
- GET /admin/users/:id — detalhe com organizações, contas, convites emitidos, contagens e auditoria recente.
- POST /admin/users / PATCH /admin/users/:id — criação/actualização administrativa (Better Auth admin API).
- POST /admin/users/:id/change-email — troca administrativa imediata (emailVerified=false) e revoga sessões.
- POST /admin/users/:id/set-role — altera papel global; não permite auto-demotion nem remover o último ADMIN.
- POST /admin/users/:id/ban / unban — bloqueio/desbloqueio (Better Auth).
- POST /admin/users/:id/set-password — redefine senha e revoga sessões.
- GET/POST /admin/users/:id/sessions/* — listar/revogar sessões.
- POST /admin/users/:id/soft-delete / estore — soft-delete/restauro com protecção do último ADMIN; restore só se o email original estiver livre.

Todas as mutações sensíveis registam AuditLog (user.*) e tentam notificar o utilizador por email (best-effort, fila de notificações).

## 6. Módulo Organizations (`/organizations` e `/admin/organizations`)

`OrganizationsModule` complementa o Better Auth organization plugin com regras de negócio, auditoria e perfis por tipo.

### Tipos e papéis
- Tipos: `ADVERTISER`, `FLEET_PARTNER`.
- Papéis de membro: `owner`, `admin`, `campaign_manager`, `billing_manager`, `fleet_supervisor`, `viewer`.
- Compatibilidade tipo/papel é validada na camada Nest e nos hooks Better Auth.

### Self-service (`/organizations/:id`, membro autenticado; owner/admin para gestão)
- `GET /organizations/:id` ? detalhe, membros, convites pendentes, onboarding.
- `PATCH /organizations/:id` ? dados comuns (step-up).
- `PUT /organizations/:id/profile` ? perfil comum + perfil por tipo (step-up).
- `GET /organizations/:id/profile` ? perfil comum + advertiser/fleet profile; payout mascarado.
- `PUT /organizations/:id/advertiser/billing-profile` ? billing profile ADVERTISER (step-up).
- `PUT /organizations/:id/fleet/payout-profile` ? payout profile FLEET_PARTNER (step-up; estado interno `PENDING_VERIFICATION`, sem integra??o de payout real).
- `POST /organizations/:id/logo/uploads|confirm` / `DELETE /organizations/:id/logo` — logo via R2 (512x512 JPEG), requer R2/URL pública.
- `GET/PATCH/DELETE /organizations/:id/members...` ? listar/convidar/alterar role/remover membros.
- `POST /organizations/:id/ownership/transfer` ? transferência de owner (step-up, owner único protegido).
- `GET /organizations/:id/invitations` + `cancel/resend`.

### Administra??o (`/admin/organizations`, ADMIN)
- `GET /admin/organizations` ? filtros `type`, `status`, `search`, pagina??o/ordena??o.
- `GET/PATCH /admin/organizations/:id`
- `POST /admin/organizations/:id/suspend|unsuspend|soft-delete|restore` (soft-delete liberta slug).

Mutações sensíveis exigem step-up/rate limit e registam `AuditLog` (`org.*`).

## 7. Rate limiting, sessões e política de senha

- Global: `RedisThrottlerGuard` (depois do `BetterAuthModule`) conta por `user.id` quando autenticado ou por IP anónimo, com contadores em Redis (`RedisThrottlerStorage`), limite por omissão 100 pedidos / 60 s.
- Específico (Nest `@Throttle`): limites mais baixos em mutações sensíveis de `/users/me` e `/admin/users` (senha/email/link/unlink/sessões/avatar/delete/ban/role/restore/etc.).
- Sessão (Better Auth): `expiresIn=7d`, `updateAge=24h`, `freshAge=15m`.
- Step-up: ações sensíveis exigem sessão fresh ou confirmação da senha actual (`currentPassword`/endpoint `POST /users/me/step-up`).
- Password policy: min 8, max 128, pelo menos 1 letra e 1 número; `revokeSessionsOnPasswordReset=true`.
- `/health` e `/ready` usam `@SkipThrottle()`. `helmet()` protege cabeçalhos HTTP e `app.enableCors()` usa `TRUSTED_ORIGINS`.

## 8. Testes

src/auth/access-control/access-control.spec.ts cobre as permissões globais e de organização, incluindo a matriz de compatibilidade.

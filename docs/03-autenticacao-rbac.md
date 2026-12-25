# Autenticação & Controlo de Acesso (RBAC)

Fonte: `src/auth/auth.ts`, `src/auth/auth.module.ts`, `src/auth/access-control/*`, `prisma/schema.prisma`, `src/notifications/*`, `src/queues/bull-board.middleware.ts`.

> **Regra:** roles e tipos de organização seguem **o código**, não o SD DT. Não existe `AGENCY`.

## 1. Better Auth

`createAuth(prisma, config, notifications?)` em `src/auth/auth.ts` configura:

- **Adapter:** `prismaAdapter(prisma, { provider: 'postgresql' })`.
- **Autenticação:** email/password, Google OAuth (opcional, quando `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` estão definidos) e magic link (`POST /api/auth/sign-in/magic-link`) enfileirado na fila `notifications` do BullMQ e enviado via `ResendService` (em dev sem `RESEND_API_KEY`, o URL é apenas registado nos logs).
- **Plugins:** `bearer({ requireSignature: true })`, `admin(...)`, `organization(...)`, `magicLink(...)`.
- **IDs:** `advanced.database.generateId: () => generateUuidV7()` — UUIDv7 em todas as tabelas do Better Auth.
- **Sessões:** `cookieCache: { enabled: false }`. `databaseHooks.session.create.before` bloqueia a abertura de sessão quando `User.deletedAt` está preenchido.
- **`User.role`:** campo adicional `GlobalRole` (`input: false`, `defaultValue: 'USER'`); `databaseHooks.user.create.before` força `role: 'USER'` na criação.
- **`User.deletedAt`:** campo adicional `date`, opcional, `input: false`, `returned: false`.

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

## 5. Rate limiting & cabeçalhos

`RedisThrottlerGuard` (registado depois do `BetterAuthModule`) conta por `user.id` quando autenticado ou por IP anónimo, com contadores partilhados em Redis (`RedisThrottlerStorage`), limite por omissão de 100 pedidos / 60 s. `/health` e `/ready` usam `@SkipThrottle()`. `helmet()` protege os cabeçalhos HTTP e `app.enableCors()` usa `TRUSTED_ORIGINS`.

## 6. Testes

`src/auth/access-control/access-control.spec.ts` cobre as permissões globais e de organização, incluindo a matriz de compatibilidade.

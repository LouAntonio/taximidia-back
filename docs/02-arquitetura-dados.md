# Arquitetura de Dados

Fonte: `prisma/schema.prisma`, `prisma/migrations/`, `src/common/ids.ts`, `src/geo/geo.repository.ts`, `prisma/seed.ts`.

## 1. Identificadores: UUIDv7 gerados no backend

Todos os identificadores são **UUIDv7 (RFC 9562)**, ordenáveis por tempo, gerados sempre na aplicação (nunca por `gen_random_uuid()` nem por `uuid_generate_v7()` na base de dados; o PostgreSQL 17 não disponibiliza `uuidv7()` nativo).

- **Modelos Prisma:** `id String @id @default(uuid(7)) @db.Uuid`. O `@default(uuid(7))` é executado pelo Prisma Client antes do `INSERT`; a coluna PostgreSQL é do tipo `UUID`.
- **Todas as colunas de chave estrangeira e referência a IDs** usam `@db.Uuid` (incluindo `Session.activeOrganizationId`, `Session.impersonatedBy`, `CampaignZone.*`, `CampaignCreative.*`, `AuditLog.actorUserId`, `AuditLog.organizationId`).
- **Excepções deliberadas:**
  - `AuditLog.targetId` mantém-se `String`, pois é polimórfico (pode referenciar uma entidade ou um identificador externo da placa Huidu).
  - `PlatformSetting` usa `key String @id` (texto, ex.: `media.pendingTtlHours`) — não é UUID.
  - Tabelas de junção (`VehicleZone`, `CampaignZone`, `CampaignCreative`, `CampaignVehicle`) usam PK composta, sem coluna `id`.
- **Better Auth:** `advanced.database.generateId: () => generateUuidV7()` em `src/auth/auth.ts`, para que `User`, `Session`, `Account`, `Verification`, `Organization`, `Member` e `Invitation` não usem o ID base62 por defeito.
- **SQL parametrizado:** `GeoRepository.createZone`/`insertZone` e `prisma/seed.ts` passam `generateUuidV7()::uuid` como parâmetro.

O helper único é `generateUuidV7()` em `src/common/ids.ts` (baseado em `uuid`, `v7`).

## 2. Soft deletes (`deletedAt`)

| Modelo | `deletedAt` | Motivo |
| :--- | :---: | :--- |
| `User` | Sim | Conta removida mantém histórico de auditoria (`AuditLog.actorUserId`, `createdById`, `reviewedById`) |
| `Organization` | Sim | Organização removida liberta o slug (`slug:deleted:<id>`) e mantém histórico |
| `Vehicle` | Sim | Histórico de frota e `GpsPosition`/`ImpressionEvent`; apagar liberta também o `deviceCode` do ecrã ligado |
| `SimCard` | Sim | Histórico de chips e números |
| `Screen` | Sim | Histórico de placas/ecrãs |
| `Zone` | Sim | Zonas antigas referenciadas por campanhas |
| `Creative` | Sim | Criativos retirados mantêm rastreabilidade (purge físico só após retenção e apenas sem campanhas) |
| `Campaign` | Sim | Campanhas canceladas/concluídas para relatórios |
| `Invoice` | Sim | Faturas anuladas para auditoria financeira |
| `PaymentProof` | Sim | Comprovativos rejeitados/retirados |
| `Payout` | Sim | Repasses históricos |
| `Session`, `Account`, `Verification`, `Member`, `Invitation` | Não | Geridos pelo Better Auth, que não filtra `deletedAt` |
| `GpsPosition`, `ImpressionEvent`, `AuditLog`, `DeviceSyncLog`, `ProofScreenshot`, `VehicleDailyMetric`, `Notification`, `PlatformSetting` | Não | Append-only / estado gerido por jobs; sem `deletedAt` (`GpsPosition` e `Notification` são apagados por retenção no Maintenance) |
| `CampaignZone`, `CampaignCreative`, `VehicleZone`, `CampaignVehicle` | Não | Tabelas de junção/resolução sem identidade própria |

Cada modelo com `deletedAt` tem índice `@@index([deletedAt])` (mais índices compostos recentes: `User[deletedAt, role]`, `Creative[deletedAt, updatedAt]`, `Organization[type, deletedAt]`).

### Consultas e autenticação

- `GeoRepository.findVehiclesWithinRadius` e `findVehiclesInZone` filtram `"deletedAt" IS NULL` em `Vehicle` (e `Zone`); os services de domínio filtram `deletedAt: null` nas listagens.
- `User.deletedAt` é declarado também em `user.additionalFields` do Better Auth (`type: 'date'`, `input: false`, `returned: false`). `databaseHooks.session.create.before` aborta a criação de sessão se o utilizador tiver `deletedAt` preenchido. Ao apagar um utilizador no backend, preencher `deletedAt`, definir `banned = true` (`banReason = 'soft-deleted'`), revogar as sessões activas e libertar o `email`.
- `Organization` suspensa (`suspendedAt`) é tratada em `requireActiveOrg`/`orgScope`: bloqueia perfil, media e frota da organização.

### Política de unicidade com soft delete

Os `@unique` do Prisma são mantidos (preservam os `upsert` do seed e a validação no cliente). Para permitir reutilizar o valor depois de um apagamento lógico, **o serviço de domínio liberta a chave no acto do soft delete**:

| Modelo | Campo(s) único(s) | Acção ao soft-deletar |
| :--- | :--- | :--- |
| `User` | `email` | `email` → `<email>:deleted:<id>` (o `restoreUserAdmin` remove o sufixo `:deleted:<id>`) |
| `Vehicle` | `licensePlate`, `fleetCode` | `licensePlate`/`fleetCode` → `<valor>:deleted:<id>`; o ecrã ligado é desassociado (`vehicleId = null`) e o seu `deviceCode` é tombstoned (`<valor>:deleted:<id>`, via valor temporário `pending-delete:<id>` para não colidir); o SIM, que vive no ecrã, não é tocado |
| `SimCard` | `iccid`, `phoneNumber` | `iccid` → `<valor>:deleted:<id>` (fica `null` se já era `null` — ICCID é opcional desde `20261229180000_sim_iccid_optional`); `phoneNumber = null`; desassocia o SIM do `Screen` (`simCardId = null`) |
| `Screen` | `deviceCode`, `vehicleId`, `simCardId` | `deviceCode` → `<valor>:deleted:<id>`; `vehicleId = null`; `simCardId = null` |
| `Zone` | `slug` | `<valor>:deleted:<id>` (e apaga `VehicleZone` da zona) |
| `Creative` | `storageKey`, `readyStorageKey`, `rawStorageKey` | Exceção: as chaves contêm o UUIDv7 do criativo e nunca são reutilizadas, por isso **não são renomeadas** — o tombstone retém as keys reais para o cleanup retentar o apagamento no R2; purge físico só após retenção e apenas sem campanhas associadas |
| `Campaign` | `[organizationId, name]` | `name` → `<valor>:deleted:<id>` |
| `Invoice` | `number` | `<valor>:deleted:<id>` |
| `ProofScreenshot` | `storageKey` | Append-only (sem soft delete; sem job de purge — o cleanup de media apenas protege chaves referenciadas de serem apagadas como órfãs) |

Esta transformação é idempotente e irreversível por design: o registo apagado conserva os dados para auditoria sem bloquear novos registos.

## 3. PostGIS e migrations

O projecto usa **`prisma migrate`** (sem `db push`). As migrations ficam em `prisma/migrations/` (11):

1. `20261225111826_init`: `CREATE EXTENSION IF NOT EXISTS postgis;` antes das colunas `geography(Point, 4326)` e `geometry(Polygon, 4326)` e dos índices GiST (`vehicle_location_gist`, `zone_boundary_gist`, `gps_position_location_gist`); no fim, a função `taximidia_sync_point_location()` e os triggers `vehicle_location_sync` / `gps_position_location_sync`, que mantêm `Vehicle.location` e `GpsPosition.location` sincronizados com `latitude`/`longitude` escritos via Prisma Client.
2. `20261225120000_luanda_timezone`: `ALTER DATABASE ... SET timezone TO 'Africa/Luanda'`.
3. `20261225140000_luanda_domain`: moeda por omissão `AOA` em `Campaign`, `Invoice`, `Payout` e `Payment`; campos de zonas (`geojson`, `colorHex`, `dailyPriceCents`), pipeline de mídia em `Creative` (`rawStorageKey`, `readyStorageKey`, `thumbnailKey`, `fileMd5`, `fileSizeBytes`, `240×80`, `processingStatus`), `playControl` em `Campaign` (`allowedDays`, `timeWindows`, `slotDurationSec`); novas tabelas `VehicleZone`, `CampaignVehicle`, `Payment`, `DeviceSyncLog`, `ProofScreenshot`, `VehicleDailyMetric`, `Notification`; trigger `zone_geojson_sync` que mantém `Zone.geojson` sincronizado com `ST_AsGeoJSON(boundary)`.
4. `20261226120000_media_lifecycle`: `Creative.confirmedAt` + índices de lifecycle (`rawStorageKey`, `thumbnailKey`, `[processingStatus, updatedAt]`, `[deletedAt, updatedAt]`) e backfill de `confirmedAt`.
5. `20261226130000_users_avatar_indexes`: `User.avatarKey`, `User[deletedAt, role]`, `User[avatarKey]`, `Session[userId, expiresAt]`.
6. `20261226160000_organization_profile_and_status`: campos de negócio e estado em `Organization` (`billingEmail`, `phone`, `taxId`, `address/city/country`, `profile`, `onboardingCompletedAt`, `suspendedAt/suspensionReason`, `deletedAt`).
7. `20261226170000_organization_logo_key`: `Organization.logoKey` + índice.
8. `20261229120000_audit_indexes_platform_settings`: índices `AuditLog[createdAt]`, `[targetType, targetId]`, `[action, createdAt]` e tabela `PlatformSetting` (settings editáveis no painel, ver [06](./06-modulos-api.md) §7).
9. `20261229130000_backfill_audit_organization_id`: preenche `AuditLog.organizationId = targetId` nas linhas legadas `targetType='Organization'`.
10. `20261229140000_fleet_sim_on_screen_and_fields`: refactor de frota — o SIM passa de `Vehicle` para `Screen` (cópia de dados antes de remover a coluna), `SimCard.carrier` vira o enum `SimCarrier` (`UNITEL|AFRICELL|MOVICEL|OTHER`), campos operacionais (`Screen`: `authTokenHash`, `brightness`, `temperatureC`, `freeStorageMb`, `hasGps`, `last*; `Vehicle`: `fleetCode`, `driverName/driverPhone`, `routeLabel`, `installedAt`, `notes`; `SimCard`: plano/dados/custo/`planExpiresAt`).
11. `20261229180000_sim_iccid_optional`: `SimCard.iccid` passa a `NULL` permitido (o `@unique` mantém-se; em PostgreSQL vários `NULL` não colidem).

> O Prisma 7 deprecia o preview feature `postgresqlExtensions`; a instalação manual de extensões em migrations customizadas (`prisma migrate dev --create-only`) é a abordagem recomendada.

### Retenção (sem particionamento)

`GpsPosition`, `ImpressionEvent`, `ProofScreenshot` e `AuditLog` são append-only, mas **não há particionamento nem arquivamento frio**: a limpeza corre no job diário de Maintenance (sessões/verificações/convites expirados, notificações e `GpsPosition` além da retenção em Settings/env) e o cleanup de media protege chaves referenciadas. Particionamento mensal de `GpsPosition`/`ImpressionEvent` continua por definir (ver [Revisão](./Revisão%20do%20SD%20DT.md) §1.4).

### Fluxo de setup local

```bash
make network                        # rede externa taximidia (obrigatória)
docker compose up -d                # postgis/postgis:17-3.5 + redis (Compose base; override só dev)
npm run prisma:migrate:deploy       # ou npm run prisma:migrate em desenvolvimento
npm run db:seed
```

Para gerar uma nova migration após alterar `prisma/schema.prisma`:

```bash
npm run prisma:validate
npx prisma migrate dev --name <descricao>   # --create-only + SQL manual para PostGIS/triggers
```

## 4. Organizations (campos de negócio)

`Organization` mantém campos Better Auth (`name/slug/logo/metadata/type`) e campos de negócio: `logoKey` (R2), contactos/fiscais (`billingEmail`, `phone`, `taxId`, `address`, `city`, `country`), `profile` JSON (perfis por tipo, ver [03](./03-autenticacao-rbac.md) §6), `onboardingCompletedAt`, `suspendedAt/suspensionReason`, `deletedAt`. Soft-delete liberta slug (`slug:deleted:<id>`).

## 5. Frota e dispositivos (campos de negócio)

- `Vehicle`: `licensePlate`/`fleetCode` normalizados em maiúsculas, `routeLabel`, `driverName`/`driverPhone` (contacto operacional sem login; **dado pessoal** — `driverPhone` restrito a staff de frota e à `FLEET_PARTNER` dona, ver [06](./06-modulos-api.md) §3), `installedAt`, `notes`, `latitude/longitude` (+ `location` por trigger).
- `Screen`: `deviceCode`, `model/firmware`, `vehicleId?`, **`simCardId?` (o chip 4G vive na caixa LED)**, `authTokenHash` (hash SHA-256 do token do dispositivo, nunca devolvido na API), `width/height` (240×80), `hasGps`, `brightness`, `temperatureC`, `freeStorageMb`, `lastHeartbeatAt/lastSyncAt/lastError`.
- `SimCard`: `iccid?` (opcional), `phoneNumber`, `carrier` (`SimCarrier`), plano (`planName`, `monthlyDataLimitMb`, `dataUsedMb`, `planExpiresAt`, `lastTopUpAt`, `monthlyCostCents`); `organizationId null` = SIM corporativo TáxiMídia.

## 6. Settings operacionais (`PlatformSetting`)

Tabela de definições editáveis no painel admin (`key` texto PK, `value` JSON int, `updatedById`): só valores não secretos, com fallback env por chave — ver tabela completa, grupos e precedência em [06](./06-modulos-api.md) §7 e [04](./04-configuracao-ambiente.md).

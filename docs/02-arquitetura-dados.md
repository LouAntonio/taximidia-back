# Arquitetura de Dados

Fonte: `prisma/schema.prisma`, `prisma/migrations/`, `src/common/ids.ts`, `src/geo/geo.repository.ts`, `prisma/seed.ts`.

## 1. Identificadores: UUIDv7 gerados no backend

Todos os identificadores são **UUIDv7 (RFC 9562)**, ordenáveis por tempo, gerados sempre na aplicação (nunca por `gen_random_uuid()` nem por `uuid_generate_v7()` na base de dados; o PostgreSQL 17 não disponibiliza `uuidv7()` nativo).

- **Modelos Prisma:** `id String @id @default(uuid(7)) @db.Uuid`. O `@default(uuid(7))` é executado pelo Prisma Client antes do `INSERT`; a coluna PostgreSQL é do tipo `UUID`.
- **Todas as colunas de chave estrangeira e referência a IDs** usam `@db.Uuid` (incluindo `Session.activeOrganizationId`, `Session.impersonatedBy`, `CampaignZone.*`, `CampaignCreative.*`, `AuditLog.actorUserId`, `AuditLog.organizationId`).
- **Excepção deliberada:** `AuditLog.targetId` mantém-se `String`, pois é polimórfico (pode referenciar uma entidade ou um identificador externo da placa Huidu).
- **Better Auth:** `advanced.database.generateId: () => generateUuidV7()` em `src/auth/auth.ts`, para que `User`, `Session`, `Account`, `Verification`, `Organization`, `Member` e `Invitation` não usem o ID base62 por defeito.
- **SQL parametrizado:** `GeoRepository.createZone` e `prisma/seed.ts` passam `generateUuidV7()::uuid` como parâmetro.

O helper único é `generateUuidV7()` em `src/common/ids.ts` (baseado em `uuid`, `v7`).

## 2. Soft deletes (`deletedAt`)

| Modelo | `deletedAt` | Motivo |
| :--- | :---: | :--- |
| `User` | Sim | Conta removida mantém histórico de auditoria (`AuditLog.actorUserId`, `createdById`, `reviewedById`) |
| `Organization` | Sim | Organização removida liberta o slug (`slug:deleted:<id>`) e mantém histórico |
| `Vehicle` | Sim | Histórico de frota e `GpsPosition`/`ImpressionEvent` |
| `SimCard` | Sim | Histórico de chips e números |
| `Screen` | Sim | Histórico de placas/ecrãs |
| `Zone` | Sim | Zonas antigas referenciadas por campanhas |
| `Creative` | Sim | Criativos retirados mantêm rastreabilidade |
| `Campaign` | Sim | Campanhas canceladas/concluídas para relatórios |
| `Invoice` | Sim | Faturas anuladas para auditoria financeira |
| `PaymentProof` | Sim | Comprovativos rejeitados/retirados |
| `Payout` | Sim | Repasses históricos |
| `Session`, `Account`, `Verification`, `Member`, `Invitation` | Não | Geridos pelo Better Auth, que não filtra `deletedAt` |
| `GpsPosition`, `ImpressionEvent`, `AuditLog`, `DeviceSyncLog`, `ProofScreenshot`, `VehicleDailyMetric`, `Notification` | Não | Append-only / estado gerido por jobs; sem `deletedAt` |
| `CampaignZone`, `CampaignCreative`, `VehicleZone`, `CampaignVehicle` | Não | Tabelas de junção/resolução sem identidade própria |

Cada modelo com `deletedAt` tem índice `@@index([deletedAt])`.

### Consultas e autenticação

- `GeoRepository.findVehiclesWithinRadius` e `findVehiclesInZone` filtram `"deletedAt" IS NULL` em `Vehicle` (e `Zone`).
- `User.deletedAt` é declarado também em `user.additionalFields` do Better Auth (`type: 'date'`, `input: false`, `returned: false`). `databaseHooks.session.create.before` aborta a criação de sessão se o utilizador tiver `deletedAt` preenchido. Ao apagar um utilizador no backend, preencher `deletedAt`, definir `banned = true` (`banReason = 'soft-deleted'`), revogar as sessões activas e libertar o `email`.

### Política de unicidade com soft delete

Os `@unique` do Prisma são mantidos (preservam os `upsert` do seed e a validação no cliente). Para permitir reutilizar o valor depois de um apagamento lógico, **o serviço de domínio liberta a chave no acto do soft delete**:

| Modelo | Campo(s) único(s) | Acção ao soft-deletar |
| :--- | :--- | :--- |
| `User` | `email` | `email` → `<email>:deleted:<id>` (mesmo padrão dos restantes modelos; o `restoreUserAdmin` remove o sufixo `:deleted:<id>`) |
| `Vehicle` | `licensePlate`, `fleetCode` | `licensePlate`/`fleetCode` → `<valor>:deleted:<id>`; o SIM vive no `Screen` e não é tocado |
| `SimCard` | `iccid`, `phoneNumber` | `iccid` → `<valor>:deleted:<id>`; `phoneNumber = null`; desassocia o SIM do `Screen` (`simCardId = null`) |
| `Screen` | `deviceCode`, `vehicleId`, `simCardId` | `deviceCode` → `<valor>:deleted:<id>`; `vehicleId = null`; `simCardId = null` |
| `Zone` | `slug` | `<valor>:deleted:<id>` |
| `Creative` | `storageKey`, `readyStorageKey`, `rawStorageKey` | Exceção: as chaves contêm o UUIDv7 do criativo e nunca são reutilizadas, por isso **não são renomeadas** — o tombstone retém as keys reais para o cleanup retentar o apagamento no R2; purge físico só após retenção e apenas sem campanhas associadas |
| `Campaign` | `[organizationId, name]` | `name` → `<valor>:deleted:<id>` |
| `Invoice` | `number` | `<valor>:deleted:<id>` |
| `ProofScreenshot` | `storageKey` | Apêndice-only (sem soft delete; retenção por job de limpeza) |

Esta transformação é idempotente e irreversível por design: o registo apagado conserva os dados para auditoria sem bloquear novos registos.

## 3. PostGIS e migrations

O projecto usa **`prisma migrate`** (sem `db push`). As migrations ficam em `prisma/migrations/`:

1. `*_init`: `CREATE EXTENSION IF NOT EXISTS postgis;` antes das colunas `geography(Point, 4326)` e `geometry(Polygon, 4326)` e dos índices GiST (`vehicle_location_gist`, `zone_boundary_gist`, `gps_position_location_gist`); no fim, a função `taximidia_sync_point_location()` e os triggers `vehicle_location_sync` / `gps_position_location_sync`, que mantêm `Vehicle.location` e `GpsPosition.location` sincronizados com `latitude`/`longitude` escritos via Prisma Client.
2. `*_luanda_timezone`: `ALTER DATABASE ... SET timezone TO 'Africa/Luanda'`.
3. `*_luanda_domain`: moeda por omissão `AOA` em `Campaign`, `Invoice`, `Payout` e `Payment`; campos de zonas (`geojson`, `colorHex`, `dailyPriceCents`), pipeline de mídia em `Creative` (`rawStorageKey`, `readyStorageKey`, `thumbnailKey`, `fileMd5`, `fileSizeBytes`, `240×80`, `processingStatus`), `playControl` em `Campaign`; novas tabelas `VehicleZone`, `CampaignVehicle`, `Payment`, `DeviceSyncLog`, `ProofScreenshot`, `VehicleDailyMetric`, `Notification`; trigger `zone_geojson_sync` que mantém `Zone.geojson` sincronizado com `ST_AsGeoJSON(boundary)`.

> O Prisma 7 deprecia o preview feature `postgresqlExtensions`; a instalação manual de extensões em migrations customizadas (`prisma migrate dev --create-only`) é a abordagem recomendada.

### Fluxo de setup local

```bash
docker compose up -d          # postgis/postgis:17-3.5
npm run prisma:migrate:deploy # ou npm run prisma:migrate em desenvolvimento
npm run db:seed
```

Para gerar uma nova migration após alterar `prisma/schema.prisma`:

```bash
npm run prisma:validate
npx prisma migrate dev --name <descricao>
```


## 4. Organizations (campos de negócio)

`Organization` mantém campos Better Auth (`name/slug/logo/metadata/type`) e campos de negócio: `logoKey` (R2), contactos/fiscais (`billingEmail`, `phone`, `taxId`, `address`, `city`, `country`), `profile` JSON (perfis por tipo: advertiser/fleet/billing/payout), `onboardingCompletedAt`, `suspendedAt/suspensionReason`, `deletedAt`. Soft-delete liberta slug (`slug:deleted:<id>`).

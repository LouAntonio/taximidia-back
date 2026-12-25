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
| `Vehicle` | Sim | Histórico de frota e `GpsPosition`/`ImpressionEvent` |
| `SimCard` | Sim | Histórico de chips e números |
| `Screen` | Sim | Histórico de placas/ecrãs |
| `Zone` | Sim | Zonas antigas referenciadas por campanhas |
| `Creative` | Sim | Criativos retirados mantêm rastreabilidade |
| `Campaign` | Sim | Campanhas canceladas/concluídas para relatórios |
| `Invoice` | Sim | Faturas anuladas para auditoria financeira |
| `PaymentProof` | Sim | Comprovativos rejeitados/retirados |
| `Payout` | Sim | Repasses históricos |
| `Session`, `Account`, `Verification`, `Organization`, `Member`, `Invitation` | Não | Geridos pelo Better Auth, que não filtra `deletedAt` |
| `GpsPosition`, `ImpressionEvent`, `AuditLog` | Não | Append-only; retenção/expurgo por jobs de limpeza |
| `CampaignZone`, `CampaignCreative` | Não | Tabelas de junção sem identidade própria |

Cada modelo com `deletedAt` tem índice `@@index([deletedAt])`.

### Consultas e autenticação

- `GeoRepository.findVehiclesWithinRadius` e `findVehiclesInZone` filtram `"deletedAt" IS NULL` em `Vehicle` (e `Zone`).
- `User.deletedAt` é declarado também em `user.additionalFields` do Better Auth (`type: 'date'`, `input: false`, `returned: false`). `databaseHooks.session.create.before` aborta a criação de sessão se o utilizador tiver `deletedAt` preenchido. Ao apagar um utilizador no backend, preencher `deletedAt`, definir `banned = true` (`banReason = 'soft-deleted'`), revogar as sessões activas e libertar o `email`.

### Política de unicidade com soft delete

Os `@unique` do Prisma são mantidos (preservam os `upsert` do seed e a validação no cliente). Para permitir reutilizar o valor depois de um apagamento lógico, **o serviço de domínio liberta a chave no acto do soft delete**:

| Modelo | Campo(s) único(s) | Acção ao soft-deletar |
| :--- | :--- | :--- |
| `User` | `email` | Sufixo `deleted+<id>@deleted.invalid` |
| `Vehicle` | `licensePlate`, `simCardId` | `licensePlate` → `<valor>:deleted:<id>`; `simCardId = null` |
| `SimCard` | `iccid`, `phoneNumber` | `iccid` → `<valor>:deleted:<id>`; `phoneNumber = null` |
| `Screen` | `deviceCode`, `vehicleId` | `deviceCode` → `<valor>:deleted:<id>`; `vehicleId` libertado pela política do `Vehicle` |
| `Zone` | `slug` | `<valor>:deleted:<id>` |
| `Creative` | `storageKey` | `<valor>:deleted:<id>` |
| `Campaign` | `[organizationId, name]` | `name` → `<valor>:deleted:<id>` |
| `Invoice` | `number` | `<valor>:deleted:<id>` |

Esta transformação é idempotente e irreversível por design: o registo apagado conserva os dados para auditoria sem bloquear novos registos.

## 3. PostGIS e migrations

O projecto usa **`prisma migrate`** (sem `db push`). As migrations ficam em `prisma/migrations/`; a actual é uma única migração inicial `*_init` gerada a partir do schema e personalizada:

1. `CREATE EXTENSION IF NOT EXISTS postgis;` no início, antes das colunas `geography(Point, 4326)` e `geometry(Polygon, 4326)` e dos índices GiST (`vehicle_location_gist`, `zone_boundary_gist`, `gps_position_location_gist`).
2. No fim, a função `taximidia_sync_point_location()` e os triggers `vehicle_location_sync` / `gps_position_location_sync`, que mantêm `Vehicle.location` e `GpsPosition.location` sincronizados com `latitude`/`longitude` escritos via Prisma Client.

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

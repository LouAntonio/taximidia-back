# Audit — stub

Este ficheiro estava vazio. A auditoria da plataforma vive em três sítios:

- **Modelo e escrita:** `AuditLog` em `prisma/schema.prisma`, `AuditService.record` em `src/audit/audit.service.ts` (propaga `X-Request-Id` para `metadata`, append-only).
- **Leitura:** `GET /audit` escopado por papel/organização — ver `docs/06-modulos-api.md` §9 e `docs/03-autenticacao-rbac.md` §6.
- **Índices/backfill:** migrations `20261229120000_audit_indexes_platform_settings` e `20261229130000_backfill_audit_organization_id` — ver `docs/02-arquitetura-dados.md`.

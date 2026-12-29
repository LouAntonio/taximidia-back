-- Backfill: acções cujo alvo é a organização mas que foram gravadas antes de
-- organizationId ser preenchido (registos legados). Seguro: targetId é o id da
-- organização nessas linhas.
UPDATE "AuditLog"
SET "organizationId" = "targetId"::uuid
WHERE "targetType" = 'Organization'
  AND "organizationId" IS NULL
  AND "targetId" ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
import { z } from 'zod';

export const listAuditQuerySchema = z.object({
	page: z.coerce.number().int().positive().default(1),
	pageSize: z.coerce.number().int().positive().max(100).default(20),
	scope: z.enum(['mine', 'organization', 'global']).optional(),
	organizationId: z.uuid().optional(),
	actorUserId: z.uuid().optional(),
	action: z.string().trim().min(1).max(120).optional(),
	actionPrefix: z.string().trim().min(1).max(120).optional(),
	targetType: z.string().trim().min(1).max(60).optional(),
	targetId: z.string().trim().min(1).max(120).optional(),
	// ISO strings (não z.coerce.date): o pipe de validação converte o schema
	// para JSON Schema e Date não é representável — rebentava no arranque.
	from: z.iso.datetime().optional(),
	to: z.iso.datetime().optional(),
});

export type ListAuditQuery = z.infer<typeof listAuditQuerySchema>;

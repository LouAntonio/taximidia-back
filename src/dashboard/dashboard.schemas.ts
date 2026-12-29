import { z } from 'zod';

export const dashboardQuerySchema = z.object({
	days: z.coerce.number().int().min(7).max(90).default(30),
	organizationId: z.uuid().optional(),
});

export type DashboardQuery = z.infer<typeof dashboardQuerySchema>;

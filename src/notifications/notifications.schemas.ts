import { z } from 'zod';

export const notificationTypeSchema = z.enum([
	'CAMPAIGN_REVIEW',
	'CREATIVE_REVIEW',
	'PAYMENT',
	'FLEET_ALERT',
	'SYSTEM',
]);

export const listNotificationsQuerySchema = z.object({
	page: z.coerce.number().int().positive().default(1),
	pageSize: z.coerce.number().int().positive().max(100).default(20),
	unreadOnly: z.enum(['true', 'false']).optional(),
	type: notificationTypeSchema.optional(),
});

export const notificationIdParamSchema = z.object({ id: z.uuid() });

export type ListNotificationsQuery = z.infer<
	typeof listNotificationsQuerySchema
>;

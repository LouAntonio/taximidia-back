import { z } from 'zod';

export const updateSettingsSchema = z.object({
	currentPassword: z.string().min(1).optional(),
	entries: z
		.array(
			z.object({
				key: z.string().trim().min(1).max(120),
				value: z.number().int(),
			}),
		)
		.min(1)
		.max(50),
});

export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;
export type SettingEntryInput = UpdateSettingsInput['entries'][number];

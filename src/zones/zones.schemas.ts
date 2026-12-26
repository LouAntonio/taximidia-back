import { z } from 'zod';

export const zoneTypeSchema = z.enum([
	'CITY',
	'AIRPORT_CORRIDOR',
	'COMMERCIAL',
	'CUSTOM',
]);

export const createZoneSchema = z.object({
	name: z.string().trim().min(1).max(120),
	slug: z
		.string()
		.trim()
		.min(1)
		.max(80)
		.regex(/^[a-z0-9-]+$/),
	type: zoneTypeSchema.default('CUSTOM'),
	city: z.string().trim().min(1).default('Luanda'),
	colorHex: z
		.string()
		.regex(/^#[0-9a-fA-F]{6}$/)
		.optional(),
	dailyPriceCents: z.number().int().nonnegative().optional(),
	boundaryGeoJson: z.string().min(20),
});

export const updateZoneSchema = createZoneSchema.partial().omit({ slug: true });

export const assignVehiclesSchema = z.object({
	vehicleIds: z.array(z.uuid()).min(1).max(500),
	isPrimary: z.boolean().optional(),
});

export const uuidParamSchema = z.object({ id: z.uuid() });

export const zoneVehicleParamSchema = z.object({
	id: z.uuid(),
	vehicleId: z.uuid(),
});

export const listZonesQuerySchema = z.object({
	city: z.string().trim().min(1).optional(),
});

export type CreateZoneInput = z.infer<typeof createZoneSchema>;
export type UpdateZoneInput = z.infer<typeof updateZoneSchema>;

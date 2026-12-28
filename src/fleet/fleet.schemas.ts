import { z } from 'zod';

export const vehicleStatusSchema = z.enum([
	'ACTIVE',
	'INACTIVE',
	'MAINTENANCE',
	'SUSPENDED',
]);
export const screenStatusSchema = z.enum([
	'ONLINE',
	'OFFLINE',
	'ERROR',
	'MAINTENANCE',
]);
export const simCardStatusSchema = z.enum([
	'AVAILABLE',
	'ASSIGNED',
	'SUSPENDED',
	'CANCELLED',
]);

export const createVehicleSchema = z.object({
	licensePlate: z.string().trim().min(4).max(20),
	organizationId: z.uuid().optional(),
	simCardId: z.uuid().nullable().optional(),
	status: vehicleStatusSchema.default('ACTIVE'),
	latitude: z.number().min(-90).max(90).optional(),
	longitude: z.number().min(-180).max(180).optional(),
	zoneIds: z.array(z.uuid()).max(50).optional(),
});

export const updateVehicleSchema = createVehicleSchema
	.partial()
	.extend({ organizationId: z.uuid().nullable().optional() });

export const createVehicleBundleScreenSchema = z.object({
	deviceCode: z.string().trim().min(3).max(80),
	model: z.string().trim().max(80).optional(),
	firmware: z.string().trim().max(80).optional(),
	status: screenStatusSchema.default('OFFLINE'),
});

export const createVehicleBundleSimCardSchema = z.object({
	iccid: z.string().trim().min(10).max(40),
	phoneNumber: z.string().trim().min(6).max(30).optional(),
	carrier: z.string().trim().min(1).max(60).optional(),
	status: simCardStatusSchema.default('AVAILABLE'),
});

export const createVehicleBundleSchema = z.object({
	licensePlate: z.string().trim().min(4).max(20),
	organizationId: z.uuid(),
	status: vehicleStatusSchema.default('ACTIVE'),
	latitude: z.number().min(-90).max(90).optional(),
	longitude: z.number().min(-180).max(180).optional(),
	zoneIds: z.array(z.uuid()).max(50).optional(),
	screen: createVehicleBundleScreenSchema,
	simCard: createVehicleBundleSimCardSchema,
});

export const listVehiclesQuerySchema = z.object({
	organizationId: z.uuid().optional(),
	status: vehicleStatusSchema.optional(),
	search: z.string().trim().min(1).max(120).optional(),
});

export const listScreensQuerySchema = z.object({
	organizationId: z.uuid().optional(),
	status: screenStatusSchema.optional(),
	search: z.string().trim().min(1).max(120).optional(),
});

export const listSimCardsQuerySchema = z.object({
	organizationId: z.uuid().optional(),
	status: simCardStatusSchema.optional(),
	search: z.string().trim().min(1).max(120).optional(),
});

export const updateGpsSchema = z.object({
	latitude: z.number().min(-90).max(90),
	longitude: z.number().min(-180).max(180),
	recordPosition: z.boolean().default(false),
});

export const createSimCardSchema = z.object({
	iccid: z.string().trim().min(10).max(40),
	phoneNumber: z.string().trim().min(6).max(30).optional(),
	carrier: z.string().trim().min(1).max(60).optional(),
	organizationId: z.uuid().optional(),
	status: simCardStatusSchema.default('AVAILABLE'),
});

export const updateSimCardSchema = createSimCardSchema
	.partial()
	.omit({ organizationId: true });

export const createScreenSchema = z.object({
	deviceCode: z.string().trim().min(3).max(80),
	vehicleId: z.uuid(),
	model: z.string().trim().max(80).optional(),
	firmware: z.string().trim().max(80).optional(),
	status: screenStatusSchema.default('OFFLINE'),
});

export const updateScreenSchema = createScreenSchema
	.partial()
	.omit({ vehicleId: true });

export const uuidParamSchema = z.object({ id: z.uuid() });

export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
export type CreateVehicleBundleInput = z.infer<
	typeof createVehicleBundleSchema
>;
export type ListVehiclesQuery = z.infer<typeof listVehiclesQuerySchema>;
export type ListScreensQuery = z.infer<typeof listScreensQuerySchema>;
export type ListSimCardsQuery = z.infer<typeof listSimCardsQuerySchema>;
export type UpdateVehicleInput = z.infer<typeof updateVehicleSchema>;
export type CreateSimCardInput = z.infer<typeof createSimCardSchema>;
export type UpdateSimCardInput = z.infer<typeof updateSimCardSchema>;
export type CreateScreenInput = z.infer<typeof createScreenSchema>;
export type UpdateScreenInput = z.infer<typeof updateScreenSchema>;

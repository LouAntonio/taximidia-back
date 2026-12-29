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
export const simCarrierSchema = z.enum([
	'UNITEL',
	'AFRICELL',
	'MOVICEL',
	'OTHER',
]);

// Datas como ISO strings (não transform para Date): o pipe StandardSchema
// converte o schema para JSON Schema e Date não é representável (crash em
// runtime já observado em audit.schemas). O serviço converte para Date.
export const isoDateTimeSchema = z.iso.datetime();

const plateSchema = z.string().trim().toUpperCase().min(4).max(20);
const fleetCodeSchema = z
	.string()
	.trim()
	.toUpperCase()
	.min(2)
	.max(20)
	.nullable()
	.optional();

export const createVehicleSchema = z.object({
	licensePlate: plateSchema,
	fleetCode: fleetCodeSchema,
	organizationId: z.uuid().optional(),
	status: vehicleStatusSchema.default('ACTIVE'),
	routeLabel: z.string().trim().max(120).nullable().optional(),
	driverName: z.string().trim().max(120).nullable().optional(),
	driverPhone: z.string().trim().min(6).max(30).nullable().optional(),
	installedAt: isoDateTimeSchema.nullable().optional(),
	notes: z.string().trim().max(1000).nullable().optional(),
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
	width: z.number().int().positive().optional(),
	height: z.number().int().positive().optional(),
	hasGps: z.boolean().optional(),
});

export const createVehicleBundleSimCardSchema = z.object({
	iccid: z.string().trim().min(10).max(40).optional().or(z.literal('')),
	phoneNumber: z.string().trim().min(6).max(30).optional(),
	carrier: simCarrierSchema.optional(),
	status: simCardStatusSchema.default('AVAILABLE'),
	planName: z.string().trim().max(80).nullable().optional(),
	monthlyDataLimitMb: z.number().int().positive().nullable().optional(),
	planExpiresAt: isoDateTimeSchema.nullable().optional(),
	lastTopUpAt: isoDateTimeSchema.nullable().optional(),
	monthlyCostCents: z.number().int().nonnegative().nullable().optional(),
	notes: z.string().trim().max(1000).nullable().optional(),
});

export const createVehicleBundleSchema = z.object({
	licensePlate: plateSchema,
	fleetCode: fleetCodeSchema,
	organizationId: z.uuid(),
	status: vehicleStatusSchema.default('ACTIVE'),
	routeLabel: z.string().trim().max(120).nullable().optional(),
	driverName: z.string().trim().max(120).nullable().optional(),
	driverPhone: z.string().trim().min(6).max(30).nullable().optional(),
	installedAt: isoDateTimeSchema.nullable().optional(),
	notes: z.string().trim().max(1000).nullable().optional(),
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
	carrier: simCarrierSchema.optional(),
	search: z.string().trim().min(1).max(120).optional(),
});

export const updateGpsSchema = z.object({
	latitude: z.number().min(-90).max(90),
	longitude: z.number().min(-180).max(180),
	recordPosition: z.boolean().default(false),
});

export const createSimCardSchema = z.object({
	iccid: z.string().trim().min(10).max(40).optional().or(z.literal('')),
	phoneNumber: z.string().trim().min(6).max(30).nullable().optional(),
	carrier: simCarrierSchema.nullable().optional(),
	organizationId: z.uuid().optional(),
	status: simCardStatusSchema.default('AVAILABLE'),
	planName: z.string().trim().max(80).nullable().optional(),
	monthlyDataLimitMb: z.number().int().positive().nullable().optional(),
	dataUsedMb: z.number().int().nonnegative().optional(),
	planExpiresAt: isoDateTimeSchema.nullable().optional(),
	lastTopUpAt: isoDateTimeSchema.nullable().optional(),
	monthlyCostCents: z.number().int().nonnegative().nullable().optional(),
	notes: z.string().trim().max(1000).nullable().optional(),
});

export const updateSimCardSchema = createSimCardSchema
	.partial()
	.omit({ organizationId: true });

const screenOperationalFields = {
	width: z.number().int().positive().optional(),
	height: z.number().int().positive().optional(),
	hasGps: z.boolean().optional(),
	brightness: z.number().int().min(0).max(100).nullable().optional(),
	temperatureC: z.number().min(-40).max(120).nullable().optional(),
	freeStorageMb: z.number().int().nonnegative().nullable().optional(),
	installedAt: isoDateTimeSchema.nullable().optional(),
	notes: z.string().trim().max(1000).nullable().optional(),
};

export const createScreenSchema = z.object({
	deviceCode: z.string().trim().min(3).max(80),
	vehicleId: z.uuid(),
	simCardId: z.uuid().nullable().optional(),
	model: z.string().trim().max(80).optional(),
	firmware: z.string().trim().max(80).optional(),
	status: screenStatusSchema.default('OFFLINE'),
	...screenOperationalFields,
});

export const updateScreenSchema = createScreenSchema
	.partial()
	.omit({ vehicleId: true });

export const uuidParamSchema = z.object({ id: z.uuid() });

export const trackingQuerySchema = z.object({
	organizationId: z.uuid().optional(),
	driver: z.string().trim().min(1).max(120).optional(),
	status: vehicleStatusSchema.optional(),
	search: z.string().trim().min(1).max(120).optional(),
});

export const trajectoryQuerySchema = z.object({
	from: isoDateTimeSchema.optional(),
	to: isoDateTimeSchema.optional(),
	maxPoints: z.coerce.number().int().min(50).max(5000).default(1000),
});

export const deviceGpsIngestSchema = z.object({
	deviceCode: z.string().trim().min(3).max(80),
	token: z.string().trim().min(16).max(256),
	latitude: z.number().min(-90).max(90),
	longitude: z.number().min(-180).max(180),
	recordedAt: isoDateTimeSchema.optional(),
});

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
export type TrackingQuery = z.infer<typeof trackingQuerySchema>;
export type TrajectoryQuery = z.infer<typeof trajectoryQuerySchema>;

import type { JobsOptions } from 'bullmq';

/** Filas do SD DT (os workers de domínio serão acrescentados com os respectivos módulos). */
export const QUEUES = {
	MEDIA_TRANSCODE: 'media-transcode',
	MEDIA_CLEANUP: 'media-cleanup',
	HUIDU_DISPATCH: 'huidu-dispatch',
	FLEET_HEALTH: 'fleet-health',
	MIDNIGHT_CLEANUP: 'midnight-cleanup',
	NOTIFICATIONS: 'notifications',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

export const DOMAIN_QUEUES = [
	QUEUES.MEDIA_TRANSCODE,
	QUEUES.MEDIA_CLEANUP,
	QUEUES.HUIDU_DISPATCH,
	QUEUES.FLEET_HEALTH,
	QUEUES.MIDNIGHT_CLEANUP,
] as const;

export type DomainQueueName = (typeof DOMAIN_QUEUES)[number];

/** Política comum: retries com backoff e limpeza para o Redis não crescer sem limite. */
export const defaultJobOptions = {
	attempts: 3,
	backoff: { type: 'exponential', delay: 2_000 },
	removeOnComplete: { age: 24 * 3600, count: 10_000 },
	removeOnFail: { age: 7 * 24 * 3600 },
} satisfies JobsOptions;

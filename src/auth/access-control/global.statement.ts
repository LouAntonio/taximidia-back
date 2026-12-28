import { createAccessControl } from 'better-auth/plugins/access';

export const globalStatement = {
	user: ['read', 'create', 'update', 'delete', 'ban'],
	staff: ['read', 'manage'],
	creative: ['read', 'review', 'reject'],
	campaign: ['read', 'review', 'reject'],
	vehicle: ['read', 'create', 'update', 'delete'],
	screen: ['read', 'create', 'update', 'delete'],
	simCard: ['read', 'create', 'update', 'delete'],
	zone: ['read', 'create', 'update', 'delete'],
	invoice: ['read', 'create', 'update'],
	paymentProof: ['read', 'review', 'reject'],
	payout: ['read', 'create', 'approve', 'pay'],
	queueDashboard: ['read', 'manage'],
	settings: ['read', 'update'],
	auditLog: ['read'],
} as const;

export const globalAc = createAccessControl(globalStatement);

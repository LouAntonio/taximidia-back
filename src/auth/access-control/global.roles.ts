import { globalAc } from './global.statement.js';

/** Papéis globais (User.role) — o poder externo vem da Organização/Member. */
export const globalRoles = {
	ADMIN: globalAc.newRole({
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
	}),
	MODERATOR: globalAc.newRole({
		creative: ['read', 'review', 'reject'],
		campaign: ['read', 'review', 'reject'],
		vehicle: ['read'],
		screen: ['read'],
		zone: ['read'],
		auditLog: ['read'],
	}),
	FLEET_MANAGER: globalAc.newRole({
		vehicle: ['read', 'create', 'update', 'delete'],
		screen: ['read', 'create', 'update', 'delete'],
		simCard: ['read', 'create', 'update', 'delete'],
		zone: ['read', 'create', 'update', 'delete'],
		auditLog: ['read'],
	}),
	FINANCE: globalAc.newRole({
		invoice: ['read', 'create', 'update'],
		paymentProof: ['read', 'review', 'reject'],
		payout: ['read', 'create', 'approve', 'pay'],
		auditLog: ['read'],
	}),
	USER: globalAc.newRole({}),
} as const;

export const staffGlobalRoles = [
	'ADMIN',
	'MODERATOR',
	'FLEET_MANAGER',
	'FINANCE',
] as const;

import { createAccessControl } from 'better-auth/plugins/access';

export const organizationStatement = {
	organization: ['read', 'update', 'delete'],
	member: ['read', 'create', 'update', 'delete'],
	invitation: ['create', 'cancel'],
	campaign: ['read', 'create', 'update', 'delete'],
	creative: ['read', 'create', 'update', 'delete'],
	invoice: ['read', 'pay'],
	payment: ['read', 'create'],
	fleet: ['read', 'update'],
	report: ['read'],
	auditLog: ['read'],
} as const;

export const organizationAc = createAccessControl(organizationStatement);

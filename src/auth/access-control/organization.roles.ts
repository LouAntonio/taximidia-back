import { organizationAc } from './organization.statement.js';

/** Papéis de Member.role dentro de uma Organization (ADVERTISER | FLEET_PARTNER). */
export const organizationRoles = {
	owner: organizationAc.newRole({
		organization: ['read', 'update', 'delete'],
		member: ['read', 'create', 'update', 'delete'],
		invitation: ['create', 'cancel'],
		auditLog: ['read'],
		campaign: ['read', 'create', 'update', 'delete'],
		creative: ['read', 'create', 'update', 'delete'],
		invoice: ['read', 'pay'],
		payment: ['read', 'create'],
		fleet: ['read', 'update'],
		report: ['read'],
	}),
	admin: organizationAc.newRole({
		organization: ['read', 'update'],
		member: ['read', 'create', 'update', 'delete'],
		invitation: ['create', 'cancel'],
		auditLog: ['read'],
		campaign: ['read', 'create', 'update', 'delete'],
		creative: ['read', 'create', 'update', 'delete'],
		invoice: ['read', 'pay'],
		payment: ['read', 'create'],
		fleet: ['read', 'update'],
		report: ['read'],
	}),
	campaign_manager: organizationAc.newRole({
		campaign: ['read', 'create', 'update'],
		creative: ['read', 'create', 'update'],
		report: ['read'],
	}),
	billing_manager: organizationAc.newRole({
		invoice: ['read', 'pay'],
		payment: ['read', 'create'],
		report: ['read'],
	}),
	fleet_supervisor: organizationAc.newRole({
		fleet: ['read'],
		report: ['read'],
	}),
	viewer: organizationAc.newRole({
		organization: ['read'],
		campaign: ['read'],
		creative: ['read'],
		invoice: ['read'],
		fleet: ['read'],
		report: ['read'],
	}),
} as const;

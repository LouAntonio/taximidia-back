import { globalRoles } from './global.roles.js';
import { organizationRoles } from './organization.roles.js';
import {
	globalPermissionsMap,
	organizationPermissionsMap,
} from './permissions-map.js';

describe('permissions-map (fonte única derivada de access-control)', () => {
	it('globalPermissionsMap espelha statements de globalRoles', () => {
		for (const [role, definition] of Object.entries(globalRoles)) {
			expect(globalPermissionsMap[role]).toEqual(definition.statements);
		}
		expect(globalPermissionsMap.ADMIN?.creative).toEqual([
			'read',
			'review',
			'reject',
		]);
		expect(globalPermissionsMap.USER).toEqual({});
		expect(globalPermissionsMap.FINANCE?.creative).toBeUndefined();
	});

	it('organizationPermissionsMap espelha statements de organizationRoles', () => {
		for (const [role, definition] of Object.entries(organizationRoles)) {
			expect(organizationPermissionsMap[role]).toEqual(
				definition.statements,
			);
		}
		expect(organizationPermissionsMap.owner?.organization).toContain(
			'delete',
		);
		expect(
			organizationPermissionsMap.campaign_manager?.organization,
		).toBeUndefined();
	});
});

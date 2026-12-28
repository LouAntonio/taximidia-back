import { globalRoles } from './global.roles.js';
import { organizationRoles } from './organization.roles.js';

/**
 * Fonte única dos mapas de permissões expostos pela API
 * (`GET /users/me/permissions` e permissões da organização).
 * Derivados directamente das declarações de `globalRoles` /
 * `organizationRoles` — nunca manter cópias manuais nos services.
 */
export type PermissionsMap = Record<
	string,
	Record<string, readonly string[]>
>;

function toPermissionsMap(
	roles: Record<string, { statements: Record<string, readonly string[]> }>,
): PermissionsMap {
	return Object.fromEntries(
		Object.entries(roles).map(([role, definition]) => [
			role,
			definition.statements,
		]),
	);
}

export const globalPermissionsMap: PermissionsMap =
	toPermissionsMap(globalRoles);

export const organizationPermissionsMap: PermissionsMap =
	toPermissionsMap(organizationRoles);

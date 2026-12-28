import { ForbiddenException } from '@nestjs/common';
import type { UserSession } from '@thallesp/nestjs-better-auth';
import type { GlobalRole } from '../generated/prisma/enums.js';
import type { Auth } from './auth.js';

export type Session = UserSession<Auth>;

/** Nunca confiar no organizationId do cliente: usar sempre a sessão activa. */
export function requireActiveOrganizationId(session: Session | null): string {
	const organizationId = (
		session?.session as
			| (Session['session'] & { activeOrganizationId?: string | null })
			| undefined
	)?.activeOrganizationId;
	if (!organizationId) {
		throw new ForbiddenException('Active organization is required');
	}
	return organizationId;
}

export function globalRoleOf(session: Session | null): GlobalRole | undefined {
	return (session?.user as { role?: GlobalRole } | undefined)?.role;
}

export function isStaffRole(role: GlobalRole | undefined): boolean {
	return (
		role === 'ADMIN' ||
		role === 'MODERATOR' ||
		role === 'FLEET_MANAGER' ||
		role === 'FINANCE'
	);
}

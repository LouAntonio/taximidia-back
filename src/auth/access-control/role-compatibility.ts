import type {
	MemberRole,
	OrganizationType,
} from '../../generated/prisma/enums.js';

const allowedRolesByOrganizationType: Record<
	OrganizationType,
	readonly MemberRole[]
> = {
	ADVERTISER: [
		'owner',
		'admin',
		'campaign_manager',
		'billing_manager',
		'viewer',
	],
	FLEET_PARTNER: ['owner', 'admin', 'fleet_supervisor', 'viewer'],
};

/** Garante que um Member.role é válido para o tipo de organização (integridade dos 2 níveis). */
export function isMemberRoleAllowedForOrganizationType(
	organizationType: string,
	memberRole: string,
): boolean {
	return (
		allowedRolesByOrganizationType[
			organizationType as OrganizationType
		]?.includes(memberRole as MemberRole) ?? false
	);
}

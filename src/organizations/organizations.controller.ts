import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	Headers,
	Param,
	Patch,
	Post,
	Put,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { toWebHeaders } from '../users/http-headers.js';
import { OrganizationsService } from './organizations.service.js';
import {
	confirmOrgLogoSchema,
	createOrgLogoUploadSchema,
	deleteOrgLogoSchema,
	inviteMemberSchema,
	orgIdParamSchema,
	orgInvitationParamSchema,
	orgMemberParamSchema,
	removeMemberSchema,
	transferOwnershipSchema,
	updateMemberRoleSchema,
	updateOrganizationSchema,
	upsertAdvertiserBillingProfileSchema,
	upsertFleetPayoutProfileSchema,
	upsertOrganizationProfileSchema,
	type InviteMemberInput,
	type TransferOwnershipInput,
	type UpdateMemberRoleInput,
	type UpdateOrganizationInput,
	type UpsertAdvertiserBillingProfileInput,
	type UpsertFleetPayoutProfileInput,
	type UpsertOrganizationProfileInput,
} from './organizations.schemas.js';

type RawHeaders = Record<string, string | string[] | undefined>;

@Controller('organizations')
export class OrganizationsController {
	constructor(private readonly organizations: OrganizationsService) {}

	@Get(':id')
	getOrganization(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.organizations.getOrganizationForMember(
			params.id,
			session.user.id,
			(session.user as any).role,
		);
	}

	@Patch(':id')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	updateOrganization(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: updateOrganizationSchema })
		body: UpdateOrganizationInput,
		@Session() session: UserSession,
	) {
		return this.organizations.updateOrganization(
			params.id,
			session.user.id,
			body,
			session.session.createdAt,
		);
	}

	@Post(':id/logo/uploads')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	createLogoUpload(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: createOrgLogoUploadSchema })
		body: {
			filename: string;
			mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
			fileSizeBytes: number;
		},
		@Session() session: UserSession,
	) {
		return this.organizations.createLogoUpload(
			params.id,
			session.user.id,
			body.filename,
			body.mimeType,
			body.fileSizeBytes,
		);
	}

	@Post(':id/logo/confirm')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	confirmLogo(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: confirmOrgLogoSchema })
		body: { key: string; currentPassword?: string },
		@Session() session: UserSession,
	) {
		return this.organizations.confirmLogo(
			params.id,
			session.user.id,
			body.key,
			session.session.createdAt,
			body.currentPassword,
		);
	}

	@Delete(':id/logo')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	deleteLogo(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: deleteOrgLogoSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
	) {
		return this.organizations.deleteLogo(
			params.id,
			session.user.id,
			session.session.createdAt,
			body.currentPassword,
		);
	}

	@Put(':id/profile')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	upsertProfile(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: upsertOrganizationProfileSchema })
		body: UpsertOrganizationProfileInput,
		@Session() session: UserSession,
	) {
		return this.organizations.upsertOrganizationProfile(
			params.id,
			session.user.id,
			body,
			session.session.createdAt,
		);
	}

	@Get(':id/profile')
	getProfile(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.organizations.getOrganizationProfile(
			params.id,
			session.user.id,
			(session.user as any).role,
		);
	}

	@Put(':id/advertiser/billing-profile')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	upsertAdvertiserBillingProfile(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: upsertAdvertiserBillingProfileSchema })
		body: UpsertAdvertiserBillingProfileInput,
		@Session() session: UserSession,
	) {
		return this.organizations.upsertAdvertiserBillingProfile(
			params.id,
			session.user.id,
			body,
			session.session.createdAt,
		);
	}

	@Put(':id/fleet/payout-profile')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	upsertFleetPayoutProfile(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: upsertFleetPayoutProfileSchema })
		body: UpsertFleetPayoutProfileInput,
		@Session() session: UserSession,
	) {
		return this.organizations.upsertFleetPayoutProfile(
			params.id,
			session.user.id,
			body,
			session.session.createdAt,
		);
	}

	@Get(':id/permissions')
	getPermissions(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.organizations.getMyOrganizationPermissions(
			params.id,
			session.user.id,
		);
	}

	@Get(':id/members')
	listMembers(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.organizations.listMembers(
			params.id,
			session.user.id,
			(session.user as any).role,
		);
	}

	@Post(':id/members/invite')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	inviteMember(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: inviteMemberSchema }) body: InviteMemberInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.organizations.inviteMember(
			params.id,
			session.user.id,
			body,
			toWebHeaders(headers),
		);
	}

	@Patch(':id/members/:memberId/role')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	updateMemberRole(
		@Param({ schema: orgMemberParamSchema })
		params: { id: string; memberId: string },
		@Body({ schema: updateMemberRoleSchema }) body: UpdateMemberRoleInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.organizations.updateMemberRole(
			params.id,
			session.user.id,
			params.memberId,
			body,
			session.session.createdAt,
			toWebHeaders(headers),
		);
	}

	@Delete(':id/members/:memberId')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	removeMember(
		@Param({ schema: orgMemberParamSchema })
		params: { id: string; memberId: string },
		@Body({ schema: removeMemberSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.organizations.removeMember(
			params.id,
			session.user.id,
			params.memberId,
			session.session.createdAt,
			body.currentPassword,
			toWebHeaders(headers),
		);
	}

	@Post(':id/ownership/transfer')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	transferOwnership(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: transferOwnershipSchema }) body: TransferOwnershipInput,
		@Session() session: UserSession,
	) {
		return this.organizations.transferOwnership(
			params.id,
			session.user.id,
			body,
			session.session.createdAt,
		);
	}

	@Get(':id/invitations')
	listInvitations(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return this.organizations.listInvitations(
			params.id,
			session.user.id,
			(session.user as any).role,
		);
	}

	@Post(':id/invitations/:invitationId/cancel')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	cancelInvitation(
		@Param({ schema: orgInvitationParamSchema })
		params: { id: string; invitationId: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.organizations.cancelInvitation(
			params.id,
			session.user.id,
			params.invitationId,
			toWebHeaders(headers),
		);
	}

	@Post(':id/invitations/:invitationId/resend')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	resendInvitation(
		@Param({ schema: orgInvitationParamSchema })
		params: { id: string; invitationId: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return this.organizations.resendInvitation(
			params.id,
			session.user.id,
			params.invitationId,
			toWebHeaders(headers),
		);
	}
}

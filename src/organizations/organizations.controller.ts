import { Session, type UserSession } from '@thallesp/nestjs-better-auth';
import {
	Body,
	Controller,
	Delete,
	Get,
	HttpCode,
	HttpStatus,
	Headers,
	Param,
	Patch,
	Post,
	Put,
	Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiBearerAuth } from '@nestjs/swagger';
import { formatResponse } from '../common/response.util';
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
@ApiBearerAuth()
export class OrganizationsController {
	constructor(private readonly organizations: OrganizationsService) {}

	@Get(':id')
	@HttpCode(HttpStatus.OK)
	getOrganization(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.getOrganizationForMember(
				params.id,
				session.user.id,
				(session.user as any).role,
			),
			'Organização encontrada',
		);
	}

	@Patch(':id')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	updateOrganization(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: updateOrganizationSchema })
		body: UpdateOrganizationInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.updateOrganization(
				params.id,
				session.user.id,
				body,
				session.session.createdAt,
			),
			'Organização atualizada',
		);
	}

	@Post(':id/logo/uploads')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.CREATED)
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
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.organizations.createLogoUpload(
				params.id,
				session.user.id,
				body.filename,
				body.mimeType,
				body.fileSizeBytes,
			),
			'Upload de logo iniciado',
		);
	}

	@Post(':id/logo/confirm')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	confirmLogo(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: confirmOrgLogoSchema })
		body: { key: string; currentPassword?: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.confirmLogo(
				params.id,
				session.user.id,
				body.key,
				session.session.createdAt,
				body.currentPassword,
			),
			'Logo confirmado',
		);
	}

	@Delete(':id/logo')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	deleteLogo(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: deleteOrgLogoSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.deleteLogo(
				params.id,
				session.user.id,
				session.session.createdAt,
				body.currentPassword,
			),
			'Logo removido',
		);
	}

	@Put(':id/profile')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	upsertProfile(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: upsertOrganizationProfileSchema })
		body: UpsertOrganizationProfileInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.upsertOrganizationProfile(
				params.id,
				session.user.id,
				body,
				session.session.createdAt,
			),
			'Perfil atualizado',
		);
	}

	@Get(':id/profile')
	@HttpCode(HttpStatus.OK)
	getProfile(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.getOrganizationProfile(
				params.id,
				session.user.id,
				(session.user as any).role,
			),
			'Perfil da organização',
		);
	}

	@Put(':id/advertiser/billing-profile')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	upsertAdvertiserBillingProfile(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: upsertAdvertiserBillingProfileSchema })
		body: UpsertAdvertiserBillingProfileInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.upsertAdvertiserBillingProfile(
				params.id,
				session.user.id,
				body,
				session.session.createdAt,
			),
			'Perfil de faturação atualizado',
		);
	}

	@Put(':id/fleet/payout-profile')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	upsertFleetPayoutProfile(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: upsertFleetPayoutProfileSchema })
		body: UpsertFleetPayoutProfileInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.upsertFleetPayoutProfile(
				params.id,
				session.user.id,
				body,
				session.session.createdAt,
			),
			'Perfil de payout atualizado',
		);
	}

	@Get(':id/permissions')
	@HttpCode(HttpStatus.OK)
	getPermissions(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.getMyOrganizationPermissions(
				params.id,
				session.user.id,
			),
			'Permissões da organização',
		);
	}

	@Get(':id/members')
	@HttpCode(HttpStatus.OK)
	listMembers(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.listMembers(
				params.id,
				session.user.id,
				(session.user as any).role,
			),
			'Membros da organização',
		);
	}

	@Post(':id/members/invite')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.CREATED)
	inviteMember(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: inviteMemberSchema }) body: InviteMemberInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.CREATED,
			true,
			this.organizations.inviteMember(
				params.id,
				session.user.id,
				body,
				toWebHeaders(headers),
			),
			'Convite enviado',
		);
	}

	@Patch(':id/members/:memberId/role')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	updateMemberRole(
		@Param({ schema: orgMemberParamSchema })
		params: { id: string; memberId: string },
		@Body({ schema: updateMemberRoleSchema }) body: UpdateMemberRoleInput,
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.updateMemberRole(
				params.id,
				session.user.id,
				params.memberId,
				body,
				session.session.createdAt,
				toWebHeaders(headers),
			),
			'Função do membro atualizada',
		);
	}

	@Delete(':id/members/:memberId')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	removeMember(
		@Param({ schema: orgMemberParamSchema })
		params: { id: string; memberId: string },
		@Body({ schema: removeMemberSchema })
		body: { currentPassword?: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.removeMember(
				params.id,
				session.user.id,
				params.memberId,
				session.session.createdAt,
				body.currentPassword,
				toWebHeaders(headers),
			),
			'Membro removido',
		);
	}

	@Post(':id/ownership/transfer')
	@Throttle({ default: { ttl: 600_000, limit: 5 } })
	@HttpCode(HttpStatus.OK)
	transferOwnership(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Body({ schema: transferOwnershipSchema }) body: TransferOwnershipInput,
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.transferOwnership(
				params.id,
				session.user.id,
				body,
				session.session.createdAt,
			),
			'Transferência de ownership',
		);
	}

	@Get(':id/invitations')
	@HttpCode(HttpStatus.OK)
	listInvitations(
		@Param('id', { schema: orgIdParamSchema }) params: { id: string },
		@Session() session: UserSession,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.listInvitations(
				params.id,
				session.user.id,
				(session.user as any).role,
			),
			'Convites da organização',
		);
	}

	@Post(':id/invitations/:invitationId/cancel')
	@Throttle({ default: { ttl: 60_000, limit: 20 } })
	@HttpCode(HttpStatus.OK)
	cancelInvitation(
		@Param({ schema: orgInvitationParamSchema })
		params: { id: string; invitationId: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.cancelInvitation(
				params.id,
				session.user.id,
				params.invitationId,
				toWebHeaders(headers),
			),
			'Convite cancelado',
		);
	}

	@Post(':id/invitations/:invitationId/resend')
	@Throttle({ default: { ttl: 60_000, limit: 10 } })
	@HttpCode(HttpStatus.OK)
	resendInvitation(
		@Param({ schema: orgInvitationParamSchema })
		params: { id: string; invitationId: string },
		@Session() session: UserSession,
		@Headers() headers: RawHeaders,
	) {
		return formatResponse(
			HttpStatus.OK,
			true,
			this.organizations.resendInvitation(
				params.id,
				session.user.id,
				params.invitationId,
				toWebHeaders(headers),
			),
			'Convite reenviado',
		);
	}
}

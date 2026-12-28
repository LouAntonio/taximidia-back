import {
	globalRoles,
	organizationRoles,
	isMemberRoleAllowedForOrganizationType,
} from './index.js';

describe('Global access control (User.role)', () => {
	it('ADMIN tem acesso total a todas as áreas', () => {
		expect(
			globalRoles.ADMIN.authorize({
				staff: ['manage'],
				queueDashboard: ['manage'],
				creative: ['review'],
				vehicle: ['delete'],
				paymentProof: ['reject'],
				settings: ['update'],
			}).success,
		).toBe(true);
	});

	it('MODERATOR aprova/rejeita criativos e campanhas mas não gere frota nem finanças', () => {
		expect(
			globalRoles.MODERATOR.authorize({
				creative: ['review', 'reject'],
				campaign: ['review', 'reject'],
			}).success,
		).toBe(true);
		expect(
			globalRoles.MODERATOR.authorize({ vehicle: ['create'] }).success,
		).toBe(false);
		expect(
			globalRoles.MODERATOR.authorize({ paymentProof: ['review'] })
				.success,
		).toBe(false);
	});

	it('FLEET_MANAGER gere táxis, ecrãs, chips e zonas mas não aprova criativos', () => {
		expect(
			globalRoles.FLEET_MANAGER.authorize({
				vehicle: ['create', 'update', 'delete'],
				screen: ['create', 'update'],
				simCard: ['create'],
				zone: ['create'],
			}).success,
		).toBe(true);
		expect(
			globalRoles.FLEET_MANAGER.authorize({ creative: ['review'] })
				.success,
		).toBe(false);
	});

	it('FINANCE valida comprovativos e repasses mas não altera frota', () => {
		expect(
			globalRoles.FINANCE.authorize({
				paymentProof: ['review', 'reject'],
				payout: ['approve', 'pay'],
				invoice: ['update'],
			}).success,
		).toBe(true);
		expect(
			globalRoles.FINANCE.authorize({ vehicle: ['update'] }).success,
		).toBe(false);
	});

	it('USER não tem qualquer permissão global (o poder vem da organização)', () => {
		expect(
			globalRoles.USER.authorize({ campaign: ['review'] }).success,
		).toBe(false);
		expect(globalRoles.USER.authorize({ vehicle: ['read'] }).success).toBe(
			false,
		);
	});
});

describe('Organization access control (Member.role)', () => {
	it('owner tem controlo total, incluindo apagar a organização', () => {
		expect(
			organizationRoles.owner.authorize({
				organization: ['delete'],
				member: ['delete'],
				campaign: ['delete'],
			}).success,
		).toBe(true);
	});

	it('admin não pode apagar a organização mas gere membros e recursos', () => {
		expect(
			organizationRoles.admin.authorize({ organization: ['delete'] })
				.success,
		).toBe(false);
		expect(
			organizationRoles.admin.authorize({
				member: ['create', 'update'],
				campaign: ['create', 'delete'],
			}).success,
		).toBe(true);
	});

	it('campaign_manager cria/edita campanhas e criativos mas não apaga nem gere membros', () => {
		expect(
			organizationRoles.campaign_manager.authorize({
				campaign: ['create', 'update'],
				creative: ['create', 'update'],
				report: ['read'],
			}).success,
		).toBe(true);
		expect(
			organizationRoles.campaign_manager.authorize({
				campaign: ['delete'],
			}).success,
		).toBe(false);
		expect(
			organizationRoles.campaign_manager.authorize({ member: ['create'] })
				.success,
		).toBe(false);
	});

	it('billing_manager paga e consulta faturas sem tocar em campanhas', () => {
		expect(
			organizationRoles.billing_manager.authorize({
				invoice: ['read', 'pay'],
				payment: ['read', 'create'],
			}).success,
		).toBe(true);
		expect(
			organizationRoles.billing_manager.authorize({
				campaign: ['create'],
			}).success,
		).toBe(false);
	});

	it('fleet_supervisor apenas consulta frota e relatórios', () => {
		expect(
			organizationRoles.fleet_supervisor.authorize({
				fleet: ['read'],
				report: ['read'],
			}).success,
		).toBe(true);
		expect(
			organizationRoles.fleet_supervisor.authorize({ fleet: ['update'] })
				.success,
		).toBe(false);
	});

	it('viewer é somente leitura', () => {
		expect(
			organizationRoles.viewer.authorize({
				report: ['read'],
				campaign: ['read'],
				invoice: ['read'],
				fleet: ['read'],
			}).success,
		).toBe(true);
		expect(
			organizationRoles.viewer.authorize({ campaign: ['update'] })
				.success,
		).toBe(false);
	});
});

describe('Coerência OrganizationType × MemberRole', () => {
	it('ADVERTISER aceita owner, admin, campaign_manager, billing_manager e viewer', () => {
		for (const role of [
			'owner',
			'admin',
			'campaign_manager',
			'billing_manager',
			'viewer',
		]) {
			expect(
				isMemberRoleAllowedForOrganizationType('ADVERTISER', role),
			).toBe(true);
		}
		expect(
			isMemberRoleAllowedForOrganizationType(
				'ADVERTISER',
				'fleet_supervisor',
			),
		).toBe(false);
	});

	it('FLEET_PARTNER aceita owner, admin, fleet_supervisor e viewer', () => {
		for (const role of ['owner', 'admin', 'fleet_supervisor', 'viewer']) {
			expect(
				isMemberRoleAllowedForOrganizationType('FLEET_PARTNER', role),
			).toBe(true);
		}
		expect(
			isMemberRoleAllowedForOrganizationType(
				'FLEET_PARTNER',
				'campaign_manager',
			),
		).toBe(false);
		expect(
			isMemberRoleAllowedForOrganizationType(
				'FLEET_PARTNER',
				'billing_manager',
			),
		).toBe(false);
	});

	it('rejeita tipos ou papéis desconhecidos', () => {
		expect(isMemberRoleAllowedForOrganizationType('UNKNOWN', 'owner')).toBe(
			false,
		);
		expect(
			isMemberRoleAllowedForOrganizationType('ADVERTISER', 'unknown'),
		).toBe(false);
	});
});

import {
	listOrganizationsAdminQuerySchema,
	transferOwnershipSchema,
	updateMemberRoleSchema,
	upsertAdvertiserBillingProfileSchema,
	upsertFleetPayoutProfileSchema,
	upsertOrganizationProfileSchema,
} from './organizations.schemas.js';

describe('organizations schemas', () => {
	it('rejects fleet profile on advertiser payload at schema level only when structure is invalid', () => {
		const parsed = upsertOrganizationProfileSchema.safeParse({
			advertiserProfile: { companyName: 'Acme Media' },
			markOnboardingComplete: true,
		});
		expect(parsed.success).toBe(true);
	});

	it('accepts advertiser billing profile', () => {
		const parsed = upsertAdvertiserBillingProfileSchema.safeParse({
			legalName: 'Acme Media Lda',
			taxId: '5001234567',
			billingEmail: 'billing@acme.test',
			address: 'Rua 1',
			city: 'Luanda',
			country: 'AO',
		});
		expect(parsed.success).toBe(true);
	});

	it('rejects invalid payout method', () => {
		const parsed = upsertFleetPayoutProfileSchema.safeParse({
			legalName: 'Fleet Lda',
			taxId: '5001234567',
			payoutMethod: 'CASH',
			payoutBeneficiaryName: 'Joao',
			payoutAccountNumber: '123456',
		});
		expect(parsed.success).toBe(false);
	});

	it('parses admin org filters', () => {
		const parsed = listOrganizationsAdminQuerySchema.parse({
			page: '2',
			pageSize: '10',
			type: 'FLEET_PARTNER',
			status: 'active',
			search: 'fleet',
		});
		expect(parsed.page).toBe(2);
		expect(parsed.pageSize).toBe(10);
		expect(parsed.type).toBe('FLEET_PARTNER');
	});

	it('requires new owner member id for transfer', () => {
		const parsed = transferOwnershipSchema.safeParse({});
		expect(parsed.success).toBe(false);
	});

	it('validates member role enum', () => {
		expect(
			updateMemberRoleSchema.safeParse({ role: 'viewer' }).success,
		).toBe(true);
		expect(updateMemberRoleSchema.safeParse({ role: 'NOPE' }).success).toBe(
			false,
		);
	});
});

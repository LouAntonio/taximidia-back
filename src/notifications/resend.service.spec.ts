// eslint-disable-import
import { ResendService } from './resend.service.js';

describe('ResendService (unit)', () => {
	it('deve ser instanciado com configuração mock', () => {
		const mockConfig = {
			get: jest.fn().mockImplementation((key: string) => {
				if (key === 'RESEND_API_KEY') return 're_send_api_key_test';
				if (key === 'MAIL_FROM') return 'test@example.com';
				return undefined;
			}),
		};

		const service = new (ResendService as any)(mockConfig);
		expect(service).toBeDefined();
		expect(service.isConfigured()).toBe(true);
	});

	it('deve não estar configurado quando não houver API key', () => {
		const mockConfig = {
			get: jest.fn().mockImplementation((key: string) => {
				if (key === 'RESEND_API_KEY') return undefined;
				if (key === 'MAIL_FROM') return 'test@example.com';
				return undefined;
			}),
		};

		const service = new (ResendService as any)(mockConfig);
		expect(service).toBeDefined();
		expect(service.isConfigured()).toBe(false);
	});
});

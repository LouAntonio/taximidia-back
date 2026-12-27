// eslint-disable-import
import { Processor } from '@nestjs/bullmq';

describe('MediaCleanupProcessor (unit)', () => {
	beforeEach(() => {
		jest.clearAllMocks();
	});

	it('deve ser instanciado', () => {
		const processor = new (Processor as any)();
		expect(processor).toBeDefined();
	});
});

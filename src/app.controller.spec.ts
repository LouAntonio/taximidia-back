import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';

describe('AppController', () => {
	let appController: AppController;

	beforeEach(async () => {
		const app: TestingModule = await Test.createTestingModule({
			controllers: [AppController],
		}).compile();

		appController = app.get<AppController>(AppController);
	});

	describe('root', () => {
		it('should invoke res.json with the correct format', () => {
			const res = { json: jest.fn() } as any;
			appController.root(res);
			expect(res.json).toHaveBeenCalledWith(
				expect.objectContaining({
					status: 'API online',
				}),
			);
		});
	});
});

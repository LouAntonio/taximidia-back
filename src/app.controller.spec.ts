import { Test, TestingModule } from '@nestjs/testing';
import { AppController } from './app.controller';
import { AppService } from './app.service';

describe('AppController', () => {
	let appController: AppController;

	beforeEach(async () => {
		const app: TestingModule = await Test.createTestingModule({
			controllers: [AppController],
			providers: [AppService],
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

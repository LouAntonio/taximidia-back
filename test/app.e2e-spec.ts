import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('AppController (e2e)', () => {
	let app: INestApplication<App>;

	beforeEach(async () => {
		const moduleFixture: TestingModule = await Test.createTestingModule({
			imports: [AppModule],
		}).compile();

		app = moduleFixture.createNestApplication();
		await app.init();
	});

	it('/ (GET)', async () => {
		const response = await request(app.getHttpServer())
			.get('/')
			.expect(200);
		expect(response.body).toMatchObject({ status: 'API online' });
		expect(response.body.uptime).toEqual(expect.any(String));
		expect(response.body.timestamp).toEqual(
			expect.stringContaining('(Luanda)'),
		);
	});

	afterEach(async () => {
		await app.close();
	});
});

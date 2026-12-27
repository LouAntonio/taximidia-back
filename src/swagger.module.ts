import { Module } from '@nestjs/common';
import { SwaggerModule, DocumentBuilder } from '@nestjs/swagger';

@Module({
	exports: [],
})
export class SwaggerConfigModule {
	static configure(app: any) {
		const config = new DocumentBuilder()
			.setTitle('TaxiMidia API')
			.setDescription('API do backend TaxiMidia - NestJS com Better Auth')
			.setVersion('1.0.0')
			.addTag('health', 'Health check endpoints')
			.addTag('users', 'Endpoints de usuário (self-service)')
			.addTag('admin/users', 'Endpoints de administração de usuários')
			.addTag('organizations', 'Endpoints de organização')
			.addTag(
				'admin/organizations',
				'Endpoints de administração de organizações',
			)
			.addTag('media', 'Endpoints de mídia/upload')
			.addTag('fleet', 'Endpoints da frota')
			.addTag('auth', 'Autenticação (Better Auth)')
			.addTag('throttling', 'Rate limiting')
			.addTag('queues', 'Fila BullMQ')
			.addTag('zones', 'Zones')
			.addTag('geo', 'Geo')
			.addTag('audit', 'Audit')
			.addTag('common', 'Comum');

		const document = SwaggerModule.createDocument(app, config.build());

		SwaggerModule.setup('api-docs', app, document, {
			customSiteTitle: 'TaxiMidia API Documentation',
			customfavIcon: 'favicon.ico',
			customJs: undefined,
		});
	}
}

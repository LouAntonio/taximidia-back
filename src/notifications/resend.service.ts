import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import type { Env } from '../config/env.validation.js';
import type { EmailJobData } from './email.types.js';

/** Envio de e-mails transaccionais via Resend (magic link, verificação/reset, moderação, faturas, alertas). */
@Injectable()
export class ResendService {
	private readonly logger = new Logger(ResendService.name);
	private readonly client?: Resend;
	private readonly from: string;

	constructor(config: ConfigService<Env, true>) {
		const apiKey = config.get('RESEND_API_KEY', { infer: true });
		this.from = config.get('MAIL_FROM', { infer: true });
		if (apiKey) {
			this.client = new Resend(apiKey);
		}
	}

	isConfigured(): boolean {
		return Boolean(this.client);
	}

	async send(payload: EmailJobData): Promise<string | null> {
		if (!this.client) {
			this.logger.warn(
				`RESEND_API_KEY não configurado; e-mail "${payload.subject}" não enviado` +
					(process.env.NODE_ENV === 'production'
						? ''
						: ` [dev] ${payload.text ?? ''}`),
			);
			return null;
		}

		const { data, error } = await this.client.emails.send({
			from: payload.from ?? this.from,
			to: payload.to,
			subject: payload.subject,
			html: payload.html,
			text: payload.text,
		});

		if (error) {
			throw new Error(`Resend: ${error.message}`);
		}
		return data?.id ?? null;
	}
}

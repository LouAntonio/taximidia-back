import { createTransport } from 'nodemailer';

export interface MagicLinkConfig {
	smtpHost?: string;
	smtpPort?: number;
	smtpUser?: string;
	smtpPassword?: string;
	mailFrom?: string;
}

/** Envia magic links por SMTP; em dev sem SMTP apenas regista o URL no console. */
export async function sendMagicLinkEmail(
	config: MagicLinkConfig,
	params: { email: string; url: string },
): Promise<void> {
	if (!config.smtpHost) {
		console.warn(
			`[magic-link] SMTP não configurado; link para ${params.email}: ${params.url}`,
		);
		return;
	}

	const transport = createTransport({
		host: config.smtpHost,
		port: config.smtpPort ?? 587,
		secure: (config.smtpPort ?? 587) === 465,
		auth: config.smtpUser
			? { user: config.smtpUser, pass: config.smtpPassword ?? '' }
			: undefined,
	});

	await transport.sendMail({
		from: config.mailFrom ?? 'no-reply@taximidia.pt',
		to: params.email,
		subject: 'TaxiMidia — início de sessão',
		text: `Clique para iniciar sessão: ${params.url}`,
		html: `<p>Clique para iniciar sessão na plataforma TaxiMidia:</p><p><a href="${params.url}">Entrar</a></p>`,
	});
}

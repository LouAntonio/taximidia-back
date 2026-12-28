export interface EmailJobData {
	to: string | string[];
	subject: string;
	html: string;
	text?: string;
	from?: string;
	/** X-Request-Id do request que enfileirou o email (propagação para workers/audit). */
	requestId?: string;
}

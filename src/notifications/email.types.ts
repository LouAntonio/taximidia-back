export interface EmailJobData {
	to: string | string[];
	subject: string;
	html: string;
	text?: string;
	from?: string;
}

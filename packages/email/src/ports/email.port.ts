import type { SendEmailOptions } from './email.types.js';

export abstract class EmailPort {
  abstract sendEmail(toEmail: string | readonly string[], subject: string, body: string, options?: SendEmailOptions): Promise<void>;
}

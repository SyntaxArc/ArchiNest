import type { EmailAttachmentDto } from '@archinest/core';

export interface SendEmailOptions {
  cc?: string | readonly string[];
  bcc?: string | readonly string[];
  attachments?: readonly (string | EmailAttachmentDto)[];
  html?: boolean;
  template?: string;
  templateVars?: Readonly<Record<string, unknown>>;
}

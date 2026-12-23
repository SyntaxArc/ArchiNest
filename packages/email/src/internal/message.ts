import { basename } from 'node:path';
import MailComposer from 'nodemailer/lib/mail-composer';
import { ConfigurationError, EmailAttachmentType, InvalidArgumentError } from '@archinest/core';
import type { EmailAttachmentDto } from '@archinest/core';
import type { AttachmentHandler } from '../adapters/attachment-handler.js';
import type { SendEmailOptions } from '../ports/email.types.js';

const LINE_BREAK = /[\r\n]/;

export function addresses(value: string | readonly string[] | undefined): string[] {
  if (value === undefined) return [];
  return (typeof value === 'string' ? [value] : [...value]).filter((address) => address !== '');
}

function requireSingleLine(values: readonly string[]): void {
  if (values.some((value) => LINE_BREAK.test(value))) {
    throw new InvalidArgumentError({ argumentName: 'message', reason: 'invalid_header' });
  }
}

export async function renderTemplate(template: string, variables: Readonly<Record<string, unknown>>): Promise<string> {
  let nunjucks: typeof import('nunjucks');
  try {
    nunjucks = (await import('nunjucks')).default;
  } catch (error) {
    throw new ConfigurationError(
      { operation: 'email_template', reason: 'nunjucks is not installed; install it to render email templates' },
      { cause: error },
    );
  }
  try {
    return new nunjucks.Environment(null, { autoescape: false }).renderString(template, { ...variables });
  } catch (error) {
    throw new InvalidArgumentError({ argumentName: 'template' }, { cause: error });
  }
}

export interface MessageInput {
  from: string;
  to: string[];
  cc: string[];
  bcc: string[];
  subject: string;
  body: string;
}

export async function buildMessage(
  input: MessageInput,
  options: SendEmailOptions,
  handler: AttachmentHandler,
): Promise<Buffer> {
  const { from, to, cc, bcc, subject } = input;
  const body = options.template === undefined ? input.body : await renderTemplate(options.template, options.templateVars ?? {});
  const attachments: EmailAttachmentDto[] = [];
  for (const attachment of options.attachments ?? []) {
    attachments.push(
      typeof attachment === 'string'
        ? await handler.createAttachment(attachment, basename(attachment), EmailAttachmentType.File)
        : attachment,
    );
  }
  requireSingleLine([from, subject, ...to, ...cc, ...bcc]);
  requireSingleLine(attachments.flatMap((item) => [item.filename, item.contentType, item.contentId ?? '']));
  return new MailComposer({
    from,
    to,
    cc,
    bcc,
    subject,
    ...(options.html === true ? { html: body } : { text: body }),
    attachments: attachments.map((item) => ({
      filename: item.filename,
      content: Buffer.from(item.content),
      contentType: item.contentType,
      contentDisposition: item.contentDisposition.toLowerCase(),
      ...(item.contentId === undefined ? {} : { cid: item.contentId.slice(1, -1) }),
    })),
  })
    .compile()
    .build();
}

import { basename } from 'node:path';
import MailComposer from 'nodemailer/lib/mail-composer';
import { ConfigurationError, EmailAttachmentType, InvalidArgumentError } from '@archinest/core';
import type { EmailAttachmentDto } from '@archinest/core';
import { collect, exceedsMaxSize } from '../adapters/attachment-handler.js';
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

async function contentOf({ content, maxSize }: EmailAttachmentDto): Promise<Buffer> {
  if (typeof content === 'string') return Buffer.from(content);
  if (content instanceof Uint8Array) return Buffer.from(content);
  if ('readableEnded' in content && content.readableEnded === true) {
    throw new InvalidArgumentError({ argumentName: 'attachment', reason: 'stream_already_read' });
  }
  try {
    return await collect(content, maxSize, () => exceedsMaxSize(maxSize));
  } catch (error) {
    if (error instanceof InvalidArgumentError) throw error;
    throw new InvalidArgumentError({ argumentName: 'attachment', reason: 'create_failed' }, { cause: error });
  }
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
  const contents = await Promise.all(attachments.map(contentOf));
  return new MailComposer({
    from,
    to,
    cc,
    bcc,
    subject,
    ...(options.html === true ? { html: body } : { text: body }),
    attachments: attachments.map((item, index) => ({
      filename: item.filename,
      content: contents[index] as Buffer,
      contentType: item.contentType,
      contentDisposition: item.contentDisposition.toLowerCase(),
      ...(item.contentId === undefined ? {} : { cid: item.contentId.slice(1, -1) }),
    })),
  })
    .compile()
    .build();
}

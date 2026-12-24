import { Readable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { EmailAttachmentDto, EmailAttachmentType, InvalidArgumentError } from '@archinest/core';
import { AttachmentHandler } from '../adapters/attachment-handler.js';
import { buildMessage } from './message.js';

const input = { from: 'a@example.com', to: ['to@example.com'], cc: ['cc@example.com'], bcc: ['hidden@example.com'], subject: 'S', body: 'Body' };
const handler = new AttachmentHandler();

describe('buildMessage', () => {
  it('writes cc but never bcc into the headers', async () => {
    const message = String(await buildMessage(input, {}, handler));
    expect(message).toContain('Cc: cc@example.com');
    expect(message).not.toContain('hidden@example.com');
  });

  it('renders a template without escaping and attaches content', async () => {
    const attachment = await handler.createAttachment(Buffer.from('a,b'), 'data.csv', EmailAttachmentType.Binary);
    const message = String(
      await buildMessage(input, { template: 'Dear {{ name }}', templateVars: { name: '<Bob>' }, attachments: [attachment] }, handler),
    );
    expect(message).toContain('Dear <Bob>');
    expect(message).toContain('Content-Type: text/csv; name=data.csv');
    expect(message).toContain('Content-Disposition: attachment; filename=data.csv');
  });

  it('reads an attachment from a stream once and keeps the size limit', async () => {
    const attachment = (maxSize: number): EmailAttachmentDto =>
      EmailAttachmentDto.of({ content: Readable.from(['streamed ', 'body']), filename: 'a.txt', attachmentType: EmailAttachmentType.Binary, maxSize });
    const once = attachment(100);
    const message = await buildMessage(input, { attachments: [once] }, handler);

    expect(message.toString()).toContain(Buffer.from('streamed body').toString('base64'));
    await expect(buildMessage(input, { attachments: [once] }, handler)).rejects.toThrow(InvalidArgumentError);
    await expect(buildMessage(input, { attachments: [attachment(5)] }, handler)).rejects.toThrow(InvalidArgumentError);
  });

  it('rejects a header with a line break', async () => {
    await expect(buildMessage({ ...input, subject: 'x\r\nBcc: e@example.com' }, {}, handler)).rejects.toThrow(InvalidArgumentError);
  });
});

import { describe, expect, it } from 'vitest';
import { EmailAttachmentType, InvalidArgumentError } from '@archinest/core';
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

  it('rejects a header with a line break', async () => {
    await expect(buildMessage({ ...input, subject: 'x\r\nBcc: e@example.com' }, {}, handler)).rejects.toThrow(InvalidArgumentError);
  });
});

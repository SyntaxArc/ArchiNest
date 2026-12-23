import { describe, expect, it } from 'vitest';
import { InvalidArgumentError } from '../errors/validation.errors.js';
import { EmailAttachmentDispositionType, EmailAttachmentType } from '../types/email.type.js';
import { EmailAttachmentDto } from './email-attachment.dto.js';

const base = { content: 'abc', filename: 'report.PDF', attachmentType: EmailAttachmentType.BINARY, maxSize: 3 };

describe('EmailAttachmentDto', () => {
  it('fills the content type, disposition and content id brackets', () => {
    const attachment = new EmailAttachmentDto({ ...base, contentId: 'logo' });

    expect(attachment.contentType).toBe('application/pdf');
    expect(attachment.contentDisposition).toBe(EmailAttachmentDispositionType.ATTACHMENT);
    expect(attachment.contentId).toBe('<logo>');
    expect(new EmailAttachmentDto({ ...base, filename: 'data.unknown' }).contentType).toBe('application/octet-stream');
  });

  it('keeps explicit values', () => {
    const attachment = new EmailAttachmentDto({ ...base, contentType: 'a/b', contentId: '<x>' });

    expect(attachment.contentType).toBe('a/b');
    expect(attachment.contentId).toBe('<x>');
  });

  it('rejects content above the maximum size and a non-positive maximum', () => {
    expect(() => new EmailAttachmentDto({ ...base, content: Buffer.alloc(4) })).toThrow(InvalidArgumentError);
    expect(() => new EmailAttachmentDto({ ...base, maxSize: 0 })).toThrow(InvalidArgumentError);
  });
});

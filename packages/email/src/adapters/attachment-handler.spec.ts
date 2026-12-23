import { describe, expect, it } from 'vitest';
import { EmailAttachmentType, EmailAttachmentsConfigSection } from '@archinest/core';
import { AttachmentHandler } from './attachment-handler.js';

const download = (hosts: string[] | undefined): Promise<unknown> => {
  const limits = Object.assign(new EmailAttachmentsConfigSection(), { URL_ALLOWED_HOSTS: hosts });
  return new AttachmentHandler(limits).createAttachment('http://127.0.0.1:1/file', 'file.bin', EmailAttachmentType.Url);
};

const reasonOf = (error: unknown): unknown => (error as { details: { reason: unknown } }).details.reason;

describe('URL attachment hosts', () => {
  it('refuses every host when the list is empty', async () => {
    expect(await download([]).catch(reasonOf)).toBe('url_host_not_allowed');
  });

  it('lets any host be asked when the list is unset', async () => {
    expect(await download(undefined).catch(reasonOf)).toBe('create_failed');
  });
});

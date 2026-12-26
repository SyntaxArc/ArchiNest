import { createServer } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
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

describe('URL attachment download', () => {
  let server: Server | undefined;
  let asked: IncomingHttpHeaders = {};

  const serve = async (payload: Buffer, headers: Record<string, string> = {}): Promise<string> => {
    server = createServer((request, response) => {
      asked = request.headers;
      response.writeHead(200, { 'content-length': payload.length, ...headers });
      response.end(payload);
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}/file.bin`;
  };

  afterEach(async () => {
    server?.closeAllConnections();
    await new Promise((resolve) => server?.close(resolve));
  });

  it('rejects a truncated gzip response', async () => {
    const url = await serve(gzipSync('partial attachment').subarray(0, -8), { 'content-encoding': 'gzip' });
    const attachment = new AttachmentHandler().createAttachment(url, 'file.bin', EmailAttachmentType.Url);
    expect(await attachment.catch(reasonOf)).toBe('create_failed');
  });

  it('stops at the first chunk that passes the maximum size', async () => {
    const url = await serve(Buffer.alloc(20, 'x'));
    const attachment = new AttachmentHandler().createAttachment(url, 'file.bin', EmailAttachmentType.Url, { maxSize: 10 });
    expect(await attachment.catch(reasonOf)).toBe('url_content_too_large');
  });

  it('does not follow a redirect', async () => {
    server = createServer((_request, response) => {
      response.writeHead(302, { location: 'http://127.0.0.1:1/elsewhere' });
      response.end();
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/file.bin`;
    const attachment = new AttachmentHandler().createAttachment(url, 'file.bin', EmailAttachmentType.Url);
    expect(await attachment.catch(reasonOf)).toBe('create_failed');
  });

  it('keeps a complete gzip response', async () => {
    const url = await serve(gzipSync('whole attachment'), { 'content-encoding': 'gzip' });
    const attachment = await new AttachmentHandler().createAttachment(url, 'file.bin', EmailAttachmentType.Url);
    expect(Buffer.from(attachment.content as Uint8Array).toString()).toBe('whole attachment');
  });

  it('undoes several codings in the reverse order', async () => {
    const url = await serve(brotliCompressSync(gzipSync('twice packed')), { 'content-encoding': 'gzip, br' });
    const attachment = await new AttachmentHandler().createAttachment(url, 'file.bin', EmailAttachmentType.Url);
    expect(Buffer.from(attachment.content as Uint8Array).toString()).toBe('twice packed');
  });

  it.each(['', 'utf-8'])('keeps the bytes of a response with the content encoding "%s"', async (coding) => {
    const url = await serve(Buffer.from('as sent'), { 'content-encoding': coding });
    const attachment = await new AttachmentHandler().createAttachment(url, 'file.bin', EmailAttachmentType.Url);
    expect(Buffer.from(attachment.content as Uint8Array).toString()).toBe('as sent');
  });

  it('names a user agent and the codings it can undo', async () => {
    const url = await serve(Buffer.from('content'));
    await new AttachmentHandler().createAttachment(url, 'file.bin', EmailAttachmentType.Url);
    expect([asked['user-agent'], asked['accept-encoding']]).toEqual(['node', 'gzip, br']);
  });
});

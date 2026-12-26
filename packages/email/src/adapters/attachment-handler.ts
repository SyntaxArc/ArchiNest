import { readFile } from 'node:fs/promises';
import { get as httpGet } from 'node:http';
import type { IncomingMessage } from 'node:http';
import { get as httpsGet } from 'node:https';
import { pipeline } from 'node:stream';
import type { Readable, Transform } from 'node:stream';
import { createBrotliDecompress, createGunzip, createInflate } from 'node:zlib';
import {
  EmailAttachmentDto,
  EmailAttachmentType,
  EmailAttachmentsConfigSection,
  InvalidArgumentError,
} from '@archinest/core';
import type { EmailAttachmentDispositionType } from '@archinest/core';

export type EmailAttachmentSource = string | Uint8Array | URL | AsyncIterable<Uint8Array | string>;

export interface CreateAttachmentOptions {
  contentType?: string;
  contentDisposition?: EmailAttachmentDispositionType;
  contentId?: string;
  maxSize?: number;
}

function invalidSource(attachmentType: string, source: unknown): InvalidArgumentError {
  return new InvalidArgumentError({ argument: 'source', attachmentType, got: typeof source });
}

export function exceedsMaxSize(maxSize: number): InvalidArgumentError {
  return new InvalidArgumentError({
    argument: 'attachment',
    reason: 'validation_failed',
    detail: `Attachment size exceeds maximum allowed size of ${maxSize} bytes`,
  });
}

function tooLarge(maxSize: number): InvalidArgumentError {
  return new InvalidArgumentError({ argument: 'attachment', reason: 'url_content_too_large', maxSize });
}

const DECODERS: Readonly<Record<string, () => Transform>> = {
  gzip: createGunzip,
  'x-gzip': createGunzip,
  deflate: createInflate,
  br: createBrotliDecompress,
};

function request(url: URL, timeoutMs: number): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const get = url.protocol === 'https:' ? httpsGet : httpGet;
    const headers = { accept: '*/*', 'accept-encoding': 'gzip, br', 'user-agent': 'node' };
    get(url, { headers, signal: AbortSignal.timeout(timeoutMs) }, resolve).once('error', reject);
  });
}

function decoded(response: IncomingMessage): Readable {
  const codings = (response.headers['content-encoding'] ?? '').toLowerCase().split(',');
  const decoders = codings.flatMap((coding) => DECODERS[coding.trim()]?.() ?? []).reverse();
  const last = decoders.at(-1);
  if (last === undefined) return response;
  pipeline([response, ...decoders], () => undefined);
  return last;
}

export async function collect(chunks: AsyncIterable<Uint8Array | string>, limit: number, exceeded: () => Error): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const chunk of chunks) {
    const part = Buffer.from(chunk);
    size += part.length;
    if (size > limit) throw exceeded();
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export class AttachmentHandler {
  constructor(private readonly limits = new EmailAttachmentsConfigSection()) {}

  async createAttachment(
    source: EmailAttachmentSource,
    filename: string,
    attachmentType: EmailAttachmentType,
    options: CreateAttachmentOptions = {},
  ): Promise<EmailAttachmentDto> {
    const { maxSize = this.limits.MAX_SIZE, ...fields } = options;
    let content: Uint8Array;
    try {
      content = await this.read(source, attachmentType, maxSize);
    } catch (error) {
      if (error instanceof InvalidArgumentError) throw error;
      throw new InvalidArgumentError({ argument: 'attachment', reason: 'create_failed' }, { cause: error });
    }
    return EmailAttachmentDto.of({ ...fields, content, filename, attachmentType, maxSize });
  }

  private async read(source: EmailAttachmentSource, type: EmailAttachmentType, maxSize: number): Promise<Uint8Array> {
    switch (type) {
      case EmailAttachmentType.Url:
        return this.download(source, maxSize);
      case EmailAttachmentType.File:
        if (typeof source !== 'string') throw invalidSource(type, source);
        return readFile(source);
      case EmailAttachmentType.Base64:
        if (typeof source !== 'string') throw invalidSource(type, source);
        return Buffer.from(source, 'base64');
      case EmailAttachmentType.Binary:
        if (source instanceof Uint8Array) return source;
        if (typeof source === 'object' && Symbol.asyncIterator in source) {
          return collect(source, maxSize, () => exceedsMaxSize(maxSize));
        }
        throw invalidSource(type, source);
      default:
        throw new InvalidArgumentError({ argument: 'attachment_type', got: String(type) });
    }
  }

  private async download(source: EmailAttachmentSource, maxSize: number): Promise<Uint8Array> {
    if (typeof source !== 'string' && !(source instanceof URL)) throw invalidSource(EmailAttachmentType.Url, source);
    const url = new URL(source);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new InvalidArgumentError({ argument: 'source', reason: 'unsupported_url_scheme' });
    }
    const allowed = this.limits.URL_ALLOWED_HOSTS;
    if (allowed !== undefined && !allowed.includes(url.hostname)) {
      throw new InvalidArgumentError({ argument: 'source', reason: 'url_host_not_allowed' });
    }
    const response = await request(url, this.limits.URL_TIMEOUT * 1000);
    try {
      const status = response.statusCode ?? 0;
      if (status < 200 || status > 299) throw new Error(`The attachment URL answered with status ${status}`);
      return await collect(decoded(response), maxSize, () => tooLarge(maxSize));
    } finally {
      response.destroy();
    }
  }
}

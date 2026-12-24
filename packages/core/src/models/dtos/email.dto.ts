import { InvalidArgumentError } from '../errors/validation.errors.js';
import { EmailAttachmentDispositionType } from '../types/email.type.js';
import type { EmailAttachmentType } from '../types/email.type.js';
import { BaseDto } from './base.dto.js';

type EmailAttachmentContent = string | Uint8Array | AsyncIterable<Uint8Array | string>;

export interface EmailAttachmentFields {
  content: EmailAttachmentContent;
  filename: string;
  contentType?: string;
  contentDisposition?: EmailAttachmentDispositionType;
  contentId?: string;
  attachmentType: EmailAttachmentType;
  maxSize: number;
}

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  bmp: 'image/bmp',
  css: 'text/css',
  csv: 'text/csv',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  gif: 'image/gif',
  gz: 'application/gzip',
  htm: 'text/html',
  html: 'text/html',
  ics: 'text/calendar',
  jpeg: 'image/jpeg',
  jpg: 'image/jpeg',
  js: 'text/javascript',
  json: 'application/json',
  md: 'text/markdown',
  mp3: 'audio/mpeg',
  mp4: 'video/mp4',
  ogg: 'audio/ogg',
  pdf: 'application/pdf',
  png: 'image/png',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  svg: 'image/svg+xml',
  tar: 'application/x-tar',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  txt: 'text/plain',
  wav: 'audio/wav',
  webm: 'video/webm',
  webp: 'image/webp',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  xml: 'application/xml',
  zip: 'application/zip',
};

function contentTypeOf(filename: string): string {
  const extension = filename.slice(filename.lastIndexOf('.') + 1).toLowerCase();
  return (filename.includes('.') ? CONTENT_TYPES[extension] : undefined) ?? 'application/octet-stream';
}

export class EmailAttachmentDto extends BaseDto {
  content: EmailAttachmentContent = '';
  filename = '';
  contentType = 'application/octet-stream';
  contentDisposition = EmailAttachmentDispositionType.Attachment;
  contentId: string | undefined = undefined;
  attachmentType!: EmailAttachmentType;
  maxSize = 0;

  static of(fields: EmailAttachmentFields): EmailAttachmentDto {
    const { content, contentId, maxSize } = fields;
    if (!Number.isInteger(maxSize) || maxSize < 1) throw invalidAttachment('maxSize must be a positive integer');
    const size = typeof content === 'string' ? Buffer.byteLength(content) : 'byteLength' in content ? content.byteLength : 0;
    if (size > maxSize) throw invalidAttachment(`Attachment size exceeds maximum allowed size of ${maxSize} bytes`);
    return Object.assign(new EmailAttachmentDto(), {
      ...fields,
      contentType: fields.contentType ?? contentTypeOf(fields.filename),
      contentDisposition: fields.contentDisposition ?? EmailAttachmentDispositionType.Attachment,
      contentId: contentId === undefined || contentId.startsWith('<') ? contentId : `<${contentId}>`,
    });
  }
}

function invalidAttachment(detail: string): InvalidArgumentError {
  return new InvalidArgumentError({ argumentName: 'attachment', reason: 'validation_failed', detail });
}

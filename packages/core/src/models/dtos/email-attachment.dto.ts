import { extname } from 'node:path';
import type { Readable } from 'node:stream';
import { InvalidArgumentError } from '../errors/validation.errors.js';
import { EmailAttachmentDispositionType } from '../types/email.type.js';
import type { EmailAttachmentType } from '../types/email.type.js';

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.7z': 'application/x-7z-compressed',
  '.bmp': 'image/bmp',
  '.css': 'text/css',
  '.csv': 'text/csv',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.gif': 'image/gif',
  '.gz': 'application/gzip',
  '.htm': 'text/html',
  '.html': 'text/html',
  '.ics': 'text/calendar',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.rar': 'application/vnd.rar',
  '.svg': 'image/svg+xml',
  '.tar': 'application/x-tar',
  '.txt': 'text/plain',
  '.webp': 'image/webp',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.xml': 'application/xml',
  '.zip': 'application/zip',
};

export interface EmailAttachmentProps {
  content: string | Uint8Array | Readable;
  filename: string;
  attachmentType: EmailAttachmentType;
  maxSize: number;
  contentType?: string;
  contentDisposition?: EmailAttachmentDispositionType;
  contentId?: string;
}

export class EmailAttachmentDto {
  readonly content: string | Uint8Array | Readable;
  readonly filename: string;
  readonly attachmentType: EmailAttachmentType;
  readonly maxSize: number;
  readonly contentType: string;
  readonly contentDisposition: EmailAttachmentDispositionType;
  readonly contentId: string | undefined;

  constructor(props: EmailAttachmentProps) {
    const { content, contentId, maxSize } = props;
    if (!Number.isInteger(maxSize) || maxSize <= 0) throw new InvalidArgumentError({ argumentName: 'maxSize' });
    if ((typeof content === 'string' || content instanceof Uint8Array) && content.length > maxSize) {
      throw new InvalidArgumentError({ argumentName: 'content', maxSize });
    }
    this.content = content;
    this.filename = props.filename;
    this.attachmentType = props.attachmentType;
    this.maxSize = maxSize;
    this.contentType = props.contentType ?? CONTENT_TYPES[extname(props.filename).toLowerCase()] ?? 'application/octet-stream';
    this.contentDisposition = props.contentDisposition ?? EmailAttachmentDispositionType.ATTACHMENT;
    this.contentId = contentId === undefined || contentId === '' || contentId.startsWith('<') ? contentId : `<${contentId}>`;
  }
}

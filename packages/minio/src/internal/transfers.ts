import { randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { rename, rm } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CopyObjectCommand,
  CreateMultipartUploadCommand,
  HeadObjectCommand,
  UploadPartCopyCommand,
} from '@aws-sdk/client-s3';
import type { CompletedPart, S3Client } from '@aws-sdk/client-s3';
import { ResourceExhaustedError } from '@archinest/core';

export const SINGLE_COPY_LIMIT = 5 * 1024 ** 3;
export const COPY_PART_SIZE = 512 * 1024 ** 2;

export function encodeTags(tags: Record<string, string> | undefined): string | undefined {
  if (tags === undefined || Object.keys(tags).length === 0) return undefined;
  return new URLSearchParams(tags).toString();
}

export async function writeToFile(body: Readable, filePath: string): Promise<void> {
  const partial = `${filePath}.${randomBytes(6).toString('hex')}.part`;
  try {
    await pipeline(body, createWriteStream(partial));
    await rename(partial, filePath);
  } finally {
    await rm(partial, { force: true });
  }
}

function tooLarge(maxBytes: number): ResourceExhaustedError {
  return new ResourceExhaustedError({ resourceType: 'object', maxBytes });
}

export async function readBody(body: Readable, contentLength: number | undefined, maxBytes: number | undefined): Promise<Buffer> {
  try {
    if (maxBytes !== undefined && contentLength !== undefined && contentLength > maxBytes) throw tooLarge(maxBytes);
    const chunks: Buffer[] = [];
    let total = 0;
    for await (const chunk of body as AsyncIterable<Buffer>) {
      total += chunk.length;
      if (maxBytes !== undefined && total > maxBytes) throw tooLarge(maxBytes);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  } finally {
    body.destroy();
  }
}

export function copySource(bucketName: string, objectName: string): string {
  return `${bucketName}/${objectName.split('/').map(encodeURIComponent).join('/')}`;
}

export function copyRanges(size: number, partSize = COPY_PART_SIZE): string[] {
  const ranges: string[] = [];
  for (let start = 0; start < size; start += partSize) {
    ranges.push(`bytes=${start}-${Math.min(start + partSize, size) - 1}`);
  }
  return ranges;
}

export async function copyLargeAware(
  client: S3Client,
  source: { bucket: string; key: string },
  target: { bucket: string; key: string },
): Promise<void> {
  const head = await client.send(new HeadObjectCommand({ Bucket: source.bucket, Key: source.key }));
  const from = copySource(source.bucket, source.key);
  const to = { Bucket: target.bucket, Key: target.key };
  const size = head.ContentLength ?? 0;
  if (size <= SINGLE_COPY_LIMIT) {
    await client.send(new CopyObjectCommand({ ...to, CopySource: from }));
    return;
  }
  const upload = await client.send(
    new CreateMultipartUploadCommand({ ...to, ContentType: head.ContentType, Metadata: head.Metadata }),
  );
  try {
    const parts: CompletedPart[] = [];
    for (const [index, range] of copyRanges(size).entries()) {
      const part = await client.send(
        new UploadPartCopyCommand({
          ...to,
          UploadId: upload.UploadId,
          PartNumber: index + 1,
          CopySource: from,
          CopySourceRange: range,
        }),
      );
      parts.push({ PartNumber: index + 1, ETag: part.CopyPartResult?.ETag });
    }
    await client.send(
      new CompleteMultipartUploadCommand({ ...to, UploadId: upload.UploadId, MultipartUpload: { Parts: parts } }),
    );
  } catch (error) {
    await client.send(new AbortMultipartUploadCommand({ ...to, UploadId: upload.UploadId }));
    throw error;
  }
}

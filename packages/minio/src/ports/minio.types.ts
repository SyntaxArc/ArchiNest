import type { Readable } from 'node:stream';
import type { LifecycleRule } from '@aws-sdk/client-s3';

export type MinioLifecycleRule = LifecycleRule;

export type MinioData = Uint8Array | Readable;

export interface MinioBucket {
  name: string;
  creationDate: Date | undefined;
}

export interface MinioObject {
  objectName: string;
  size: number;
  lastModified: Date | undefined;
  isPrefix: boolean;
}

export interface MinioObjectStat {
  objectName: string;
  size: number;
  lastModified: Date | undefined;
  contentType: string | undefined;
  etag: string;
}

export interface MinioObjectVersion {
  objectName: string;
  versionId: string;
  isLatest: boolean;
  isDeleteMarker: boolean;
  size: number;
  lastModified: Date | undefined;
}

export interface MinioBucketPolicy {
  policy: string;
}

export interface ListObjectsOptions {
  recursive?: boolean;
}

export interface PutObjectStreamOptions {
  length?: number;
  contentType?: string;
  tags?: Record<string, string>;
}

export interface GetObjectStreamOptions {
  maxBytes?: number;
}

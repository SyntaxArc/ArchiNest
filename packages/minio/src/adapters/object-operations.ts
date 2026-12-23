import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { Readable } from 'node:stream';
import {
  DeleteObjectCommand,
  DeleteObjectTaggingCommand,
  DeleteObjectsCommand,
  GetObjectCommand,
  GetObjectTaggingCommand,
  HeadObjectCommand,
  PutObjectCommand,
  PutObjectTaggingCommand,
  paginateListObjectsV2,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { StorageError, TtlCache } from '@archinest/core';
import type {
  GetObjectStreamOptions,
  ListObjectsOptions,
  MinioData,
  MinioObject,
  MinioObjectStat,
  PutObjectStreamOptions,
} from '../ports/minio.types.js';
import { invalidArgument, requireArguments } from '../internal/arguments.js';
import { errorCodeOf, guarded, statusOf } from '../internal/error-mapping.js';
import { copyLargeAware, encodeTags, readBody, writeToFile } from '../internal/transfers.js';
import { CACHE, COPIED_CACHE, MinioBucketOperations } from './bucket-operations.js';

const DELETE_OBJECTS_BATCH_SIZE = 1000;
const DEFAULT_CONTENT_TYPE = 'application/octet-stream';

export abstract class MinioObjectOperations extends MinioBucketOperations {
  async putObject(bucketName: string, objectName: string, filePath: string, tags?: Record<string, string>): Promise<void> {
    await guarded('putObject', async () => {
      requireArguments({ bucketName, objectName, filePath });
      await stat(filePath);
      const upload = new Upload({
        client: this.client,
        params: { Bucket: bucketName, Key: objectName, Body: createReadStream(filePath), Tagging: encodeTags(tags) },
      });
      await upload.done();
      this.clearObjectCaches();
    });
  }

  async putObjectStream(
    bucketName: string,
    objectName: string,
    data: MinioData,
    options: PutObjectStreamOptions = {},
  ): Promise<void> {
    await guarded('putObjectStream', async () => {
      requireArguments({ bucketName, objectName, data });
      const length = options.length ?? (data instanceof Uint8Array ? data.byteLength : -1);
      const params = {
        Bucket: bucketName,
        Key: objectName,
        Body: data,
        ContentType: options.contentType ?? DEFAULT_CONTENT_TYPE,
        Tagging: encodeTags(options.tags),
      };
      if (length >= 0) await this.client.send(new PutObjectCommand({ ...params, ContentLength: length }));
      else await new Upload({ client: this.client, params }).done();
      this.clearObjectCaches();
    });
  }

  async getObject(bucketName: string, objectName: string, filePath: string): Promise<void> {
    await guarded('getObject', async () => {
      requireArguments({ bucketName, objectName, filePath });
      const response = await this.client.send(new GetObjectCommand({ Bucket: bucketName, Key: objectName }));
      await writeToFile(response.Body as Readable, filePath);
    });
  }

  async getObjectStream(bucketName: string, objectName: string, options: GetObjectStreamOptions = {}): Promise<Buffer> {
    return guarded('getObjectStream', async () => {
      requireArguments({ bucketName, objectName });
      const { maxBytes } = options;
      if (maxBytes !== undefined && maxBytes <= 0) throw invalidArgument('maxBytes');
      const response = await this.client.send(new GetObjectCommand({ Bucket: bucketName, Key: objectName }));
      return readBody(response.Body as Readable, response.ContentLength, maxBytes);
    });
  }

  async removeObject(bucketName: string, objectName: string): Promise<void> {
    await guarded('removeObject', async () => {
      requireArguments({ bucketName, objectName });
      await this.client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: objectName }));
      this.clearObjectCaches();
    });
  }

  async removeObjects(bucketName: string, objectNames: readonly string[]): Promise<void> {
    await guarded('removeObjects', async () => {
      requireArguments({ bucketName });
      if (objectNames.length === 0) throw invalidArgument('objectNames');
      const failedKeys: string[] = [];
      for (let start = 0; start < objectNames.length; start += DELETE_OBJECTS_BATCH_SIZE) {
        const batch = objectNames.slice(start, start + DELETE_OBJECTS_BATCH_SIZE);
        const response = await this.client.send(
          new DeleteObjectsCommand({
            Bucket: bucketName,
            Delete: { Objects: batch.map((name) => ({ Key: name })), Quiet: true },
          }),
        );
        for (const failure of response.Errors ?? []) if (failure.Key !== undefined) failedKeys.push(failure.Key);
      }
      this.clearObjectCaches();
      if (failedKeys.length > 0) throw new StorageError({ failedKeys });
    });
  }

  @TtlCache(CACHE)
  async objectExists(bucketName: string, objectName: string): Promise<boolean> {
    return guarded('objectExists', async () => {
      requireArguments({ bucketName, objectName });
      try {
        await this.client.send(new HeadObjectCommand({ Bucket: bucketName, Key: objectName }));
        return true;
      } catch (error) {
        if (['NoSuchKey', 'NoSuchObject'].includes(errorCodeOf(error)) || statusOf(error) === 404) return false;
        throw error;
      }
    });
  }

  @TtlCache(COPIED_CACHE)
  async listObjects(bucketName: string, prefix = '', options: ListObjectsOptions = {}): Promise<MinioObject[]> {
    return guarded('listObjects', async () => {
      requireArguments({ bucketName });
      const pages = paginateListObjectsV2(
        { client: this.client },
        {
          Bucket: bucketName,
          ...(prefix === '' ? {} : { Prefix: prefix }),
          ...(options.recursive === true ? {} : { Delimiter: '/' }),
        },
      );
      const objects: MinioObject[] = [];
      for await (const page of pages) {
        for (const entry of page.Contents ?? []) {
          objects.push({ objectName: entry.Key ?? '', size: entry.Size ?? 0, lastModified: entry.LastModified, isPrefix: false });
        }
        for (const entry of page.CommonPrefixes ?? []) {
          objects.push({ objectName: entry.Prefix ?? '', size: 0, lastModified: undefined, isPrefix: true });
        }
      }
      return objects;
    });
  }

  @TtlCache(COPIED_CACHE)
  async statObject(bucketName: string, objectName: string): Promise<MinioObjectStat> {
    return guarded('statObject', async () => {
      requireArguments({ bucketName, objectName });
      const response = await this.client.send(new HeadObjectCommand({ Bucket: bucketName, Key: objectName }));
      return {
        objectName,
        size: response.ContentLength ?? 0,
        lastModified: response.LastModified,
        contentType: response.ContentType,
        etag: (response.ETag ?? '').replace(/^"+|"+$/g, ''),
      };
    });
  }

  async copyObject(
    srcBucketName: string,
    srcObjectName: string,
    destBucketName: string,
    destObjectName: string,
  ): Promise<void> {
    await guarded('copyObject', async () => {
      requireArguments({ srcBucketName, srcObjectName, destBucketName, destObjectName });
      await copyLargeAware(
        this.client,
        { bucket: srcBucketName, key: srcObjectName },
        { bucket: destBucketName, key: destObjectName },
      );
      this.clearObjectCaches();
    });
  }

  async setObjectTags(bucketName: string, objectName: string, tags: Record<string, string>): Promise<void> {
    await guarded('setObjectTags', async () => {
      requireArguments({ bucketName, objectName });
      const TagSet = Object.entries(tags).map(([Key, Value]) => ({ Key, Value }));
      await this.client.send(new PutObjectTaggingCommand({ Bucket: bucketName, Key: objectName, Tagging: { TagSet } }));
      this.clearObjectCaches();
    });
  }

  async removeObjectTags(bucketName: string, objectName: string): Promise<void> {
    await guarded('removeObjectTags', async () => {
      requireArguments({ bucketName, objectName });
      await this.client.send(new DeleteObjectTaggingCommand({ Bucket: bucketName, Key: objectName }));
      this.clearObjectCaches();
    });
  }

  async getObjectTags(bucketName: string, objectName: string): Promise<Record<string, string>> {
    return guarded('getObjectTags', async () => {
      requireArguments({ bucketName, objectName });
      const response = await this.client.send(new GetObjectTaggingCommand({ Bucket: bucketName, Key: objectName }));
      return Object.fromEntries((response.TagSet ?? []).map((tag) => [tag.Key ?? '', tag.Value ?? '']));
    });
  }
}

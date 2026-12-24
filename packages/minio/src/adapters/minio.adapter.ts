import { DeleteObjectCommand, GetObjectCommand, ListObjectVersionsCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { OnModuleDestroy } from '@nestjs/common';
import { BaseConfig, TtlCache } from '@archinest/core';
import type { MinioConfigSection } from '@archinest/core';
import type { MinioObjectVersion } from '../ports/minio.types.js';
import { requireArguments, requireExpires } from '../internal/arguments.js';
import { assertProfileExists } from '../internal/client.js';
import { guarded } from '../internal/error-mapping.js';
import { COPIED_CACHE } from './bucket-operations.js';
import { MinioObjectOperations } from './object-operations.js';

const DEFAULT_EXPIRES = 3600;

export class MinioAdapter extends MinioObjectOperations implements OnModuleDestroy {
  private readonly presigner: S3Client;

  constructor(config: MinioConfigSection = BaseConfig.globalConfig().MINIO) {
    super(config);
    this.presigner = new S3Client({
      ...this.resolved.options,
      requestChecksumCalculation: 'WHEN_REQUIRED',
      responseChecksumValidation: 'WHEN_REQUIRED',
    });
  }

  async connect(): Promise<void> {
    await assertProfileExists(this.config.PROFILE_NAME);
  }

  async presignedGetObject(bucketName: string, objectName: string, expires = DEFAULT_EXPIRES): Promise<string> {
    return guarded('presignedGetObject', async () => {
      requireArguments({ bucketName, objectName });
      requireExpires(expires);
      const command = new GetObjectCommand({ Bucket: bucketName, Key: objectName });
      return getSignedUrl(this.presigner, command, { expiresIn: expires });
    });
  }

  async presignedPutObject(bucketName: string, objectName: string, expires = DEFAULT_EXPIRES): Promise<string> {
    return guarded('presignedPutObject', async () => {
      requireArguments({ bucketName, objectName });
      requireExpires(expires);
      const command = new PutObjectCommand({ Bucket: bucketName, Key: objectName });
      return getSignedUrl(this.presigner, command, { expiresIn: expires });
    });
  }

  @TtlCache(COPIED_CACHE)
  async listObjectVersions(bucketName: string, prefix = ''): Promise<MinioObjectVersion[]> {
    return guarded('listObjectVersions', async () => {
      requireArguments({ bucketName });
      const versions: MinioObjectVersion[] = [];
      const markers: MinioObjectVersion[] = [];
      let keyMarker: string | undefined;
      let versionIdMarker: string | undefined;
      do {
        const page = await this.client.send(
          new ListObjectVersionsCommand({
            Bucket: bucketName,
            ...(prefix === '' ? {} : { Prefix: prefix }),
            KeyMarker: keyMarker,
            VersionIdMarker: versionIdMarker,
          }),
        );
        for (const entry of page.Versions ?? []) {
          versions.push({
            objectName: entry.Key ?? '',
            versionId: entry.VersionId ?? '',
            isLatest: entry.IsLatest ?? false,
            isDeleteMarker: false,
            size: entry.Size ?? 0,
            lastModified: entry.LastModified,
          });
        }
        for (const entry of page.DeleteMarkers ?? []) {
          markers.push({
            objectName: entry.Key ?? '',
            versionId: entry.VersionId ?? '',
            isLatest: entry.IsLatest ?? false,
            isDeleteMarker: true,
            size: 0,
            lastModified: entry.LastModified,
          });
        }
        keyMarker = page.IsTruncated === true ? page.NextKeyMarker : undefined;
        versionIdMarker = page.IsTruncated === true ? page.NextVersionIdMarker : undefined;
      } while (keyMarker !== undefined);
      return [...versions, ...markers];
    });
  }

  async removeObjectVersion(bucketName: string, objectName: string, versionId: string): Promise<void> {
    await guarded('removeObjectVersion', async () => {
      requireArguments({ bucketName, objectName, versionId });
      await this.client.send(new DeleteObjectCommand({ Bucket: bucketName, Key: objectName, VersionId: versionId }));
      this.clearObjectCaches();
    });
  }

  async close(): Promise<void> {
    this.presigner.destroy();
    this.client.destroy();
  }

  async onModuleDestroy(): Promise<void> {
    await this.close();
  }
}

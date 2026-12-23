import {
  CreateBucketCommand,
  DeleteBucketCommand,
  DeleteBucketLifecycleCommand,
  GetBucketLifecycleConfigurationCommand,
  GetBucketPolicyCommand,
  GetBucketVersioningCommand,
  HeadBucketCommand,
  ListBucketsCommand,
  PutBucketLifecycleConfigurationCommand,
  PutBucketPolicyCommand,
  PutBucketVersioningCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { BucketLocationConstraint } from '@aws-sdk/client-s3';
import { TtlCache, clearTtlCache } from '@archinest/core';
import type { MinioConfigSection } from '@archinest/core';
import { MinioPort } from '../ports/minio.port.js';
import type { MinioBucket, MinioBucketPolicy, MinioLifecycleRule } from '../ports/minio.types.js';
import { invalidArgument, requireArguments } from '../internal/arguments.js';
import { buildClient } from '../internal/client.js';
import type { ResolvedClient } from '../internal/client.js';
import { errorCodeOf, guarded, statusOf } from '../internal/error-mapping.js';

export const CACHE = { ttlSeconds: 300, maxSize: 100, perInstance: true } as const;
export const COPIED_CACHE = { ...CACHE, copyResults: true } as const;

const OBJECT_CACHES = ['listObjects', 'objectExists', 'statObject', 'listObjectVersions'] as const;
const BUCKET_CONFIG_CACHES = ['getBucketPolicy', 'getBucketVersioning', 'listObjectVersions'] as const;
const ALL_CACHES = ['bucketExists', 'listBuckets', ...OBJECT_CACHES, 'getBucketPolicy', 'getBucketVersioning'] as const;

export abstract class MinioBucketOperations extends MinioPort {
  protected readonly client: S3Client;
  protected readonly resolved: ResolvedClient;

  constructor(protected readonly config: MinioConfigSection) {
    super();
    this.resolved = buildClient(config);
    this.client = new S3Client(this.resolved.options);
  }

  clearAllCaches(): void {
    for (const method of ALL_CACHES) clearTtlCache(this, method);
  }

  protected clearObjectCaches(): void {
    for (const method of OBJECT_CACHES) clearTtlCache(this, method);
  }

  private clearBucketConfigCaches(): void {
    for (const method of BUCKET_CONFIG_CACHES) clearTtlCache(this, method);
  }

  @TtlCache(CACHE)
  async bucketExists(bucketName: string): Promise<boolean> {
    return guarded('bucketExists', async () => {
      requireArguments({ bucketName });
      try {
        await this.client.send(new HeadBucketCommand({ Bucket: bucketName }));
        return true;
      } catch (error) {
        if (errorCodeOf(error) === 'NoSuchBucket' || statusOf(error) === 404) return false;
        throw error;
      }
    });
  }

  async makeBucket(bucketName: string): Promise<void> {
    await guarded('makeBucket', async () => {
      requireArguments({ bucketName });
      const region = this.config.REGION;
      const location =
        region === '' || region === 'us-east-1'
          ? {}
          : { CreateBucketConfiguration: { LocationConstraint: region as BucketLocationConstraint } };
      await this.client.send(new CreateBucketCommand({ Bucket: bucketName, ...location }));
      this.clearAllCaches();
    });
  }

  async removeBucket(bucketName: string): Promise<void> {
    await guarded('removeBucket', async () => {
      requireArguments({ bucketName });
      await this.client.send(new DeleteBucketCommand({ Bucket: bucketName }));
      this.clearAllCaches();
    });
  }

  @TtlCache({ ...COPIED_CACHE, maxSize: 1 })
  async listBuckets(): Promise<MinioBucket[]> {
    return guarded('listBuckets', async () => {
      const response = await this.client.send(new ListBucketsCommand({}));
      return (response.Buckets ?? []).map((bucket) => ({ name: bucket.Name ?? '', creationDate: bucket.CreationDate }));
    });
  }

  async setBucketPolicy(bucketName: string, policy: string): Promise<void> {
    await guarded('setBucketPolicy', async () => {
      requireArguments({ bucketName, policy });
      await this.client.send(new PutBucketPolicyCommand({ Bucket: bucketName, Policy: policy }));
      this.clearBucketConfigCaches();
    });
  }

  @TtlCache(COPIED_CACHE)
  async getBucketPolicy(bucketName: string): Promise<MinioBucketPolicy> {
    return guarded('getBucketPolicy', async () => {
      requireArguments({ bucketName });
      const response = await this.client.send(new GetBucketPolicyCommand({ Bucket: bucketName }));
      return { policy: response.Policy ?? '{}' };
    });
  }

  async setBucketLifecycle(bucketName: string, rules: readonly MinioLifecycleRule[]): Promise<void> {
    await guarded('setBucketLifecycle', async () => {
      requireArguments({ bucketName });
      if (rules.length === 0) throw invalidArgument('rules');
      const configuration = { Rules: [...rules] };
      await this.client.send(
        new PutBucketLifecycleConfigurationCommand({ Bucket: bucketName, LifecycleConfiguration: configuration }),
      );
    });
  }

  async getBucketLifecycle(bucketName: string): Promise<MinioLifecycleRule[]> {
    return guarded('getBucketLifecycle', async () => {
      requireArguments({ bucketName });
      try {
        const response = await this.client.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucketName }));
        return response.Rules ?? [];
      } catch (error) {
        if (errorCodeOf(error) === 'NoSuchLifecycleConfiguration') return [];
        throw error;
      }
    });
  }

  async deleteBucketLifecycle(bucketName: string): Promise<void> {
    await guarded('deleteBucketLifecycle', async () => {
      requireArguments({ bucketName });
      await this.client.send(new DeleteBucketLifecycleCommand({ Bucket: bucketName }));
    });
  }

  async setBucketVersioning(bucketName: string, options: { enabled: boolean }): Promise<void> {
    await guarded('setBucketVersioning', async () => {
      requireArguments({ bucketName });
      await this.client.send(
        new PutBucketVersioningCommand({
          Bucket: bucketName,
          VersioningConfiguration: { Status: options.enabled ? 'Enabled' : 'Suspended' },
        }),
      );
      this.clearBucketConfigCaches();
    });
  }

  @TtlCache(CACHE)
  async getBucketVersioning(bucketName: string): Promise<string> {
    return guarded('getBucketVersioning', async () => {
      requireArguments({ bucketName });
      const response = await this.client.send(new GetBucketVersioningCommand({ Bucket: bucketName }));
      return response.Status ?? '';
    });
  }
}

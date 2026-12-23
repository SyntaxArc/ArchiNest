import type {
  GetObjectStreamOptions,
  ListObjectsOptions,
  MinioBucket,
  MinioBucketPolicy,
  MinioData,
  MinioLifecycleRule,
  MinioObject,
  MinioObjectStat,
  MinioObjectVersion,
  PutObjectStreamOptions,
} from './minio.types.js';

export abstract class MinioPort {
  abstract bucketExists(bucketName: string): Promise<boolean>;
  abstract makeBucket(bucketName: string): Promise<void>;
  abstract removeBucket(bucketName: string): Promise<void>;
  abstract listBuckets(): Promise<MinioBucket[]>;
  abstract putObject(bucketName: string, objectName: string, filePath: string, tags?: Record<string, string>): Promise<void>;
  abstract getObject(bucketName: string, objectName: string, filePath: string): Promise<void>;
  abstract removeObject(bucketName: string, objectName: string): Promise<void>;
  abstract removeObjects(bucketName: string, objectNames: readonly string[]): Promise<void>;
  abstract objectExists(bucketName: string, objectName: string): Promise<boolean>;
  abstract listObjects(bucketName: string, prefix?: string, options?: ListObjectsOptions): Promise<MinioObject[]>;
  abstract statObject(bucketName: string, objectName: string): Promise<MinioObjectStat>;
  abstract presignedGetObject(bucketName: string, objectName: string, expires?: number): Promise<string>;
  abstract presignedPutObject(bucketName: string, objectName: string, expires?: number): Promise<string>;
  abstract setBucketPolicy(bucketName: string, policy: string): Promise<void>;
  abstract getBucketPolicy(bucketName: string): Promise<MinioBucketPolicy>;
  abstract copyObject(
    srcBucketName: string,
    srcObjectName: string,
    destBucketName: string,
    destObjectName: string,
  ): Promise<void>;
  abstract putObjectStream(
    bucketName: string,
    objectName: string,
    data: MinioData,
    options?: PutObjectStreamOptions,
  ): Promise<void>;
  abstract getObjectStream(bucketName: string, objectName: string, options?: GetObjectStreamOptions): Promise<Buffer>;
  abstract setObjectTags(bucketName: string, objectName: string, tags: Record<string, string>): Promise<void>;
  abstract removeObjectTags(bucketName: string, objectName: string): Promise<void>;
  abstract getObjectTags(bucketName: string, objectName: string): Promise<Record<string, string>>;
  abstract setBucketLifecycle(bucketName: string, rules: readonly MinioLifecycleRule[]): Promise<void>;
  abstract getBucketLifecycle(bucketName: string): Promise<MinioLifecycleRule[]>;
  abstract deleteBucketLifecycle(bucketName: string): Promise<void>;
  abstract setBucketVersioning(bucketName: string, options: { enabled: boolean }): Promise<void>;
  abstract getBucketVersioning(bucketName: string): Promise<string>;
  abstract listObjectVersions(bucketName: string, prefix?: string): Promise<MinioObjectVersion[]>;
  abstract removeObjectVersion(bucketName: string, objectName: string, versionId: string): Promise<void>;
  abstract clearAllCaches(): void;
  abstract close(): Promise<void>;
}

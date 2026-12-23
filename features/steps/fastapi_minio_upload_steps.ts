import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createReadStream, openAsBlob } from 'node:fs';
import { mkdtemp, open, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MinioModule, MinioPort } from '@archinest/minio';
import { Given, Then, When } from '@cucumber/cucumber';
import { Controller, Inject, Module, Param, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { FileInterceptor } from '@nestjs/platform-express';
import type { ScenarioContext } from '../scenario_context.js';
import { minioConfig, minioOf } from './minio_adapter_steps.js';

const MEGABYTE = 1024 * 1024;
const SPOOL_DIRECTORY = join(tmpdir(), 'archinest-upload-spool');

interface SpooledFile {
  path: string;
  size: number;
  mimetype: string;
}

@Controller('buckets')
class UploadController {
  constructor(@Inject(MinioPort) private readonly minio: MinioPort) {}

  @Post(':bucket/objects/:name')
  @UseInterceptors(FileInterceptor('file', { dest: SPOOL_DIRECTORY }))
  async upload(@Param('bucket') bucket: string, @Param('name') name: string, @UploadedFile() file: SpooledFile) {
    try {
      await this.minio.putObjectStream(bucket, name, createReadStream(file.path), {
        length: file.size,
        contentType: file.mimetype,
      });
    } finally {
      await rm(file.path, { force: true });
    }
    return { object: name, size: file.size };
  }
}

Given('a FastAPI app with a MinIO upload endpoint', async function (this: ScenarioContext) {
  @Module({ imports: [MinioModule.forRoot({ config: minioConfig() })], controllers: [UploadController] })
  class UploadModule {}
  const app = await NestFactory.create(UploadModule, { logger: false });
  await app.listen(0, '127.0.0.1');
  this.onCleanup(async () => {
    await app.close();
    await rm(SPOOL_DIRECTORY, { recursive: true, force: true });
  });
  this.store('upload-url', await app.getUrl());
});

Given('a temporary file of {int} MB', async function (this: ScenarioContext, size: number) {
  const directory = await mkdtemp(join(tmpdir(), 'archinest-upload-'));
  this.onCleanup(() => rm(directory, { recursive: true, force: true }));
  const path = join(directory, 'payload.bin');
  const handle = await open(path, 'w');
  try {
    await handle.truncate(size * MEGABYTE);
  } finally {
    await handle.close();
  }
  this.store('upload-path', path);
});

When(
  'I POST the file as {string} to the upload endpoint targeting bucket {string}',
  { timeout: 180_000 },
  async function (this: ScenarioContext, name: string, bucket: string) {
    const form = new FormData();
    form.append('file', await openAsBlob(this.require<string>('upload-path'), { type: 'application/octet-stream' }), name);
    const url = `${this.require<string>('upload-url')}/buckets/${bucket}/objects/${name}`;
    const response = await fetch(url, { method: 'POST', body: form });
    this.store('upload-status', response.status);
  },
);

Then('the upload response status should be {int}', function (this: ScenarioContext, status: number) {
  assert.equal(this.require<number>('upload-status'), status);
});

Then(
  'the object {string} in bucket {string} should have size of at least {int} MB',
  async function (this: ScenarioContext, name: string, bucket: string, size: number) {
    assert.ok((await minioOf(this).statObject(bucket, name)).size >= size * MEGABYTE);
  },
);

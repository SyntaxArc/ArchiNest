import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prismaEntityModel } from './entity-fragments.js';

const run = promisify(execFile);
const prisma = join(dirname(createRequire(import.meta.url).resolve('prisma/package.json')), 'build/index.js');
const HEADER = 'datasource db {\n  provider = "postgresql"\n}\n';

describe('Prisma entity fragments', () => {
  let directory = '';

  beforeAll(async () => {
    directory = await mkdtemp(join(dirname(fileURLToPath(import.meta.url)), '.schema-'));
  });

  afterAll(async () => {
    await rm(directory, { recursive: true, force: true });
  });

  async function validate(name: string, models: string): Promise<void> {
    const schema = join(directory, name);
    await writeFile(schema, `${HEADER}\n${models}`);
    await run(process.execPath, [prisma, 'validate', `--schema=${schema}`], { cwd: directory });
  }

  it('builds models that prisma validate accepts', async () => {
    const models = [
      prismaEntityModel('Event', { fields: ['name String'] }),
      prismaEntityModel('Profile', { updatable: true }),
      prismaEntityModel('Account', { deletable: true, admin: true }),
      prismaEntityModel('Document', { archivable: true, manager: true }),
      prismaEntityModel('Contract', { archivable: true, deletable: true, admin: true, manager: true }),
    ].join('\n');

    await expect(validate('valid.prisma', models)).resolves.toBeUndefined();
  }, 60_000);

  it('is checked by a validator that rejects a broken model', async () => {
    await expect(validate('broken.prisma', prismaEntityModel('Broken', { fields: ['other Missing'] }))).rejects.toThrow();
  }, 60_000);

  it('adds the columns of each mixin and nothing else', () => {
    const plain = prismaEntityModel('Event');
    const archived = prismaEntityModel('Document', { archivable: true, admin: true });

    expect(plain).not.toContain('updatedAt');
    expect(archived).toContain('updatedAt');
    expect(archived).toContain('originUuid');
    expect(archived).toContain('updatedByAdminUuid');
    expect(archived).not.toContain('deletedAt');
    expect(archived).not.toContain('createdByUuid');
    expect(() => prismaEntityModel('bad name')).toThrow();
  });
});

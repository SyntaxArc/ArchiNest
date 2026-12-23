import 'reflect-metadata';
import { BaseEntity, DeletableEntity, UpdatableEntity } from '@archinest/core';
import { DataSource, Entity, Column, getMetadataArgsStorage } from 'typeorm';
import { describe, expect, it } from 'vitest';
import {
  TypeOrmAdminEntity,
  TypeOrmManagerEntity,
  TypeOrmUpdatableAdminEntity,
  TypeOrmUpdatableManagerEntity,
  TypeOrmDeletableAdminEntity,
  TypeOrmDeletableManagerEntity,
  TypeOrmArchivableAdminEntity,
  TypeOrmArchivableManagerEntity,
  TypeOrmUpdatableManagerAdminEntity,
  TypeOrmArchivableManagerAdminEntity,
  TypeOrmArchivableDeletableAdminEntity,
  TypeOrmArchivableDeletableManagerEntity,
  TypeOrmDeletableManagerAdminEntity,
  TypeOrmArchivableDeletableManagerAdminEntity,
  TypeOrmArchivableDeletableEntity,
  TypeOrmArchivableEntity,
  TypeOrmBaseEntity,
  TypeOrmDeletableEntity,
  TypeOrmUpdatableEntity,
} from './typeorm.entities.js';

@Entity('events')
class EventRow extends TypeOrmBaseEntity {
  @Column()
  name!: string;
}

@Entity('profiles')
class ProfileRow extends TypeOrmUpdatableEntity {
  @Column()
  bio!: string;
}

@Entity('accounts')
class AccountRow extends TypeOrmDeletableEntity {
  @Column()
  email!: string;
}

@Entity('documents')
class DocumentRow extends TypeOrmArchivableEntity {
  @Column()
  title!: string;
}

@Entity('contracts')
class ContractRow extends TypeOrmArchivableDeletableEntity {
  @Column()
  title!: string;
}

async function columnsOf(target: Function): Promise<Record<string, Record<string, unknown>>> {
  const dataSource = new DataSource({ type: 'postgres', entities: [target] });
  await (dataSource as unknown as { buildMetadatas(): Promise<void> }).buildMetadatas();
  const metadata = dataSource.getMetadata(target);
  return Object.fromEntries(
    metadata.columns.map((column) => [
      column.propertyName,
      {
        primary: column.isPrimary,
        generated: column.isGenerated ? column.generationStrategy : undefined,
        type: column.type,
        createDate: column.isCreateDate,
        updateDate: column.isUpdateDate,
        deleteDate: column.isDeleteDate,
        nullable: column.isNullable,
      },
    ]),
  );
}

describe('TypeOrm entity bases', () => {
  it('extends the core entity hierarchy', () => {
    expect(new EventRow()).toBeInstanceOf(BaseEntity);
    expect(new ProfileRow()).toBeInstanceOf(UpdatableEntity);
    expect(new AccountRow()).toBeInstanceOf(DeletableEntity);
    expect(new AccountRow()).toBeInstanceOf(UpdatableEntity);
  });

  it('leaves identity and timestamps unset on a new instance', () => {
    const account = new AccountRow();

    expect(account.uuid).toBeUndefined();
    expect(account.createdAt).toBeUndefined();
    expect(account.updatedAt).toBeUndefined();
    expect(account.deletedAt).toBeUndefined();
    expect(account.isDeleted).toBe(false);
  });

  it('reports isDeleted from deletedAt', () => {
    const account = new AccountRow();
    account.deletedAt = new Date();

    expect(account.isDeleted).toBe(true);

    account.deletedAt = null;

    expect(account.isDeleted).toBe(false);
  });

  it('maps a uuid primary key and a creation timestamp', async () => {
    const columns = await columnsOf(EventRow);

    expect(columns['uuid']).toMatchObject({ primary: true, generated: 'uuid', type: 'uuid' });
    expect(columns['createdAt']).toMatchObject({ createDate: true, type: 'timestamptz' });
    expect(columns['updatedAt']).toBeUndefined();
    expect(columns['name']).toBeDefined();
  });

  it('adds an update timestamp for updatable entities', async () => {
    const columns = await columnsOf(ProfileRow);

    expect(columns['updatedAt']).toMatchObject({ updateDate: true, type: 'timestamptz' });
    expect(columns['deletedAt']).toBeUndefined();
  });

  it('adds a nullable soft-delete timestamp for deletable entities', async () => {
    const columns = await columnsOf(AccountRow);

    expect(columns['deletedAt']).toMatchObject({ deleteDate: true, nullable: true, type: 'timestamptz' });
    expect(Object.keys(columns).sort()).toEqual(['createdAt', 'deletedAt', 'email', 'updatedAt', 'uuid']);
  });

  it('adds archive columns for archivable entities', async () => {
    const archivable = await columnsOf(DocumentRow);
    const deletable = await columnsOf(ContractRow);

    expect(archivable['isArchived']).toMatchObject({ type: 'boolean', nullable: false });
    expect(archivable['originUuid']).toMatchObject({ type: 'uuid', nullable: true });
    expect(archivable['deletedAt']).toBeUndefined();
    expect(deletable['deletedAt']).toMatchObject({ deleteDate: true });
    expect(deletable['isArchived']).toBeDefined();
  });

  it('does not register the abstract bases as tables', () => {
    const tables = getMetadataArgsStorage().tables.map((table) => table.name);

    expect(tables).not.toContain('typeorm_base_entity');
  });

  it.each([
    ['Admin', TypeOrmAdminEntity, ['createdAt', 'createdByAdminUuid', 'uuid']],
    ['Manager', TypeOrmManagerEntity, ['createdAt', 'createdByUuid', 'uuid']],
    ['UpdatableAdmin', TypeOrmUpdatableAdminEntity, ['createdAt', 'createdByAdminUuid', 'updatedAt', 'updatedByAdminUuid', 'uuid']],
    ['UpdatableManager', TypeOrmUpdatableManagerEntity, ['createdAt', 'createdByUuid', 'updatedAt', 'updatedByUuid', 'uuid']],
    ['DeletableAdmin', TypeOrmDeletableAdminEntity, ['createdAt', 'createdByAdminUuid', 'deletedAt', 'updatedAt', 'updatedByAdminUuid', 'uuid']],
    ['DeletableManager', TypeOrmDeletableManagerEntity, ['createdAt', 'createdByUuid', 'deletedAt', 'updatedAt', 'updatedByUuid', 'uuid']],
    ['ArchivableAdmin', TypeOrmArchivableAdminEntity, ['createdAt', 'createdByAdminUuid', 'isArchived', 'originUuid', 'updatedAt', 'uuid']],
    ['ArchivableManager', TypeOrmArchivableManagerEntity, ['createdAt', 'createdByUuid', 'isArchived', 'originUuid', 'updatedAt', 'uuid']],
    ['UpdatableManagerAdmin', TypeOrmUpdatableManagerAdminEntity, ['createdAt', 'createdByAdminUuid', 'createdByUuid', 'updatedAt', 'updatedByAdminUuid', 'updatedByUuid', 'uuid']],
    ['ArchivableManagerAdmin', TypeOrmArchivableManagerAdminEntity, ['createdAt', 'createdByAdminUuid', 'createdByUuid', 'isArchived', 'originUuid', 'updatedAt', 'uuid']],
    ['ArchivableDeletableAdmin', TypeOrmArchivableDeletableAdminEntity, ['createdAt', 'createdByAdminUuid', 'deletedAt', 'isArchived', 'originUuid', 'updatedAt', 'uuid']],
    ['ArchivableDeletableManager', TypeOrmArchivableDeletableManagerEntity, ['createdAt', 'createdByUuid', 'deletedAt', 'isArchived', 'originUuid', 'updatedAt', 'uuid']],
    ['DeletableManagerAdmin', TypeOrmDeletableManagerAdminEntity, ['createdAt', 'createdByAdminUuid', 'createdByUuid', 'deletedAt', 'updatedAt', 'updatedByAdminUuid', 'updatedByUuid', 'uuid']],
    ['ArchivableDeletableManagerAdmin', TypeOrmArchivableDeletableManagerAdminEntity, ['createdAt', 'createdByAdminUuid', 'createdByUuid', 'deletedAt', 'isArchived', 'originUuid', 'updatedAt', 'uuid']],
  ] as const)('gives the %s base its columns', async (name, base, expected) => {
    class Row extends (base as abstract new () => object) {}
    Entity(`rows_${name}`)(Row);

    const columns = await columnsOf(Row);

    expect(Object.keys(columns).sort()).toEqual([...expected]);
    for (const column of Object.keys(columns).filter((key) => key.includes('By'))) {
      expect(columns[column]).toMatchObject({ type: 'uuid', nullable: false });
    }
  });
});

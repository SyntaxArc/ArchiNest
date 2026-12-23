import { randomUUID } from 'node:crypto';
import { In } from 'typeorm';
import type { EntityManager, ObjectLiteral } from 'typeorm';
import type { EntityClass } from '../ports/typeorm.types.js';

function generatedKey(manager: EntityManager, target: EntityClass<ObjectLiteral>): string | undefined {
  return manager.getRepository(target).metadata.primaryColumns.find((column) => column.generationStrategy === 'uuid')?.propertyName;
}

async function insertOnly(manager: EntityManager, target: EntityClass<ObjectLiteral>, rows: ObjectLiteral[]): Promise<void> {
  await manager.createQueryBuilder().insert().into(target).values(rows as never).updateEntity(false).execute();
}

export async function insertWithoutReadBack<T extends ObjectLiteral>(
  manager: EntityManager,
  target: EntityClass<T>,
  entities: readonly T[],
): Promise<void> {
  const { createDateColumn, updateDateColumn } = manager.getRepository(target).metadata;
  const key = generatedKey(manager, target);
  const rows: ObjectLiteral[] = [...entities];
  const now = new Date();
  for (const row of rows) {
    if (key !== undefined) row[key] ??= randomUUID();
    if (createDateColumn !== undefined) row[createDateColumn.propertyName] ??= now;
    if (updateDateColumn !== undefined) row[updateDateColumn.propertyName] ??= now;
  }
  await insertOnly(manager, target, rows);
}

export async function updateWithoutReadBack<T extends ObjectLiteral>(
  manager: EntityManager,
  target: EntityClass<T>,
  uuid: string,
  changes: ObjectLiteral,
): Promise<T | null> {
  const repository = manager.getRepository(target);
  const current = await repository.findOneBy({ uuid } as never);
  if (current === null) return null;
  const { updateDateColumn } = repository.metadata;
  const values = updateDateColumn === undefined ? changes : { ...changes, [updateDateColumn.propertyName]: new Date() };
  await repository.createQueryBuilder().update(target).set(values as never).where({ uuid }).updateEntity(false).execute();
  return repository.merge(current, values as never);
}

export async function insertAll<T extends ObjectLiteral>(
  manager: EntityManager,
  target: EntityClass<T>,
  entities: readonly T[],
): Promise<void> {
  const returning = manager.connection.driver.isReturningSqlSupported('insert');
  const key = returning ? undefined : generatedKey(manager, target);
  if (key === undefined) {
    await manager.insert(target, [...entities] as never);
    return;
  }
  const rows: ObjectLiteral[] = [...entities];
  for (const row of rows) row[key] ??= randomUUID();
  await insertOnly(manager, target, rows);
  const repository = manager.getRepository(target);
  const stored: ObjectLiteral[] = await repository.find({
    where: { [key]: In(rows.map((row) => row[key] as string)) } as never,
    withDeleted: true,
  });
  const byKey = new Map(stored.map((row) => [row[key] as unknown, row]));
  for (const row of rows) repository.merge(row as T, byKey.get(row[key]) as never);
}

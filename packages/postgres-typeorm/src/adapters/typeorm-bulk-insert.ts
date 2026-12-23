import { randomUUID } from 'node:crypto';
import { In } from 'typeorm';
import type { EntityManager, ObjectLiteral } from 'typeorm';
import type { EntityClass } from '../ports/typeorm.types.js';

export async function insertAll<T extends ObjectLiteral>(
  manager: EntityManager,
  target: EntityClass<T>,
  entities: readonly T[],
): Promise<void> {
  const returning = manager.connection.driver.isReturningSqlSupported('insert');
  const key = returning
    ? undefined
    : manager.getRepository(target).metadata.primaryColumns.find((column) => column.generationStrategy === 'uuid')?.propertyName;
  if (key === undefined) {
    await manager.insert(target, [...entities] as never);
    return;
  }
  const rows: ObjectLiteral[] = [...entities];
  for (const row of rows) row[key] ??= randomUUID();
  await manager.createQueryBuilder().insert().into(target).values(rows as never).updateEntity(false).execute();
  const repository = manager.getRepository(target);
  const stored: ObjectLiteral[] = await repository.find({
    where: { [key]: In(rows.map((row) => row[key] as string)) } as never,
    withDeleted: true,
  });
  const byKey = new Map(stored.map((row) => [row[key] as unknown, row]));
  for (const row of rows) repository.merge(row as T, byKey.get(row[key]) as never);
}

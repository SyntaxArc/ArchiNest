import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { Column, Entity } from 'typeorm';
import { describe, expect, it } from 'vitest';
import { SQLiteDeletableEntity, TypeOrmAdapter } from './index.js';
import { SQLiteModule } from './sqlite.module.js';

@Entity('items')
class Item extends SQLiteDeletableEntity {
  @Column({ type: 'varchar' })
  name!: string;
}

describe('bulkCreate on a database without RETURNING', () => {
  it('gives every entity the uuid of its own row', async () => {
    const app = await Test.createTestingModule({ imports: [SQLiteModule.forTesting({ entities: [Item] })] }).compile();
    await app.init();
    const db = app.get(TypeOrmAdapter);
    const names = Array.from({ length: 20 }, (_, index) => `item-${index}`);

    const stored = await db.bulkCreate(names.map((name) => Object.assign(new Item(), { name })));

    for (const [index, item] of stored.entries()) {
      expect(item.name).toBe(names[index]);
      expect(item.createdAt).toBeInstanceOf(Date);
      expect((await db.getByUuid(Item, item.uuid))?.name).toBe(names[index]);
    }
    await app.close();
  });
});

import { describe, expect, it } from 'vitest';
import { DeletableEntity } from './base.entity.js';

class Sample extends DeletableEntity {
  static build(deletedAt: Date | null): Sample {
    return new Sample({
      uuid: '11111111-1111-4111-8111-111111111111',
      createdAt: new Date('2026-01-01T00:00:00Z'),
      updatedAt: new Date('2026-01-02T00:00:00Z'),
      deletedAt,
    });
  }
}

describe('DeletableEntity', () => {
  it('exposes the identity and timestamps it was built with', () => {
    const entity = Sample.build(null);

    expect(entity.uuid).toBe('11111111-1111-4111-8111-111111111111');
    expect(entity.createdAt.toISOString()).toBe('2026-01-01T00:00:00.000Z');
    expect(entity.updatedAt.toISOString()).toBe('2026-01-02T00:00:00.000Z');
  });

  it('is not deleted without a deletion timestamp', () => {
    expect(Sample.build(null).isDeleted).toBe(false);
  });

  it('is deleted once a deletion timestamp exists', () => {
    expect(Sample.build(new Date('2026-02-01T00:00:00Z')).isDeleted).toBe(true);
  });
});

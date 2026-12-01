import { describe, expect, it } from 'vitest';
import { User } from './user.entity.js';

const row = {
  uuid: '0d6f6a26-7c66-4b73-9c3b-6d1f0a8f3a11',
  email: 'ada@example.com',
  username: 'ada',
  createdAt: new Date('2026-01-01T00:00:00Z'),
  updatedAt: new Date('2026-01-02T00:00:00Z'),
  deletedAt: null,
};

describe('User', () => {
  it('can authenticate while not deleted', () => {
    expect(User.fromRow(row).canAuthenticate()).toBe(true);
  });

  it('cannot authenticate once deleted', () => {
    const user = User.fromRow({ ...row, deletedAt: new Date('2026-02-01T00:00:00Z') });

    expect(user.isDeleted).toBe(true);
    expect(user.canAuthenticate()).toBe(false);
  });

  it('exposes no password hash even if the row carried one', () => {
    const user = User.fromRow({ ...row, passwordHash: 'secret' } as typeof row);

    expect(Object.keys(user)).not.toContain('passwordHash');
  });
});

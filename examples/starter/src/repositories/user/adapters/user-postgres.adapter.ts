import { Injectable } from '@nestjs/common';
import { PostgresAdapter } from '@archinest/postgres-prisma';
import { User } from '@/models/entities/user/user.entity.js';
import { UserAlreadyExistsError } from '@/models/errors/user.errors.js';
import { Prisma } from '../../../generated/client.js';
import type { PrismaClient } from '../../../generated/client.js';
import { UserPersistencePort } from './user-persistence.port.js';
import type { NewUserData } from './user-persistence.port.js';

const HIDDEN_FIELDS = { passwordHash: true } as const;
const UNIQUE_VIOLATION = 'P2002';

@Injectable()
export class UserPostgresAdapter extends UserPersistencePort {
  constructor(private readonly postgres: PostgresAdapter<PrismaClient>) {
    super();
  }

  async insert(data: NewUserData): Promise<User> {
    try {
      const row = await this.postgres.client.user.create({ data, omit: HIDDEN_FIELDS });
      return User.fromRow(row);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === UNIQUE_VIOLATION) {
        throw new UserAlreadyExistsError({ target: error.meta?.['target'] }, { cause: error });
      }
      throw error;
    }
  }

  async findActiveByUuid(uuid: string): Promise<User | null> {
    const row = await this.postgres.client.user.findFirst({
      where: { uuid, deletedAt: null },
      omit: HIDDEN_FIELDS,
    });
    return row === null ? null : User.fromRow(row);
  }

  async existsByEmail(email: string): Promise<boolean> {
    return (await this.postgres.client.user.count({ where: { email } })) > 0;
  }

  async existsByUsername(username: string): Promise<boolean> {
    return (await this.postgres.client.user.count({ where: { username } })) > 0;
  }

  async markDeleted(uuid: string): Promise<User | null> {
    const result = await this.postgres.client.user.updateManyAndReturn({
      where: { uuid, deletedAt: null },
      data: { deletedAt: new Date() },
      omit: HIDDEN_FIELDS,
    });
    const row = result[0];
    return row === undefined ? null : User.fromRow(row);
  }
}

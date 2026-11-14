import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { IsNull } from 'typeorm';
import { AlreadyExistsError } from '@archinest/core';
import { TypeOrmAdapter } from '@archinest/postgres-typeorm';
import { UserRecord } from '@/models/entities/user/user.typeorm.js';
import { User } from '@/models/entities/user/user.entity.js';
import { UserAlreadyExistsError } from '@/models/errors/user.errors.js';
import { UserPersistencePort } from './user-persistence.port.js';
import type { NewUserData } from './user-persistence.port.js';

@Injectable()
export class UserTypeOrmAdapter extends UserPersistencePort {
  constructor(private readonly typeorm: TypeOrmAdapter) {
    super();
  }

  async insert(data: NewUserData): Promise<User> {
    const record = Object.assign(new UserRecord(), {
      uuid: randomUUID(),
      email: data.email,
      username: data.username,
      passwordHash: data.passwordHash,
      updatedAt: new Date(),
      deletedAt: null,
    });
    try {
      return User.fromRow(await this.typeorm.create(record));
    } catch (error) {
      if (error instanceof AlreadyExistsError) {
        throw new UserAlreadyExistsError(error.details, { cause: error });
      }
      throw error;
    }
  }

  findActiveByUuid(uuid: string): Promise<User | null> {
    return this.typeorm.guard(async () => {
      const row = await this.typeorm.repository(UserRecord).findOneBy({ uuid, deletedAt: IsNull() });
      return row === null ? null : User.fromRow(row);
    });
  }

  existsByEmail(email: string): Promise<boolean> {
    return this.typeorm.guard(() => this.typeorm.repository(UserRecord).existsBy({ email }));
  }

  existsByUsername(username: string): Promise<boolean> {
    return this.typeorm.guard(() => this.typeorm.repository(UserRecord).existsBy({ username }));
  }

  markDeleted(uuid: string): Promise<User | null> {
    return this.typeorm.guard(async () => {
      const repository = this.typeorm.repository(UserRecord);
      const result = await repository.update({ uuid, deletedAt: IsNull() }, { deletedAt: new Date() });
      if ((result.affected ?? 0) === 0) return null;
      const row = await repository.findOneBy({ uuid });
      return row === null ? null : User.fromRow(row);
    });
  }
}

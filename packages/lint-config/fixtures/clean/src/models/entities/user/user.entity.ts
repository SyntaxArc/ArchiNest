import { Column, Entity } from 'typeorm';
import { TypeOrmUpdatableEntity } from '@archinest/postgres-typeorm';
import { UserNotFoundError } from '../../errors/user.errors.js';

@Entity('users')
export class User extends TypeOrmUpdatableEntity {
  @Column({ type: 'varchar', unique: true })
  email!: string;

  static missing(): UserNotFoundError {
    return new UserNotFoundError();
  }
}

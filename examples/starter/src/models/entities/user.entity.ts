import { Column, Entity } from 'typeorm';
import { TypeOrmBaseEntity } from '@archinest/postgres-typeorm';

@Entity('users')
export class User extends TypeOrmBaseEntity {
  @Column({ type: 'text', unique: true })
  username!: string;

  @Column({ type: 'text', unique: true })
  email!: string;
}

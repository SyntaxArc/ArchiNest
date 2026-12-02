import { TypeOrmDeletableEntity, TypeOrmUpdatableEntity } from '@archinest/postgres-typeorm';
import { Column, Entity, ManyToOne } from 'typeorm';

@Entity('bdd_accounts')
export class BddAccount extends TypeOrmDeletableEntity {
  @Column({ type: 'varchar', unique: true })
  email!: string;

  @Column({ type: 'int', default: 0 })
  rank!: number;

  @Column({ type: 'varchar', nullable: true })
  description!: string | null;
}

@Entity('bdd_posts')
export class BddPost extends TypeOrmUpdatableEntity {
  @Column({ type: 'varchar' })
  title!: string;

  @Column({ type: 'int', default: 1 })
  stars!: number;

  @ManyToOne(() => BddAccount, { nullable: true, onDelete: 'RESTRICT' })
  author!: BddAccount | null;
}

export function account(email: string, rank = 0, description: string | null = null): BddAccount {
  return Object.assign(new BddAccount(), { email, rank, description });
}

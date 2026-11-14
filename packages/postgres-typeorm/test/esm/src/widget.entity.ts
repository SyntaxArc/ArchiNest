import { Column, Entity } from 'typeorm';
import { TypeOrmDeletableEntity } from '@archinest/postgres-typeorm';

@Entity('esm_widgets')
export class Widget extends TypeOrmDeletableEntity {
  @Column()
  label!: string;
}

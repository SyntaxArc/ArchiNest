import { Column, Entity } from 'typeorm';
import { TypeOrmDeletableEntity } from '@archinest/typeorm';

@Entity('esm_widgets')
export class Widget extends TypeOrmDeletableEntity {
  @Column()
  label!: string;
}

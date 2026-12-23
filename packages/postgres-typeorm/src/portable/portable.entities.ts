import { BaseEntity, DeletableEntity, UpdatableEntity } from '@archinest/core';
import type { BaseEntityProps, DeletableEntityProps, UpdatableEntityProps } from '@archinest/core';
import { CreateDateColumn, DeleteDateColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export abstract class PortableBaseEntity extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  override uuid: string = undefined as never;

  @CreateDateColumn()
  override createdAt: Date = undefined as never;

  constructor() {
    super({} as BaseEntityProps);
  }
}

export abstract class PortableUpdatableEntity extends UpdatableEntity {
  @PrimaryGeneratedColumn('uuid')
  override uuid: string = undefined as never;

  @CreateDateColumn()
  override createdAt: Date = undefined as never;

  @UpdateDateColumn()
  override updatedAt: Date = undefined as never;

  constructor() {
    super({} as UpdatableEntityProps);
  }
}

export abstract class PortableDeletableEntity extends DeletableEntity {
  @PrimaryGeneratedColumn('uuid')
  override uuid: string = undefined as never;

  @CreateDateColumn()
  override createdAt: Date = undefined as never;

  @UpdateDateColumn()
  override updatedAt: Date = undefined as never;

  @DeleteDateColumn({ nullable: true })
  override deletedAt: Date | null = undefined as never;

  constructor() {
    super({} as DeletableEntityProps);
  }

  override get isDeleted(): boolean {
    return this.deletedAt !== null && this.deletedAt !== undefined;
  }
}

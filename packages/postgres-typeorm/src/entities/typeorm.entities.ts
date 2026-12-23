import { ArchivableDeletableEntity, ArchivableEntity, BaseEntity, DeletableEntity, UpdatableEntity } from '@archinest/core';
import type {
  ArchivableDeletableEntityProps,
  ArchivableEntityProps,
  BaseEntityProps,
  DeletableEntityProps,
  UpdatableEntityProps,
} from '@archinest/core';
import { Column, CreateDateColumn, DeleteDateColumn, PrimaryGeneratedColumn, UpdateDateColumn } from 'typeorm';

export abstract class TypeOrmBaseEntity extends BaseEntity {
  @PrimaryGeneratedColumn('uuid')
  override uuid: string = undefined as never;

  @CreateDateColumn({ type: 'timestamptz' })
  override createdAt: Date = undefined as never;

  constructor() {
    super({} as BaseEntityProps);
  }
}

export abstract class TypeOrmUpdatableEntity extends UpdatableEntity {
  @PrimaryGeneratedColumn('uuid')
  override uuid: string = undefined as never;

  @CreateDateColumn({ type: 'timestamptz' })
  override createdAt: Date = undefined as never;

  @UpdateDateColumn({ type: 'timestamptz' })
  override updatedAt: Date = undefined as never;

  constructor() {
    super({} as UpdatableEntityProps);
  }
}

export abstract class TypeOrmDeletableEntity extends DeletableEntity {
  @PrimaryGeneratedColumn('uuid')
  override uuid: string = undefined as never;

  @CreateDateColumn({ type: 'timestamptz' })
  override createdAt: Date = undefined as never;

  @UpdateDateColumn({ type: 'timestamptz' })
  override updatedAt: Date = undefined as never;

  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  override deletedAt: Date | null = undefined as never;

  constructor() {
    super({} as DeletableEntityProps);
  }

  override get isDeleted(): boolean {
    return this.deletedAt !== null && this.deletedAt !== undefined;
  }
}

export abstract class TypeOrmArchivableEntity extends ArchivableEntity {
  @PrimaryGeneratedColumn('uuid')
  override uuid: string = undefined as never;

  @CreateDateColumn({ type: 'timestamptz' })
  override createdAt: Date = undefined as never;

  @UpdateDateColumn({ type: 'timestamptz' })
  override updatedAt: Date = undefined as never;

  @Column({ type: 'boolean', default: false })
  override isArchived: boolean = undefined as never;

  @Column({ type: 'uuid', nullable: true })
  override originUuid: string | null = undefined as never;

  constructor() {
    super({} as ArchivableEntityProps);
  }
}

export abstract class TypeOrmArchivableDeletableEntity extends ArchivableDeletableEntity {
  @PrimaryGeneratedColumn('uuid')
  override uuid: string = undefined as never;

  @CreateDateColumn({ type: 'timestamptz' })
  override createdAt: Date = undefined as never;

  @UpdateDateColumn({ type: 'timestamptz' })
  override updatedAt: Date = undefined as never;

  @DeleteDateColumn({ type: 'timestamptz', nullable: true })
  override deletedAt: Date | null = undefined as never;

  @Column({ type: 'boolean', default: false })
  override isArchived: boolean = undefined as never;

  @Column({ type: 'uuid', nullable: true })
  override originUuid: string | null = undefined as never;

  constructor() {
    super({} as ArchivableDeletableEntityProps);
  }

  override get isDeleted(): boolean {
    return this.deletedAt !== null && this.deletedAt !== undefined;
  }
}

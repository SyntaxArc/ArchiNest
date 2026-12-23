import { ArchivableDeletableEntity, ArchivableEntity, BaseEntity, DeletableEntity, UpdatableEntity } from '@archinest/core';
import type {
  AdminAttributes,
  ArchivableDeletableEntityProps,
  ArchivableEntityProps,
  BaseEntityProps,
  DeletableEntityProps,
  ManagerAttributes,
  UpdatableAdminAttributes,
  UpdatableEntityProps,
  UpdatableManagerAttributes,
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

type EntityBase<T> = abstract new () => T;

type WithColumns<TBase, TColumns> = TBase extends EntityBase<infer T> ? EntityBase<T & TColumns> : never;

function withAdmin<TBase extends EntityBase<object>>(base: TBase): WithColumns<TBase, AdminAttributes> {
  abstract class WithAdmin extends (base as EntityBase<object>) {
    @Column({ type: 'uuid' })
    createdByAdminUuid: string = undefined as never;
  }
  return WithAdmin as unknown as WithColumns<TBase, AdminAttributes>;
}

function withManager<TBase extends EntityBase<object>>(base: TBase): WithColumns<TBase, ManagerAttributes> {
  abstract class WithManager extends (base as EntityBase<object>) {
    @Column({ type: 'uuid' })
    createdByUuid: string = undefined as never;
  }
  return WithManager as unknown as WithColumns<TBase, ManagerAttributes>;
}

function withUpdatableAdmin<TBase extends EntityBase<object>>(base: TBase): WithColumns<TBase, UpdatableAdminAttributes> {
  abstract class WithUpdatableAdmin extends (base as EntityBase<object>) {
    @Column({ type: 'uuid' })
    updatedByAdminUuid: string = undefined as never;
  }
  return WithUpdatableAdmin as unknown as WithColumns<TBase, UpdatableAdminAttributes>;
}

function withUpdatableManager<TBase extends EntityBase<object>>(base: TBase): WithColumns<TBase, UpdatableManagerAttributes> {
  abstract class WithUpdatableManager extends (base as EntityBase<object>) {
    @Column({ type: 'uuid' })
    updatedByUuid: string = undefined as never;
  }
  return WithUpdatableManager as unknown as WithColumns<TBase, UpdatableManagerAttributes>;
}

export abstract class TypeOrmAdminEntity extends withAdmin(TypeOrmBaseEntity) {}

export abstract class TypeOrmManagerEntity extends withManager(TypeOrmBaseEntity) {}

export abstract class TypeOrmUpdatableAdminEntity extends withUpdatableAdmin(withAdmin(TypeOrmUpdatableEntity)) {}

export abstract class TypeOrmUpdatableManagerEntity extends withUpdatableManager(withManager(TypeOrmUpdatableEntity)) {}

export abstract class TypeOrmDeletableAdminEntity extends withUpdatableAdmin(withAdmin(TypeOrmDeletableEntity)) {}

export abstract class TypeOrmDeletableManagerEntity extends withUpdatableManager(withManager(TypeOrmDeletableEntity)) {}

export abstract class TypeOrmArchivableAdminEntity extends withAdmin(TypeOrmArchivableEntity) {}

export abstract class TypeOrmArchivableManagerEntity extends withManager(TypeOrmArchivableEntity) {}

export abstract class TypeOrmUpdatableManagerAdminEntity extends withUpdatableManager(withManager(TypeOrmUpdatableAdminEntity)) {}

export abstract class TypeOrmArchivableManagerAdminEntity extends withAdmin(withManager(TypeOrmArchivableEntity)) {}

export abstract class TypeOrmArchivableDeletableAdminEntity extends withAdmin(TypeOrmArchivableDeletableEntity) {}

export abstract class TypeOrmArchivableDeletableManagerEntity extends withManager(TypeOrmArchivableDeletableEntity) {}

export abstract class TypeOrmDeletableManagerAdminEntity extends withUpdatableManager(withManager(TypeOrmDeletableAdminEntity)) {}

export abstract class TypeOrmArchivableDeletableManagerAdminEntity extends withAdmin(withManager(TypeOrmArchivableDeletableEntity)) {}

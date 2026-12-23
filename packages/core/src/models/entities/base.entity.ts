export interface BaseEntityProps {
  uuid: string;
  createdAt: Date;
}

export interface UpdatableEntityProps extends BaseEntityProps {
  updatedAt: Date;
}

export interface DeletableEntityProps extends UpdatableEntityProps {
  deletedAt: Date | null;
}

export interface ArchivableEntityProps extends UpdatableEntityProps {
  isArchived: boolean;
  originUuid: string | null;
}

export interface ArchivableDeletableEntityProps extends DeletableEntityProps {
  isArchived: boolean;
  originUuid: string | null;
}

export interface AdminAttributes {
  createdByAdminUuid: string;
}

export interface ManagerAttributes {
  createdByUuid: string;
}

export interface UpdatableAdminAttributes {
  updatedByAdminUuid: string;
}

export interface UpdatableManagerAttributes {
  updatedByUuid: string;
}

export abstract class BaseEntity {
  readonly uuid: string;
  readonly createdAt: Date;

  protected constructor(props: BaseEntityProps) {
    this.uuid = props.uuid;
    this.createdAt = props.createdAt;
  }
}

export abstract class UpdatableEntity extends BaseEntity {
  readonly updatedAt: Date;

  protected constructor(props: UpdatableEntityProps) {
    super(props);
    this.updatedAt = props.updatedAt;
  }
}

export abstract class DeletableEntity extends UpdatableEntity {
  readonly deletedAt: Date | null;

  protected constructor(props: DeletableEntityProps) {
    super(props);
    this.deletedAt = props.deletedAt;
  }

  get isDeleted(): boolean {
    return this.deletedAt !== null;
  }
}

export abstract class ArchivableEntity extends UpdatableEntity {
  readonly isArchived: boolean;
  readonly originUuid: string | null;

  protected constructor(props: ArchivableEntityProps) {
    super(props);
    this.isArchived = props.isArchived;
    this.originUuid = props.originUuid;
  }
}

export abstract class ArchivableDeletableEntity extends DeletableEntity {
  readonly isArchived: boolean;
  readonly originUuid: string | null;

  protected constructor(props: ArchivableDeletableEntityProps) {
    super(props);
    this.isArchived = props.isArchived;
    this.originUuid = props.originUuid;
  }
}

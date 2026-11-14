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

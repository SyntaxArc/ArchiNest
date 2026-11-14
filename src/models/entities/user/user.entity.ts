import { DeletableEntity } from '@archinest/core';

export interface UserRow {
  uuid: string;
  email: string;
  username: string;
  createdAt: Date;
  updatedAt: Date;
  deletedAt: Date | null;
}

export class User extends DeletableEntity {
  readonly email: string;
  readonly username: string;

  private constructor(row: UserRow) {
    super(row);
    this.email = row.email;
    this.username = row.username;
  }

  static fromRow(row: UserRow): User {
    return new User(row);
  }

  canAuthenticate(): boolean {
    return !this.isDeleted;
  }
}

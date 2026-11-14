import type { EntitySchemaOptions } from 'typeorm';

export class UserRecord {
  uuid!: string;
  email!: string;
  username!: string;
  passwordHash!: string;
  createdAt!: Date;
  updatedAt!: Date;
  deletedAt!: Date | null;
}

export const userSchema: EntitySchemaOptions<UserRecord> = {
  name: 'User',
  target: UserRecord,
  tableName: 'users',
  columns: {
    uuid: { type: 'uuid', primary: true },
    email: { type: 'text' },
    username: { type: 'text' },
    passwordHash: { name: 'password_hash', type: 'text', select: false },
    createdAt: { name: 'created_at', type: 'timestamptz', precision: 3, createDate: true },
    updatedAt: { name: 'updated_at', type: 'timestamptz', precision: 3, updateDate: true },
    deletedAt: { name: 'deleted_at', type: 'timestamptz', precision: 3, nullable: true },
  },
};

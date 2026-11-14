import type { User } from '@/models/entities/user/user.entity.js';

export interface NewUserData {
  email: string;
  username: string;
  passwordHash: string;
}

export abstract class UserPersistencePort {
  abstract insert(data: NewUserData): Promise<User>;
  abstract findActiveByUuid(uuid: string): Promise<User | null>;
  abstract existsByEmail(email: string): Promise<boolean>;
  abstract existsByUsername(username: string): Promise<boolean>;
  abstract markDeleted(uuid: string): Promise<User | null>;
}

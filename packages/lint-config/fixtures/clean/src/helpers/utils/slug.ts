import { UserNotFoundError } from '@/models/errors/user.errors.js';

export function slug(value: string): string {
  return value.length === 0 ? new UserNotFoundError().name : value.toLowerCase();
}

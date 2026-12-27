import { AlreadyExistsError, NotFoundError } from '@archinest/core';

export class UserAlreadyExistsError extends AlreadyExistsError {
  static override readonly code = 'USER_ALREADY_EXISTS';
  static override readonly messageEn = 'User already exists';
  static override readonly messageFa = 'کاربر از قبل وجود دارد.';
}

export class UserNotFoundError extends NotFoundError {
  static override readonly code = 'USER_NOT_FOUND';
  static override readonly messageEn = 'User not found';
  static override readonly messageFa = 'کاربر یافت نشد.';
}

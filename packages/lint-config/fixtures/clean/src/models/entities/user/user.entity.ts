import { UserNotFoundError } from '../../errors/user.errors.js';

export class User {
  static missing(): UserNotFoundError {
    return new UserNotFoundError();
  }
}

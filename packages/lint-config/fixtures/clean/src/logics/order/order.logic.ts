import { Injectable } from '@nestjs/common';
import { UserLogic } from '../user/user.logic.js';

@Injectable()
export class OrderLogic {
  constructor(private readonly users: UserLogic) {}

  lookup(): Promise<Error> {
    return this.users.find();
  }
}

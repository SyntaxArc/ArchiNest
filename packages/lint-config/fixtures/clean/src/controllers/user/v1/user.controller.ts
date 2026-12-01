import { Controller, Get } from '@nestjs/common';
import { UserLogic } from '@/logics/user/user.logic.js';

@Controller({ path: 'users', version: '1' })
export class UserV1Controller {
  constructor(private readonly logic: UserLogic) {}

  @Get()
  find(): Promise<Error> {
    return this.logic.find();
  }
}

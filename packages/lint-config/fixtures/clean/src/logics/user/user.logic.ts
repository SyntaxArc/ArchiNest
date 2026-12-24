import { Injectable } from '@nestjs/common';
import type { PrismaClient } from '@prisma/client';
import { Transactional } from '@archinest/core';
import { UserNotFoundError } from '@/models/errors/user.errors.js';
import { UserRepository } from '@/repositories/user/user.repository.js';

@Injectable()
export class UserLogic {
  constructor(private readonly repository: UserRepository) {}

  @Transactional()
  async find(): Promise<UserNotFoundError> {
    void this.repository;
    return new UserNotFoundError();
  }

  typeOnly(client: PrismaClient): PrismaClient {
    return client;
  }
}

import { Inject, Injectable } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';
import { PrismaClient } from '@prisma/client';
import { User } from '@/models/entities/user/user.entity.js';

@Injectable()
export class UserPostgresAdapter {
  constructor(
    @Inject('LEGACY_CLIENT') readonly legacy: PrismaClient,
    readonly moduleRef: ModuleRef,
  ) {}

  entity(): typeof User {
    return User;
  }
}

import { Injectable } from '@nestjs/common';
import { UserPostgresAdapter } from './adapters/user-postgres.adapter.js';

@Injectable()
export class UserRepository {
  constructor(private readonly adapter: UserPostgresAdapter) {}

  describe(): UserPostgresAdapter {
    return this.adapter;
  }
}

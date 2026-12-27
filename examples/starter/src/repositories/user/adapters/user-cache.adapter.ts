import { Injectable } from '@nestjs/common';
import { RedisPort } from '@archinest/redis';
import { UserResponseDto } from '../../../models/dtos/user/user-repository.dto.js';

const USER_TTL_SECONDS = 3600;

@Injectable()
export class UserCacheAdapter {
  constructor(private readonly redis: RedisPort) {}

  async getUser(uuid: string): Promise<UserResponseDto | null> {
    const cached = await this.redis.get(`user:${uuid}`);
    return cached === null ? null : UserResponseDto.from(JSON.parse(cached) as object);
  }

  async setUser(user: UserResponseDto): Promise<void> {
    await this.redis.set(`user:${user.uuid}`, JSON.stringify(user), { ex: USER_TTL_SECONDS });
  }
}

import { Injectable } from '@nestjs/common';
import { CacheService } from '@archinest/redis';
import { UserResponseDto } from '@/models/dtos/user/user-repository.dto.js';

const NAMESPACE = 'user';

interface CachedUser {
  uuid: string;
  email: string;
  username: string;
  createdAt: string;
}

function snapshot(user: UserResponseDto): CachedUser {
  return { uuid: user.uuid, email: user.email, username: user.username, createdAt: user.createdAt.toISOString() };
}

function revive(cached: CachedUser): UserResponseDto {
  return UserResponseDto.from({ ...cached, createdAt: new Date(cached.createdAt) });
}

@Injectable()
export class UserCacheAdapter {
  constructor(private readonly cache: CacheService) {}

  async remember(uuid: string, load: () => Promise<UserResponseDto | null>): Promise<UserResponseDto | null> {
    const cached = await this.cache.getOrSet<CachedUser | null>(
      this.cache.key(NAMESPACE, uuid),
      async () => {
        const user = await load();
        return user === null ? null : snapshot(user);
      },
      { cacheNull: false },
    );
    return cached === null ? null : revive(cached);
  }

  async evict(uuid: string): Promise<void> {
    await this.cache.delete(this.cache.key(NAMESPACE, uuid));
  }
}

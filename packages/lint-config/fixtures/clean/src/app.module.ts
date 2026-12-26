import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@archinest/postgres-typeorm';
import { RedisModule } from '@archinest/redis';
import { UserModule } from '@/configs/containers/user.module.js';
import { User } from '@/models/entities/user/user.entity.js';

@Module({ imports: [TypeOrmModule.forRoot({ entities: [User] }), RedisModule, UserModule] })
export class AppModule {}

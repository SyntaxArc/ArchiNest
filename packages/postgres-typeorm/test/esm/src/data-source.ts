import { BaseConfig } from '@archinest/core';
import { createCliDataSource } from '@archinest/postgres-typeorm';

export default createCliDataSource({
  config: BaseConfig.load().POSTGRES,
  entities: [new URL('./*.entity.js', import.meta.url).pathname],
  migrations: [new URL('./migrations/*.js', import.meta.url).pathname],
});

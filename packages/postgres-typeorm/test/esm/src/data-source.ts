import { buildConfig } from '@archinest/core';
import { TypeOrmConfigSection, createCliDataSource } from '@archinest/postgres-typeorm';

class AppConfig {
  POSTGRES = new TypeOrmConfigSection();
  customize(): void {}
}

export default createCliDataSource({
  config: buildConfig(AppConfig).POSTGRES,
  entities: [new URL('./*.entity.js', import.meta.url).pathname],
  migrations: [new URL('./migrations/*.js', import.meta.url).pathname],
});

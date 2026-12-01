import { VersioningType } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { AppConfig } from './app.config.js';

export function configureApp(app: INestApplication): INestApplication {
  const config = app.get(AppConfig);
  if (config.HTTP.GLOBAL_PREFIX !== '') app.setGlobalPrefix(config.HTTP.GLOBAL_PREFIX);
  app.enableVersioning({ type: VersioningType.URI });
  app.enableShutdownHooks();
  return app;
}

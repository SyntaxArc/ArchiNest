import type { INestApplicationContext, LoggerService } from '@nestjs/common';
import { ModuleRef } from '@nestjs/core';

export const APPLICATION_LOGGER = Symbol('ARCHINEST_APPLICATION_LOGGER');

function registeredLogger(app: INestApplicationContext): LoggerService | undefined {
  try {
    return app.get(ModuleRef).get<LoggerService>(APPLICATION_LOGGER, { strict: false });
  } catch {
    return undefined;
  }
}

export function useApplicationLogger(app: INestApplicationContext): void {
  const logger = registeredLogger(app);
  if (logger !== undefined) app.useLogger(logger);
  app.flushLogs();
}

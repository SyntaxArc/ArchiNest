import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { Logger, ValidationPipe } from '@nestjs/common';
import type { INestApplication, NestApplicationOptions, Type } from '@nestjs/common';
import { HttpAdapterHost, NestFactory } from '@nestjs/core';
import type { BaseConfig } from '../../configs/base.config.js';
import { readyConfig, resolveConfig } from '../../configs/config.module.js';
import type { HttpConfigSection } from '../../configs/sections/http.section.js';
import { ApplicationExceptionFilter } from '../../filters/application-exception.filter.js';
import { SseErrorInterceptor } from '../../filters/sse-error.interceptor.js';
import { DTO_VALIDATION_DEFAULTS } from '../../models/dtos/base.dto.js';
import { requestValidationError } from '../errors/validation.js';
import { useApplicationLogger } from './application-logger.js';
import { corsOptions } from './cors.js';
import {
  accessLogMiddleware,
  concurrencyMiddleware,
  dateHeaderMiddleware,
  httpsRedirectMiddleware,
  trustedHostMiddleware,
} from './middleware.js';
import { setupDocs, uniqueRouteId } from './openapi.js';

export interface CreateHttpAppOptions {
  configureExceptionFilters?: boolean;
  includeCommonResponses?: boolean;
  nest?: NestApplicationOptions;
}

export interface MultipartLimits {
  fields?: number;
  files?: number;
  fieldSize?: number;
  fileSize?: number;
}

interface BodyParserApplication extends INestApplication {
  useBodyParser(type: 'json' | 'urlencoded', options: Record<string, unknown>): unknown;
}

interface BacklogApplication {
  listen(port: number, host: string, backlog: number): Promise<unknown>;
}

interface SettableServer {
  set(name: string, value: unknown): void;
  disable(name: string): void;
}

const logger = new Logger('AppUtils');

function hasBodyLimits(http: HttpConfigSection): boolean {
  return http.MAX_BODY_SIZE !== undefined || http.FORM_LIMITS.MAX_FIELDS !== undefined;
}

function applyBodyLimits(app: INestApplication, http: HttpConfigSection): void {
  const parsers = app as BodyParserApplication;
  const limit = http.MAX_BODY_SIZE === undefined ? {} : { limit: http.MAX_BODY_SIZE };
  const fields = http.FORM_LIMITS.MAX_FIELDS === undefined ? {} : { parameterLimit: http.FORM_LIMITS.MAX_FIELDS };
  parsers.useBodyParser('json', limit);
  parsers.useBodyParser('urlencoded', { extended: true, ...limit, ...fields });
}

async function applyMiddleware(app: INestApplication, http: HttpConfigSection): Promise<void> {
  if (http.ACCESS_LOG) app.use(accessLogMiddleware());
  if (!http.DATE_HEADER) app.use(dateHeaderMiddleware(false));
  if (http.LIMITS.CONCURRENCY !== undefined) app.use(concurrencyMiddleware(http.LIMITS.CONCURRENCY));
  if (http.TRUSTED_HOST.IS_ENABLED) {
    if (http.TRUSTED_HOST.ALLOWED_HOSTS.length === 0) {
      logger.warn('TrustedHost middleware enabled but HTTP__TRUSTED_HOST__ALLOWED_HOSTS is empty; skipping');
    } else {
      app.use(trustedHostMiddleware(http.TRUSTED_HOST));
    }
  }
  if (http.HTTPS_REDIRECT.IS_ENABLED) app.use(httpsRedirectMiddleware());
  if (http.GZIP.IS_ENABLED) {
    const { default: compression } = await import('compression');
    app.use(
      compression({
        threshold: http.GZIP.MINIMUM_SIZE,
        level: http.GZIP.COMPRESSLEVEL,
        filter: (request, response) =>
          !String(response.getHeader('content-type') ?? '').startsWith('text/event-stream') &&
          compression.filter(request, response),
      }),
    );
  }
  app.enableCors(corsOptions(http.CORS));
}

function limitShutdown(server: Server, seconds: number): void {
  const close = server.close.bind(server);
  server.close = (callback) => {
    setTimeout(() => server.closeAllConnections(), seconds * 1000).unref();
    return close(callback);
  };
}

export class AppUtils {
  static async createHttpApp(
    rootModule: Type<unknown>,
    config?: BaseConfig,
    options: CreateHttpAppOptions = {},
  ): Promise<INestApplication> {
    const settings = await readyConfig(config);
    const http = settings.HTTP;
    const httpsOptions = AppUtils.httpsOptions(http);
    const app = await NestFactory.create(rootModule, {
      bufferLogs: true,
      ...options.nest,
      ...(httpsOptions === undefined ? {} : { httpsOptions }),
      ...(hasBodyLimits(http) ? { bodyParser: false } : {}),
    });
    if (options.nest?.logger === undefined) useApplicationLogger(app);
    else app.flushLogs();
    const server = app.getHttpAdapter().getInstance() as SettableServer;
    if (http.PROXY_HEADERS) {
      server.set('trust proxy', http.FORWARDED_ALLOW_IPS.includes('*') ? true : http.FORWARDED_ALLOW_IPS);
    }
    if (!http.SERVER_HEADER) server.disable('x-powered-by');
    if (http.API_PREFIX !== '') app.setGlobalPrefix(http.API_PREFIX);
    await applyMiddleware(app, http);
    if (hasBodyLimits(http)) applyBodyLimits(app, http);
    app.useGlobalPipes(new ValidationPipe({ ...DTO_VALIDATION_DEFAULTS, exceptionFactory: requestValidationError }));
    if (options.configureExceptionFilters !== false) {
      const errors = { language: settings.LANGUAGE };
      app.useGlobalFilters(new ApplicationExceptionFilter(app.get(HttpAdapterHost), errors));
      app.useGlobalInterceptors(new SseErrorInterceptor(errors));
    }
    await setupDocs(app, settings, options.includeCommonResponses !== false);
    return app;
  }

  static async listen(app: INestApplication, config?: BaseConfig): Promise<void> {
    const http = resolveConfig(config).HTTP;
    const server = app.getHttpServer() as Server;
    server.keepAliveTimeout = http.TIMEOUT_KEEP_ALIVE * 1000;
    if (http.TIMEOUT_GRACEFUL_SHUTDOWN !== undefined) limitShutdown(server, http.TIMEOUT_GRACEFUL_SHUTDOWN);
    app.enableShutdownHooks();
    await (app as unknown as BacklogApplication).listen(http.SERVE_PORT, http.SERVE_HOST, http.LIMITS.BACKLOG);
  }

  static httpsOptions(http: HttpConfigSection = resolveConfig().HTTP): { key: Buffer; cert: Buffer; ca?: Buffer } | undefined {
    const { KEYFILE, CERTFILE, CA_CERTS } = http.TLS;
    if (KEYFILE === '' || CERTFILE === '') return undefined;
    const pair = { key: readFileSync(KEYFILE), cert: readFileSync(CERTFILE) };
    return CA_CERTS === '' ? pair : { ...pair, ca: readFileSync(CA_CERTS) };
  }

  static multipartLimits(http: HttpConfigSection = resolveConfig().HTTP): MultipartLimits {
    const { MAX_FIELDS, MAX_FILES, MAX_PART_SIZE } = http.FORM_LIMITS;
    const limits: MultipartLimits = {};
    if (MAX_FIELDS !== undefined) limits.fields = MAX_FIELDS;
    if (MAX_FILES !== undefined) limits.files = MAX_FILES;
    if (MAX_PART_SIZE !== undefined) limits.fieldSize = MAX_PART_SIZE;
    if (http.MAX_BODY_SIZE !== undefined) limits.fileSize = http.MAX_BODY_SIZE;
    return limits;
  }

  static uniqueRouteId(tag: string | undefined, name: string): string {
    return uniqueRouteId(tag, name);
  }
}

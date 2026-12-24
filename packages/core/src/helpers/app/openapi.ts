import type { INestApplication } from '@nestjs/common';
import type { BaseConfig } from '../../configs/base.config.js';
import { UnavailableError, UnknownError } from '../../models/errors/system.errors.js';
import { InvalidArgumentError } from '../../models/errors/validation.errors.js';
import { getNestExceptionResponses } from '../errors/openapi.js';
import type { OpenApiErrorResponse } from '../errors/openapi.js';

const DEFAULT_VERSION = '0.1.0';

export function uniqueRouteId(tag: string | undefined, name: string): string {
  return tag === undefined || tag === '' ? name : `${tag}-${name}`;
}

function commonResponses(): (OpenApiErrorResponse & { status: number })[] {
  const responses = getNestExceptionResponses([UnknownError, UnavailableError, InvalidArgumentError]);
  return Object.entries(responses).map(([status, response]) => ({ status: Number(status), ...response }));
}

export async function setupDocs(app: INestApplication, config: BaseConfig, includeCommonResponses: boolean): Promise<void> {
  const { DOCS_URL, OPENAPI_URL, PROJECT_NAME, SWAGGER_UI_PARAMS } = config.HTTP;
  if (DOCS_URL === '' && OPENAPI_URL === '') return;
  const { DocumentBuilder, SwaggerModule } = await import('@nestjs/swagger');
  const builder = new DocumentBuilder().setTitle(PROJECT_NAME).setVersion(config.OTEL.SERVICE_VERSION || DEFAULT_VERSION);
  if (includeCommonResponses) builder.addGlobalResponse(...commonResponses());
  const operationIdFactory = (controller: string, method: string): string =>
    uniqueRouteId(controller.replace(/Controller$/, ''), method);
  SwaggerModule.setup(DOCS_URL || OPENAPI_URL, app, () => SwaggerModule.createDocument(app, builder.build(), { operationIdFactory }), {
    ui: DOCS_URL !== '',
    raw: ['json'],
    ...(OPENAPI_URL === '' ? {} : { jsonDocumentUrl: OPENAPI_URL }),
    customSiteTitle: `${PROJECT_NAME} - Swagger UI`,
    swaggerOptions: SWAGGER_UI_PARAMS,
  });
}

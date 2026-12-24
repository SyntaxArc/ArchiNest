import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import type { NestMiddleware } from '@nestjs/common';
import { CLS_ID, ClsService } from 'nestjs-cls';
import { OBSERVABILITY_OPTIONS } from '../nest/observability.tokens.js';
import type { ResolvedObservabilityOptions } from '../nest/observability.options.js';

export const DEFAULT_REQUEST_ID_HEADER = 'x-request-id';
const VALID_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

interface HeaderRequest {
  headers: Record<string, string | string[] | undefined>;
}

interface HeaderResponse {
  setHeader(name: string, value: string): unknown;
}

export function pickRequestId(header: string | string[] | undefined): string {
  const candidate = Array.isArray(header) ? header[0] : header;
  return candidate !== undefined && VALID_REQUEST_ID.test(candidate) ? candidate : randomUUID();
}

@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  private readonly header: string;

  constructor(
    private readonly cls: ClsService,
    @Inject(OBSERVABILITY_OPTIONS) options: ResolvedObservabilityOptions,
  ) {
    this.header = (options.requestIdHeader ?? DEFAULT_REQUEST_ID_HEADER).toLowerCase();
  }

  use(request: HeaderRequest, response: HeaderResponse, next: (error?: unknown) => void): void {
    const proceed = (): void => {
      const id = pickRequestId(request.headers[this.header]);
      this.cls.setIfUndefined(CLS_ID, id);
      response.setHeader(this.header, this.cls.getId() as string);
      next();
    };
    if (this.cls.isActive()) proceed();
    else this.cls.run(proceed);
  }
}

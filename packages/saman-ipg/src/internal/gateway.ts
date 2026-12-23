import { BaseError, InternalError, InvalidArgumentError, NotFoundError, UnavailableError } from '@archinest/core';
import type { IncomingHttpHeaders } from 'node:http';
import { objectOf } from './fields.js';
import type { JsonObject } from './fields.js';
import type { GatewayTransport } from './transport.js';

export interface GatewayReply {
  data: JsonObject;
  headers: IncomingHttpHeaders;
}

export class GatewayStatusError extends Error {
  constructor(readonly status: number) {
    super(`The gateway answered with HTTP status ${status}`);
    this.name = 'GatewayStatusError';
  }
}

function statusError(status: number, resourceType: string): BaseError {
  const options = { cause: new GatewayStatusError(status) };
  if (status >= 500) return new UnavailableError({ resourceType }, options);
  if (status === 404) return new NotFoundError({ resourceType, statusCode: status }, options);
  if (status >= 400) return new InvalidArgumentError({ argumentName: resourceType, statusCode: status }, options);
  return new InternalError({}, options);
}

export async function postJson(
  transport: GatewayTransport,
  url: string,
  payload: JsonObject,
  resourceType: string,
): Promise<GatewayReply> {
  let response;
  try {
    response = await transport.send(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    throw new UnavailableError({ resourceType }, { cause: error });
  }
  if (response.status < 200 || response.status >= 300) throw statusError(response.status, resourceType);
  let parsed: unknown;
  try {
    parsed = JSON.parse(response.text);
  } catch {
    throw new InternalError();
  }
  return { data: objectOf(parsed), headers: response.headers };
}

import type { EventEmitter } from 'node:events';
import type { IncomingHttpHeaders } from 'node:http2';
import { ConfigurationError } from '@archinest/core';

function restoreRepeatedAuthorization(
  _stream: unknown,
  headers: IncomingHttpHeaders,
  _flags: number,
  rawHeaders: readonly string[],
): void {
  const values = rawHeaders.filter((_, index) => index % 2 === 1 && rawHeaders[index - 1] === 'authorization');
  if (values.length > 1) Object.assign(headers, { authorization: values });
}

export function keepRepeatedAuthorization(server: unknown): void {
  const { http2Servers } = server as { http2Servers?: Map<EventEmitter, unknown> };
  if (http2Servers === undefined || http2Servers.size === 0) {
    throw new ConfigurationError({ operation: 'grpc_server', reason: 'repeated_authorization_unchecked' });
  }
  for (const http2Server of http2Servers.keys()) http2Server.prependListener('stream', restoreRepeatedAuthorization);
}

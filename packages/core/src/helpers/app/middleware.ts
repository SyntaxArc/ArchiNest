import type { IncomingMessage, ServerResponse } from 'node:http';
import type { TrustedHostConfigSection } from '../../configs/sections/http-server.section.js';

export type HttpRequest = IncomingMessage & { originalUrl?: string; secure?: boolean };

export type HttpMiddleware = (request: HttpRequest, response: ServerResponse, next: () => void) => void;

function hostName(header: string): string {
  const host = header.toLowerCase();
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1);
  return host.split(':')[0] ?? '';
}

function isAllowed(host: string, patterns: readonly string[]): boolean {
  return patterns.some((pattern) => {
    const expected = pattern.toLowerCase();
    return expected === '*' || expected === host || (expected.startsWith('*.') && host.endsWith(expected.slice(1)));
  });
}

function redirect(response: ServerResponse, location: string): void {
  response.writeHead(307, { location, 'content-length': '0' });
  response.end();
}

export function trustedHostMiddleware(config: TrustedHostConfigSection): HttpMiddleware {
  return (request, response, next) => {
    const header = request.headers.host ?? '';
    const host = hostName(header);
    if (isAllowed(host, config.ALLOWED_HOSTS)) {
      next();
      return;
    }
    if (config.WWW_REDIRECT && isAllowed(`www.${host}`, config.ALLOWED_HOSTS)) {
      const scheme = request.secure === true ? 'https' : 'http';
      redirect(response, `${scheme}://www.${header}${request.originalUrl ?? request.url ?? '/'}`);
      return;
    }
    response.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('Invalid host header');
  };
}

export function httpsRedirectMiddleware(): HttpMiddleware {
  return (request, response, next) => {
    if (request.secure === true) {
      next();
      return;
    }
    const authority = (request.headers.host ?? '').replace(/:(?:80|443)$/, '');
    redirect(response, `https://${authority}${request.originalUrl ?? request.url ?? '/'}`);
  };
}

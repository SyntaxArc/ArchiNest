import type { ServerResponse } from 'node:http';
import { describe, expect, it } from 'vitest';
import { CorsConfigSection, TrustedHostConfigSection } from '../../configs/sections/http-server.section.js';
import { corsOptions } from './cors.js';
import { httpsRedirectMiddleware, trustedHostMiddleware } from './middleware.js';
import type { HttpMiddleware } from './middleware.js';

interface Outcome {
  passed: boolean;
  status?: number;
  location?: string;
}

function run(middleware: HttpMiddleware, host: string, secure = false): Outcome {
  const outcome: Outcome = { passed: false };
  const response = {
    writeHead: (status: number, headers: Record<string, string>) => {
      outcome.status = status;
      if (headers['location'] !== undefined) outcome.location = headers['location'];
    },
    end: () => undefined,
  } as unknown as ServerResponse;
  middleware({ headers: { host }, url: '/a?b=1', secure } as never, response, () => {
    outcome.passed = true;
  });
  return outcome;
}

function trusting(...hosts: string[]): HttpMiddleware {
  const config = new TrustedHostConfigSection();
  config.ALLOWED_HOSTS = hosts;
  return trustedHostMiddleware(config);
}

describe('trustedHostMiddleware', () => {
  it('matches exact, wildcard, port and IPv6 hosts', () => {
    expect(run(trusting('example.com'), 'EXAMPLE.com:8080').passed).toBe(true);
    expect(run(trusting('*.example.com'), 'api.example.com').passed).toBe(true);
    expect(run(trusting('*.example.com'), 'badexample.com').status).toBe(400);
    expect(run(trusting('[::1]'), '[::1]:3000').passed).toBe(true);
    expect(run(trusting('*'), 'anything').passed).toBe(true);
  });

  it('redirects to the www host when only that one is allowed', () => {
    expect(run(trusting('www.example.com'), 'example.com')).toEqual({
      passed: false,
      status: 307,
      location: 'http://www.example.com/a?b=1',
    });
  });
});

describe('httpsRedirectMiddleware', () => {
  it('redirects plain requests and drops the default port', () => {
    expect(run(httpsRedirectMiddleware(), 'example.com:80').location).toBe('https://example.com/a?b=1');
    expect(run(httpsRedirectMiddleware(), 'example.com:8080').location).toBe('https://example.com:8080/a?b=1');
    expect(run(httpsRedirectMiddleware(), 'example.com', true).passed).toBe(true);
  });
});

describe('corsOptions', () => {
  it('reflects any origin with credentials and answers a star without them', () => {
    const cors = new CorsConfigSection();
    expect(corsOptions(cors).origin).toBe(true);
    cors.ALLOW_CREDENTIALS = false;
    expect(corsOptions(cors).origin).toBe('*');
  });

  it('strips slashes and anchors the origin expression', () => {
    const cors = new CorsConfigSection();
    cors.ALLOW_ORIGINS = ['https://example.com/'];
    cors.ALLOW_ORIGIN_REGEX = 'https://.*\\.example\\.com';
    expect(corsOptions(cors).origin).toEqual(['https://example.com', /^(?:https:\/\/.*\.example\.com)$/u]);
  });
});

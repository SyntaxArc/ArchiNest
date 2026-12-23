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
  it('answers a star without credentials by default', () => {
    const cors = new CorsConfigSection();
    expect(corsOptions(cors)).toMatchObject({ origin: '*', credentials: false });
    expect(cors.validate()).toEqual([]);
  });

  it('never reflects an arbitrary origin with credentials', () => {
    const star = new CorsConfigSection();
    star.ALLOW_CREDENTIALS = true;
    expect(corsOptions(star)).toMatchObject({ origin: '*', credentials: false });
    expect(star.validate()).toEqual([expect.stringContaining('cors_wildcard_origin_with_credentials')]);

    const expression = new CorsConfigSection();
    expression.ALLOW_CREDENTIALS = true;
    expression.ALLOW_ORIGINS = [];
    expression.ALLOW_ORIGIN_REGEX = '.*';
    expect(corsOptions(expression).origin).toEqual([]);
    expect(expression.validate()).toHaveLength(1);
  });

  it('strips slashes and anchors the origin expression', () => {
    const cors = new CorsConfigSection();
    cors.ALLOW_ORIGINS = ['https://example.com/'];
    cors.ALLOW_ORIGIN_REGEX = 'https://.*\\.example\\.com';
    expect(corsOptions(cors).origin).toEqual(['https://example.com', /^(?:https:\/\/.*\.example\.com)$/u]);
  });
});

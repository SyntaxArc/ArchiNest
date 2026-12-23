import type { CorsOptions } from '@nestjs/common';
import type { CorsConfigSection } from '../../configs/sections/http-server.section.js';

const ALL_METHODS = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'];
const SAFELISTED_HEADERS = ['Accept', 'Accept-Language', 'Content-Language', 'Content-Type'];

function listedOrigins(cors: CorsConfigSection): (string | RegExp)[] {
  const origins: (string | RegExp)[] = cors.ALLOW_ORIGINS.filter((origin) => origin !== '*').map((origin) =>
    origin.replace(/^\/+|\/+$/g, ''),
  );
  const expression = cors.originExpression;
  if (expression !== undefined && !(cors.ALLOW_CREDENTIALS && cors.matchesAnyOrigin)) origins.push(expression);
  return origins;
}

export function corsOptions(cors: CorsConfigSection): CorsOptions {
  const wildcard = cors.ALLOW_ORIGINS.includes('*');
  const options: CorsOptions = {
    origin: wildcard ? '*' : listedOrigins(cors),
    credentials: cors.ALLOW_CREDENTIALS && !wildcard,
    methods: cors.ALLOW_METHODS.includes('*') ? ALL_METHODS : cors.ALLOW_METHODS,
    exposedHeaders: cors.EXPOSE_HEADERS,
    maxAge: cors.MAX_AGE,
  };
  if (!cors.ALLOW_HEADERS.includes('*')) options.allowedHeaders = [...new Set([...SAFELISTED_HEADERS, ...cors.ALLOW_HEADERS])];
  return options;
}

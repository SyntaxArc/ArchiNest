import type { CorsOptions } from '@nestjs/common';
import type { CorsConfigSection } from '../../configs/sections/http-server.section.js';

const ALL_METHODS = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'];
const SAFELISTED_HEADERS = ['Accept', 'Accept-Language', 'Content-Language', 'Content-Type'];

function originPolicy(cors: CorsConfigSection): CorsOptions['origin'] {
  if (cors.ALLOW_ORIGINS.includes('*')) return cors.ALLOW_CREDENTIALS ? true : '*';
  const origins: (string | RegExp)[] = cors.ALLOW_ORIGINS.map((origin) => origin.replace(/^\/+|\/+$/g, ''));
  if (cors.ALLOW_ORIGIN_REGEX !== '') origins.push(new RegExp(`^(?:${cors.ALLOW_ORIGIN_REGEX})$`, 'u'));
  return origins;
}

export function corsOptions(cors: CorsConfigSection): CorsOptions {
  const options: CorsOptions = {
    origin: originPolicy(cors),
    credentials: cors.ALLOW_CREDENTIALS,
    methods: cors.ALLOW_METHODS.includes('*') ? ALL_METHODS : cors.ALLOW_METHODS,
    exposedHeaders: cors.EXPOSE_HEADERS,
    maxAge: cors.MAX_AGE,
  };
  if (!cors.ALLOW_HEADERS.includes('*')) options.allowedHeaders = [...new Set([...SAFELISTED_HEADERS, ...cors.ALLOW_HEADERS])];
  return options;
}

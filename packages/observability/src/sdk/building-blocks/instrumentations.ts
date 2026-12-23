import { createRequire } from 'node:module';
import type { IncomingMessage } from 'node:http';
import type { Instrumentation } from '@opentelemetry/instrumentation';
import { AwsInstrumentation } from '@opentelemetry/instrumentation-aws-sdk';
import { CassandraDriverInstrumentation } from '@opentelemetry/instrumentation-cassandra-driver';
import { GrpcInstrumentation } from '@opentelemetry/instrumentation-grpc';
import { HttpInstrumentation } from '@opentelemetry/instrumentation-http';
import { IORedisInstrumentation } from '@opentelemetry/instrumentation-ioredis';
import { MySQL2Instrumentation } from '@opentelemetry/instrumentation-mysql2';
import { NestInstrumentation } from '@opentelemetry/instrumentation-nestjs-core';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { RedisInstrumentation } from '@opentelemetry/instrumentation-redis';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import type { OtelConfigSection } from '@archinest/core';
import { KafkaInstrumentation } from './kafka.instrumentation.js';

const require = createRequire(import.meta.url);

export function compileExcludedUrls(patterns: readonly string[]): RegExp[] {
  return patterns.filter((pattern) => pattern !== '').map((pattern) => new RegExp(pattern));
}

export function isExcludedUrl(url: string | undefined, patterns: readonly RegExp[]): boolean {
  if (url === undefined) return false;
  const path = url.split('?')[0] ?? url;
  return patterns.some((pattern) => pattern.test(path));
}

function loadOptional<T>(specifier: string, pick: (module: Record<string, unknown>) => T | undefined): T | undefined {
  try {
    return pick(require(specifier) as Record<string, unknown>);
  } catch {
    return undefined;
  }
}

export interface InstrumentationReport {
  enabled: string[];
  unavailable: string[];
}

export function createInstrumentations(config: OtelConfigSection): {
  instrumentations: Instrumentation[];
  report: InstrumentationReport;
} {
  const excluded = compileExcludedUrls(config.EXCLUDED_URLS);
  const requested = new Set(config.INSTRUMENTATIONS);
  const instrumentations: Instrumentation[] = [];
  const report: InstrumentationReport = { enabled: [], unavailable: [] };
  const add = (name: string, instrumentation: Instrumentation | undefined): void => {
    if (instrumentation === undefined) {
      report.unavailable.push(name);
      return;
    }
    instrumentations.push(instrumentation);
    report.enabled.push(name);
  };
  if (requested.has('http')) {
    add(
      'http',
      new HttpInstrumentation({
        ignoreIncomingRequestHook: (request: IncomingMessage) => isExcludedUrl(request.url, excluded),
      }),
    );
  }
  if (requested.has('grpc')) add('grpc', new GrpcInstrumentation());
  if (requested.has('nestjs')) add('nestjs', new NestInstrumentation());
  if (requested.has('pg')) add('pg', new PgInstrumentation());
  if (requested.has('mysql2')) add('mysql2', new MySQL2Instrumentation());
  if (requested.has('ioredis')) add('ioredis', new IORedisInstrumentation({ requireParentSpan: false }));
  if (requested.has('redis')) add('redis', new RedisInstrumentation());
  if (requested.has('undici')) add('undici', new UndiciInstrumentation());
  if (requested.has('aws-sdk')) add('aws-sdk', new AwsInstrumentation());
  if (requested.has('cassandra-driver')) add('cassandra-driver', new CassandraDriverInstrumentation());
  if (requested.has('kafka')) add('kafka', new KafkaInstrumentation());
  if (requested.has('typeorm')) {
    add(
      'typeorm',
      loadOptional('@opentelemetry/instrumentation-typeorm', (module) => {
        const Ctor = module['TypeormInstrumentation'] as (new () => Instrumentation) | undefined;
        return Ctor === undefined ? undefined : new Ctor();
      }),
    );
  }
  if (requested.has('prisma')) {
    add(
      'prisma',
      loadOptional('@prisma/instrumentation', (module) => {
        const Ctor = module['PrismaInstrumentation'] as (new () => Instrumentation) | undefined;
        return Ctor === undefined ? undefined : new Ctor();
      }),
    );
  }
  return { instrumentations, report };
}

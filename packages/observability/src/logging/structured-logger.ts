import { createRequire } from 'node:module';
import type { LoggerService } from '@nestjs/common';
import { SeverityNumber, logs, trace } from '@opentelemetry/api';
import type { AnyValue, Logger as OtelLogger } from '@opentelemetry/api';
import pino from 'pino';
import type { DestinationStream, Logger as PinoInstance } from 'pino';
import { LogLevel } from '@archinest/core';
import { currentRequestContext } from '../context/request-context.js';
import { redactSensitive } from '../redaction/redact.js';
import type { RedactionOptions } from '../redaction/redact.js';
import { parseLogCall } from './log-call.js';
import type { NestLogLevel } from './log-call.js';

export interface StructuredLoggerOptions {
  level?: LogLevel;
  json?: boolean;
  redact?: RedactionOptions;
  base?: Record<string, unknown>;
  destination?: DestinationStream;
  otel?: { enabled: boolean; level?: LogLevel };
}

interface LevelSpec {
  pino: 'trace' | 'debug' | 'info' | 'warn' | 'error' | 'fatal';
  severity: number;
  severityText: string;
  rank: number;
}

const LEVELS: Record<NestLogLevel, LevelSpec> = {
  verbose: { pino: 'trace', severity: SeverityNumber.TRACE, severityText: 'TRACE', rank: 10 },
  debug: { pino: 'debug', severity: SeverityNumber.DEBUG, severityText: 'DEBUG', rank: 20 },
  log: { pino: 'info', severity: SeverityNumber.INFO, severityText: 'INFO', rank: 30 },
  warn: { pino: 'warn', severity: SeverityNumber.WARN, severityText: 'WARN', rank: 40 },
  error: { pino: 'error', severity: SeverityNumber.ERROR, severityText: 'ERROR', rank: 50 },
  fatal: { pino: 'fatal', severity: SeverityNumber.FATAL, severityText: 'FATAL', rank: 60 },
};

const NEST_LEVELS = Object.keys(LEVELS) as NestLogLevel[];

const CONFIG_TO_NEST: Record<LogLevel, NestLogLevel> = {
  [LogLevel.Trace]: 'verbose',
  [LogLevel.Debug]: 'debug',
  [LogLevel.Info]: 'log',
  [LogLevel.Warn]: 'warn',
  [LogLevel.Error]: 'error',
  [LogLevel.Fatal]: 'fatal',
};

const require = createRequire(import.meta.url);

function levelsFrom(threshold: LogLevel): Set<NestLogLevel> {
  const minimum = LEVELS[CONFIG_TO_NEST[threshold]].rank;
  return new Set(NEST_LEVELS.filter((level) => LEVELS[level].rank >= minimum));
}

function consoleDestination(): DestinationStream {
  return pino.multistream(
    [
      { level: 'trace', stream: pino.destination(process.stdout.fd) },
      { level: 'warn', stream: pino.destination(process.stderr.fd) },
    ],
    { dedupe: true },
  );
}

function prettyDestination(): DestinationStream | undefined {
  try {
    const build = require('pino-pretty') as (options: Record<string, unknown>) => DestinationStream;
    return build({ messageKey: 'message', sync: true, colorize: true });
  } catch {
    return undefined;
  }
}

interface SharedState {
  enabled: Set<NestLogLevel>;
  otelLevel: number;
  otelEnabled: boolean;
  otelLogger: OtelLogger | undefined;
  redact: RedactionOptions;
}

export class StructuredLogger implements LoggerService {
  private constructor(
    private readonly instance: PinoInstance,
    private readonly shared: SharedState,
    private readonly bindings: Record<string, unknown>,
  ) {}

  static create(options: StructuredLoggerOptions = {}): StructuredLogger {
    const destination = options.destination ?? (options.json === false ? prettyDestination() : undefined) ?? consoleDestination();
    const instance = pino(
      {
        level: 'trace',
        messageKey: 'message',
        timestamp: pino.stdTimeFunctions.isoTime,
        base: options.base ?? {},
        formatters: { level: (label) => ({ level: label }) },
        serializers: { err: (value: unknown) => value },
        mixin: () => {
          const fields: Record<string, unknown> = { ...currentRequestContext() };
          const span = trace.getActiveSpan();
          if (span !== undefined) {
            const spanContext = span.spanContext();
            fields['trace_id'] = spanContext.traceId;
            fields['span_id'] = spanContext.spanId;
            fields['trace_flags'] = `0${spanContext.traceFlags.toString(16)}`.slice(-2);
          }
          return fields;
        },
      },
      destination,
    );
    const otel = options.otel;
    const shared: SharedState = {
      enabled: levelsFrom(options.level ?? LogLevel.Info),
      otelLevel: LEVELS[CONFIG_TO_NEST[otel?.level ?? LogLevel.Info]].rank,
      otelEnabled: otel?.enabled === true,
      otelLogger: undefined,
      redact: options.redact ?? {},
    };
    return new StructuredLogger(instance, shared, {});
  }

  log(message: unknown, ...optionalParams: unknown[]): void {
    this.write('log', message, optionalParams);
  }

  error(message: unknown, ...optionalParams: unknown[]): void {
    this.write('error', message, optionalParams);
  }

  warn(message: unknown, ...optionalParams: unknown[]): void {
    this.write('warn', message, optionalParams);
  }

  debug(message: unknown, ...optionalParams: unknown[]): void {
    this.write('debug', message, optionalParams);
  }

  verbose(message: unknown, ...optionalParams: unknown[]): void {
    this.write('verbose', message, optionalParams);
  }

  fatal(message: unknown, ...optionalParams: unknown[]): void {
    this.write('fatal', message, optionalParams);
  }

  setLogLevels(levels: NestLogLevel[]): void {
    this.shared.enabled = new Set(levels);
  }

  isLevelEnabled(level: NestLogLevel): boolean {
    return this.shared.enabled.has(level);
  }

  child(bindings: Record<string, unknown>): StructuredLogger {
    const safe = redactSensitive(bindings, this.shared.redact);
    return new StructuredLogger(this.instance.child(safe), this.shared, { ...this.bindings, ...safe });
  }

  flush(): void {
    this.instance.flush();
  }

  private write(level: NestLogLevel, message: unknown, params: readonly unknown[]): void {
    const spec = LEVELS[level];
    const toStdout = this.shared.enabled.has(level);
    const toOtel = this.shared.otelEnabled && spec.rank >= this.shared.otelLevel;
    if (!toStdout && !toOtel) return;
    const parsed = parseLogCall(level, message, params);
    const attributes = redactSensitive(parsed.attributes, this.shared.redact);
    const fields: Record<string, unknown> = { ...attributes };
    if (parsed.context !== undefined) fields['context'] = parsed.context;
    if (parsed.error !== undefined) fields['err'] = redactSensitive(parsed.error, this.shared.redact);
    if (toStdout) this.instance[spec.pino](fields, parsed.message);
    if (toOtel) this.emitOtel(spec, parsed.message, fields);
  }

  private emitOtel(spec: LevelSpec, message: string, fields: Record<string, unknown>): void {
    this.shared.otelLogger ??= logs.getLogger('@archinest/observability');
    const { err, ...rest } = fields;
    const attributes: Record<string, unknown> = { ...this.bindings, ...currentRequestContext(), ...rest };
    if (err !== undefined && typeof err === 'object' && err !== null) {
      const details = err as Record<string, unknown>;
      attributes['exception.type'] = details['type'];
      attributes['exception.message'] = details['message'];
      if (details['stack'] !== undefined) attributes['exception.stacktrace'] = details['stack'];
    }
    this.shared.otelLogger.emit({
      severityNumber: spec.severity,
      severityText: spec.severityText,
      body: message,
      attributes: attributes as Record<string, AnyValue>,
    });
  }
}

export function createStructuredLogger(options: StructuredLoggerOptions = {}): StructuredLogger {
  return StructuredLogger.create(options);
}

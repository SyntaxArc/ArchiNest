import { Logger } from '@nestjs/common';
import { Runtime, type RuntimeOptions } from '@temporalio/worker';
import { ConfigurationError } from '@archinest/core';
import type { OtelConfigSection, TemporalConfigSection } from '@archinest/core';

export interface TemporalRuntimeSettings {
  metricsEnabled?: boolean;
  otlpEndpoint?: string;
  headers?: Record<string, string>;
  useHttp?: boolean;
  prometheusBindAddress?: string;
  globalTags?: Record<string, string>;
  coreLogLevel?: '' | 'ERROR' | 'WARN' | 'INFO' | 'DEBUG' | 'TRACE';
}

export class TemporalRuntimeManager {
  private static instance: TemporalRuntimeManager | undefined;
  private readonly logger = new Logger('TemporalRuntime');
  private runtime: Runtime | undefined;
  private settings: Record<string, unknown> = {};
  private options: RuntimeOptions | undefined;

  static shared(): TemporalRuntimeManager {
    TemporalRuntimeManager.instance ??= new TemporalRuntimeManager();
    return TemporalRuntimeManager.instance;
  }

  constructor(
    private readonly install: (options: RuntimeOptions) => Runtime = (options) => Runtime.install(options),
    private readonly isAlive: (runtime: Runtime) => boolean = installed,
    private readonly forget: (options: RuntimeOptions) => void = forgetDefaults,
  ) {}

  getRuntime(settings: TemporalRuntimeSettings = {}): Runtime | undefined {
    const coreLogLevel = settings.coreLogLevel ?? '';
    this.dropStopped();
    if (settings.metricsEnabled !== true && coreLogLevel === '') {
      if (this.settings['metricsEnabled'] === true) {
        this.logger.warn('Temporal Runtime already exports SDK metrics for this process; turning metrics off here has no effect');
      }
      return undefined;
    }
    if (this.runtime !== undefined) {
      const current = settings as Record<string, unknown>;
      const changed = [...new Set([...Object.keys(current), ...Object.keys(this.settings)])]
        .filter((key) => JSON.stringify(current[key]) !== JSON.stringify(this.settings[key]))
        .sort();
      if (changed.length > 0) this.logger.warn(`Temporal Runtime already exists; ignoring different settings: ${changed.join(', ')}`);
      return this.runtime;
    }
    try {
      this.options = runtimeOptions(settings);
      this.runtime = this.install(this.options);
    } catch (error) {
      throw new ConfigurationError(
        { operation: 'temporal_runtime', reason: 'cannot build the Temporal Runtime telemetry' },
        { cause: error },
      );
    }
    this.settings = { ...settings };
    return this.runtime;
  }

  resetRuntime(): void {
    this.logger.warn('Resetting Temporal Runtime reference (resources remain until process exit)');
    this.runtime = undefined;
    this.settings = {};
  }

  private dropStopped(): void {
    if (this.runtime === undefined || this.isAlive(this.runtime)) return;
    if (this.options !== undefined) this.forget(this.options);
    this.runtime = undefined;
    this.settings = {};
  }
}

function forgetDefaults(options: RuntimeOptions): void {
  if (Reflect.get(Runtime, 'defaultOptions') === options) Reflect.set(Runtime, 'defaultOptions', {});
}

function installed(runtime: Runtime): boolean {
  return !(runtime instanceof Runtime) || Reflect.get(Runtime, '_instance') === runtime;
}

export function runtimeOptions(settings: TemporalRuntimeSettings): RuntimeOptions {
  const telemetry: NonNullable<RuntimeOptions['telemetryOptions']> = {};
  if (settings.metricsEnabled === true) {
    const endpoint = settings.otlpEndpoint ?? 'http://localhost:4317';
    telemetry.metrics = {
      ...(settings.prometheusBindAddress === undefined
        ? { otel: { url: endpoint, headers: settings.headers ?? {}, http: settings.useHttp ?? false } }
        : { prometheus: { bindAddress: settings.prometheusBindAddress } }),
      ...(settings.globalTags === undefined ? {} : { globalTags: settings.globalTags }),
    };
  }
  const level = settings.coreLogLevel;
  if (level !== undefined && level !== '') telemetry.logging = { filter: { core: level, other: level } };
  return { telemetryOptions: telemetry };
}

export function metricsSettings(config: TemporalConfigSection, otel: OtelConfigSection | undefined): TemporalRuntimeSettings {
  const settings: TemporalRuntimeSettings = {};
  if (config.SDK_CORE_LOG_LEVEL !== '') settings.coreLogLevel = config.SDK_CORE_LOG_LEVEL;
  if (!config.ENABLE_METRICS || otel === undefined || !otel.IS_ENABLED || !otel.METRICS_ENABLED) return settings;
  settings.metricsEnabled = true;
  settings.globalTags = { ...config.METRICS_GLOBAL_TAGS };
  if (otel.METRICS_EXPORTER === 'pull') {
    settings.prometheusBindAddress = `${otel.METRICS_PULL_HOST}:${config.METRICS_PULL_PORT}`;
    return settings;
  }
  const useHttp = otel.PROTOCOL === 'http/protobuf';
  const base = otel.METRICS_ENDPOINT || otel.OTLP_ENDPOINT;
  settings.useHttp = useHttp;
  settings.otlpEndpoint = useHttp && otel.METRICS_ENDPOINT === '' ? `${base.replace(/\/+$/, '')}/v1/metrics` : base;
  settings.headers = Object.fromEntries(
    otel.OTLP_HEADERS.map((pair) => {
      const separator = pair.indexOf('=');
      return [pair.slice(0, separator).trim(), pair.slice(separator + 1).trim()];
    }),
  );
  return settings;
}

export function installMetricsRuntime(config: TemporalConfigSection, otel: OtelConfigSection | undefined): void {
  TemporalRuntimeManager.shared().getRuntime(metricsSettings(config, otel));
}

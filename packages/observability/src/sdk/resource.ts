import {
  detectResources,
  envDetector,
  hostDetector,
  osDetector,
  processDetector,
  resourceFromAttributes,
  serviceInstanceIdDetector,
} from '@opentelemetry/resources';
import type { Resource, ResourceDetector } from '@opentelemetry/resources';
import { ATTR_SERVICE_NAME, ATTR_SERVICE_VERSION } from '@opentelemetry/semantic-conventions';
import type { AppConfigSection } from '@archinest/core';
import type { ObservabilityConfigSection } from '../configs/observability.section.js';
import { parsePairs } from './otlp-targets.js';

const DETECTORS: Record<string, ResourceDetector> = {
  service_instance: serviceInstanceIdDetector,
  host: hostDetector,
  os: osDetector,
  process: processDetector,
  env: envDetector,
};

export interface ResolvedService {
  name: string;
  version: string | undefined;
  environment: string | undefined;
}

export function resolveService(config: ObservabilityConfigSection, app?: AppConfigSection): ResolvedService {
  const pick = (own: string, fallback: string | undefined): string | undefined =>
    own !== '' ? own : fallback !== undefined && fallback !== '' ? fallback : undefined;
  return {
    name: pick(config.SERVICE_NAME, app?.NAME) ?? 'unknown_service',
    version: pick(config.SERVICE_VERSION, app?.VERSION),
    environment: pick(config.ENVIRONMENT, app?.ENVIRONMENT),
  };
}

export function createResource(config: ObservabilityConfigSection, app?: AppConfigSection): Resource {
  const service = resolveService(config, app);
  const explicit: Record<string, string> = {
    [ATTR_SERVICE_NAME]: service.name,
    ...(service.version === undefined ? {} : { [ATTR_SERVICE_VERSION]: service.version }),
    ...(service.environment === undefined ? {} : { 'deployment.environment.name': service.environment }),
    ...parsePairs(config.RESOURCE_ATTRIBUTES),
  };
  if (config.SERVICE_INSTANCE_ID !== '') explicit['service.instance.id'] = config.SERVICE_INSTANCE_ID;
  const detectors = config.RESOURCE_DETECTORS.flatMap((name) => {
    const detector = DETECTORS[name];
    return detector === undefined ? [] : [detector];
  });
  const detected = detectResources({ detectors });
  return detected.merge(resourceFromAttributes(explicit));
}

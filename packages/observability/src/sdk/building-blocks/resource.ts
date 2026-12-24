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
import type { OtelConfigSection } from '@archinest/core';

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

export function resolveService(config: OtelConfigSection): ResolvedService {
  const pick = (value: string): string | undefined => (value === '' ? undefined : value);
  return {
    name: pick(config.SERVICE_NAME) ?? 'unknown_service',
    version: pick(config.SERVICE_VERSION),
    environment: pick(config.ENVIRONMENT),
  };
}

export function createResource(config: OtelConfigSection): Resource {
  const service = resolveService(config);
  const explicit: Record<string, string> = {
    [ATTR_SERVICE_NAME]: service.name,
    ...(service.version === undefined ? {} : { [ATTR_SERVICE_VERSION]: service.version }),
    ...(service.environment === undefined ? {} : { 'deployment.environment.name': service.environment }),
    ...config.RESOURCE_ATTRIBUTES,
  };
  if (config.SERVICE_INSTANCE_ID !== '') explicit['service.instance.id'] = config.SERVICE_INSTANCE_ID;
  const detectors = config.RESOURCE_DETECTORS.flatMap((name) => {
    const detector = DETECTORS[name];
    return detector === undefined ? [] : [detector];
  });
  const detected = detectResources({ detectors });
  return detected.merge(resourceFromAttributes(explicit));
}

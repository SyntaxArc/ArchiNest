import {
  defaultResource,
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
};

const UNKNOWN_SERVICE = 'unknown_service';

export interface ResolvedService {
  name: string;
  version: string | undefined;
  environment: string | undefined;
}

export function resolveService(config: OtelConfigSection): ResolvedService {
  const pick = (value: string): string | undefined => (value === '' ? undefined : value);
  return {
    name: pick(config.SERVICE_NAME) ?? UNKNOWN_SERVICE,
    version: pick(config.SERVICE_VERSION),
    environment: pick(config.ENVIRONMENT),
  };
}

function sdkAttributes(): Record<string, string> {
  const attributes = Object.entries(defaultResource().attributes);
  return Object.fromEntries(attributes.filter(([key]) => key.startsWith('telemetry.sdk.'))) as Record<string, string>;
}

function settings(config: OtelConfigSection): Record<string, string> {
  const explicit: Record<string, string> = { ...config.RESOURCE_ATTRIBUTES };
  if (config.SERVICE_NAME !== '') explicit[ATTR_SERVICE_NAME] = config.SERVICE_NAME;
  if (config.SERVICE_VERSION !== '') explicit[ATTR_SERVICE_VERSION] = config.SERVICE_VERSION;
  if (config.SERVICE_INSTANCE_ID !== '') explicit['service.instance.id'] = config.SERVICE_INSTANCE_ID;
  if (config.ENVIRONMENT !== '') explicit['deployment.environment.name'] = config.ENVIRONMENT;
  return explicit;
}

export function createResource(config: OtelConfigSection): Resource {
  const detectors = [...new Set(config.RESOURCE_DETECTORS)].flatMap((name) => {
    const detector = DETECTORS[name];
    return detector === undefined ? [] : [detector];
  });
  return resourceFromAttributes({ [ATTR_SERVICE_NAME]: UNKNOWN_SERVICE })
    .merge(detectResources({ detectors }))
    .merge(resourceFromAttributes(sdkAttributes()))
    .merge(detectResources({ detectors: [envDetector] }))
    .merge(resourceFromAttributes(settings(config)));
}

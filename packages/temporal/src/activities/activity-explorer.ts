import { DiscoveryService, MetadataScanner } from '@nestjs/core';
import { InvalidArgumentError } from '@archinest/core';
import type { ActivityFunction, NamedActivity } from '../ports/worker.port.js';
import { ACTIVITY_METADATA } from './activity.decorator.js';
import type { ActivityDecoratorOptions } from './activity.decorator.js';

function invalid(reason: string): InvalidArgumentError {
  return new InvalidArgumentError({ argument: 'activity' }, { message: reason });
}

type Provider = ReturnType<DiscoveryService['getProviders']>[number];

interface Found {
  name: string;
  run: ActivityFunction;
}

function metadata(target: unknown): ActivityDecoratorOptions | undefined {
  return typeof target === 'function' ? (Reflect.getMetadata(ACTIVITY_METADATA, target) as ActivityDecoratorOptions | undefined) : undefined;
}

function isNamedActivity(value: object): value is NamedActivity {
  return 'activityName' in value && 'asActivity' in value && typeof value.asActivity === 'function';
}

export class ActivityExplorer {
  private readonly scanner = new MetadataScanner();

  constructor(private readonly discovery: DiscoveryService) {}

  activities(): Record<string, ActivityFunction> {
    const activities = new Map<string, ActivityFunction>();
    const instances = new Set<unknown>();
    for (const provider of this.discovery.getProviders()) {
      const instance = provider.instance as unknown;
      if (typeof instance !== 'object' || instance === null || instances.has(instance)) continue;
      instances.add(instance);
      for (const { name, run } of this.activitiesOf(provider, instance)) {
        if (activities.has(name)) throw invalid(`two activities are named "${name}"`);
        activities.set(name, run);
      }
    }
    return Object.fromEntries(activities);
  }

  private activitiesOf(provider: Provider, instance: object): Found[] {
    const prototype = Object.getPrototypeOf(instance) as object | null;
    if (prototype === null) return [];
    const found = [...this.ofClass(instance), ...this.ofMethods(instance, prototype)];
    if (found.length > 0 && !provider.isDependencyTreeStatic()) {
      throw invalid(`${String(provider.name)} holds activities and must be a singleton provider`);
    }
    return found;
  }

  private ofClass(instance: object): Found[] {
    const options = metadata(instance.constructor);
    if (options === undefined) return [];
    if (!isNamedActivity(instance)) {
      throw invalid(`${instance.constructor.name} is marked with @Activity() and is not a BaseActivity, mark its methods instead`);
    }
    return [{ name: options.name ?? instance.activityName, run: instance.asActivity() }];
  }

  private ofMethods(instance: object, prototype: object): Found[] {
    return this.scanner.getAllMethodNames(prototype).flatMap((method) => {
      const run = (instance as Record<string, unknown>)[method];
      const options = metadata(run);
      if (options === undefined) return [];
      return [{ name: options.name ?? method, run: (run as ActivityFunction).bind(instance) as ActivityFunction }];
    });
  }
}

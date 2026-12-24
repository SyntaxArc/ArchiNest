import 'reflect-metadata';

export const ACTIVITY_METADATA = Symbol('ARCHINEST_TEMPORAL_ACTIVITY');

export interface ActivityDecoratorOptions {
  name?: string;
}

export function Activity(options: ActivityDecoratorOptions = {}): ClassDecorator & MethodDecorator {
  return (target: object, _propertyKey?: string | symbol, descriptor?: PropertyDescriptor): void => {
    Reflect.defineMetadata(ACTIVITY_METADATA, options, (descriptor?.value ?? target) as object);
  };
}

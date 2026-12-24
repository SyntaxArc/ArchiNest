import { defineQuery, defineSignal, defineUpdate, setHandler } from '@temporalio/workflow';

export const WORKFLOW_NAME: unique symbol = Symbol.for('archinest.temporal.workflow');

export interface WorkflowDecoratorOptions {
  name?: string;
}

export type WorkflowClass = new () => object;

export type MemberDecorator = <F extends (...args: never[]) => unknown>(
  target: object,
  propertyKey?: unknown,
  descriptor?: TypedPropertyDescriptor<F>,
) => void;

type HandlerKind = 'run' | 'signal' | 'query' | 'update';

interface Mark {
  kind: HandlerKind;
  name: string | undefined;
}

interface Handler {
  kind: HandlerKind;
  name: string;
  method: string;
}

type Method = (...args: unknown[]) => unknown;

const marks = new WeakMap<object, Mark>();

function mark(kind: HandlerKind, name?: string): MemberDecorator {
  return (target, _propertyKey, descriptor) => {
    marks.set(descriptor?.value ?? target, { kind, name });
  };
}

export function WorkflowRun(): MemberDecorator {
  return mark('run');
}

export function WorkflowSignal(name?: string): MemberDecorator {
  return mark('signal', name);
}

export function WorkflowQuery(name?: string): MemberDecorator {
  return mark('query', name);
}

export function WorkflowUpdate(name?: string): MemberDecorator {
  return mark('update', name);
}

function handlersOf(target: WorkflowClass): Handler[] {
  const handlers = new Map<string, Handler>();
  const seen = new Set<string>();
  for (let prototype = target.prototype as object; prototype !== Object.prototype; prototype = Object.getPrototypeOf(prototype) as object) {
    for (const method of Object.getOwnPropertyNames(prototype)) {
      const value = Object.getOwnPropertyDescriptor(prototype, method)?.value as unknown;
      const found = typeof value === 'function' ? marks.get(value) : undefined;
      if (found === undefined || seen.has(method)) continue;
      seen.add(method);
      const name = found.name ?? method;
      const key = found.kind === 'run' ? 'run' : `${found.kind}:${name}`;
      if (handlers.has(key)) throw new TypeError(`${target.name} declares more than one handler for ${key}`);
      handlers.set(key, { kind: found.kind, name, method });
    }
  }
  return [...handlers.values()];
}

function register(handler: Handler, call: Method): void {
  if (handler.kind === 'signal') setHandler(defineSignal<unknown[]>(handler.name), call as (...args: unknown[]) => void);
  if (handler.kind === 'query') setHandler(defineQuery<unknown, unknown[]>(handler.name), call);
  if (handler.kind === 'update') setHandler(defineUpdate<unknown, unknown[]>(handler.name), call);
}

function execute(target: WorkflowClass, handlers: readonly Handler[], run: Handler, args: unknown[]): unknown {
  const instance = new target() as Record<string, Method>;
  const bound = (handler: Handler): Method => (instance[handler.method] as Method).bind(instance);
  for (const handler of handlers) register(handler, bound(handler));
  return bound(run)(...args);
}

export function Workflow(options: WorkflowDecoratorOptions = {}): <T extends WorkflowClass>(target: T, context?: unknown) => T {
  return <T extends WorkflowClass>(target: T): T => {
    const handlers = handlersOf(target);
    const run = handlers.find((handler) => handler.kind === 'run');
    if (run === undefined) throw new TypeError(`${target.name} needs a method marked with @WorkflowRun()`);
    const name = options.name ?? target.name;
    return new Proxy(target, {
      apply: (_target, _self, args: unknown[]) => execute(target, handlers, run, args),
      get: (proxied, key, receiver) => {
        if (key === 'name' || key === WORKFLOW_NAME) return name;
        return Reflect.get(proxied, key, receiver) as unknown;
      },
    });
  };
}

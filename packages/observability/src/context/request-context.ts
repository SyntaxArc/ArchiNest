import { Injectable } from '@nestjs/common';
import { CLS_ID, ClsService, ClsServiceManager } from 'nestjs-cls';

export const ACTOR_KEY = 'archinest.actor';
export const ATTRIBUTES_KEY = 'archinest.attributes';

export interface RequestActor {
  id: string;
  type?: string;
  roles?: readonly string[];
  [attribute: string]: unknown;
}

export interface RequestContextSnapshot {
  request_id?: string;
  actor_id?: string;
  actor_type?: string;
  [attribute: string]: unknown;
}

export function snapshotRequestContext(cls: ClsService): RequestContextSnapshot {
  if (!cls.isActive()) return {};
  const snapshot: RequestContextSnapshot = {};
  const requestId = cls.getId() as string | undefined;
  if (requestId !== undefined) snapshot.request_id = requestId;
  const actor = cls.get<RequestActor | undefined>(ACTOR_KEY);
  if (actor !== undefined) {
    snapshot.actor_id = actor.id;
    if (actor.type !== undefined) snapshot.actor_type = actor.type;
  }
  const attributes = cls.get<Record<string, unknown> | undefined>(ATTRIBUTES_KEY);
  if (attributes !== undefined) Object.assign(snapshot, attributes);
  return snapshot;
}

export function currentRequestContext(): RequestContextSnapshot {
  return snapshotRequestContext(ClsServiceManager.getClsService());
}

@Injectable()
export class RequestContext {
  constructor(private readonly cls: ClsService) {}

  get isActive(): boolean {
    return this.cls.isActive();
  }

  get requestId(): string | undefined {
    return this.cls.isActive() ? (this.cls.getId() as string | undefined) : undefined;
  }

  get actor(): RequestActor | undefined {
    return this.cls.isActive() ? this.cls.get<RequestActor | undefined>(ACTOR_KEY) : undefined;
  }

  setActor(actor: RequestActor): void {
    this.requireActive('setActor');
    this.cls.set(ACTOR_KEY, actor);
  }

  setAttribute(key: string, value: unknown): void {
    this.requireActive('setAttribute');
    const attributes = this.cls.get<Record<string, unknown> | undefined>(ATTRIBUTES_KEY) ?? {};
    this.cls.set(ATTRIBUTES_KEY, { ...attributes, [key]: value });
  }

  snapshot(): RequestContextSnapshot {
    return snapshotRequestContext(this.cls);
  }

  run<T>(callback: () => T, seed: { requestId?: string; actor?: RequestActor } = {}): T {
    const execute = (): T => {
      if (seed.requestId !== undefined) this.cls.setIfUndefined(CLS_ID, seed.requestId);
      if (seed.actor !== undefined) this.cls.set(ACTOR_KEY, seed.actor);
      return callback();
    };
    return this.cls.isActive() ? execute() : this.cls.run(execute);
  }

  private requireActive(operation: string): void {
    if (!this.cls.isActive()) {
      throw new Error(`RequestContext.${operation} needs an active request context; wrap the call in RequestContext.run`);
    }
  }
}

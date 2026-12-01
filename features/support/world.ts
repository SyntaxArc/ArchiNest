import { World, setWorldConstructor } from '@cucumber/cucumber';
import type { IWorldOptions } from '@cucumber/cucumber';

export type Cleanup = () => Promise<void> | void;

export class ScenarioContext extends World {
  private readonly storage = new Map<string, unknown>();
  private readonly cleanups: Cleanup[] = [];
  private readonly envKeys = new Set<string>();

  constructor(options: IWorldOptions) {
    super(options);
  }

  store(key: string, value: unknown): void {
    this.storage.set(key, value);
  }

  get<T>(key: string): T | undefined {
    return this.storage.get(key) as T | undefined;
  }

  require<T>(key: string): T {
    if (!this.storage.has(key)) throw new Error(`scenario state "${key}" has not been set by an earlier step`);
    return this.storage.get(key) as T;
  }

  has(key: string): boolean {
    return this.storage.has(key);
  }

  onCleanup(cleanup: Cleanup): void {
    this.cleanups.push(cleanup);
  }

  setEnv(key: string, value: string): void {
    this.envKeys.add(key);
    process.env[key] = value;
  }

  async cleanup(): Promise<void> {
    const failures: unknown[] = [];
    for (const cleanup of this.cleanups.splice(0).reverse()) {
      try {
        await cleanup();
      } catch (error) {
        failures.push(error);
      }
    }
    for (const key of this.envKeys) Reflect.deleteProperty(process.env, key);
    this.envKeys.clear();
    this.storage.clear();
    if (failures.length > 0) throw new AggregateError(failures, 'scenario cleanup failed');
  }
}

setWorldConstructor(ScenarioContext);

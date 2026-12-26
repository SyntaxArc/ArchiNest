import type { Mixin } from '../../internal/mixin.js';
import type { MockHost } from '../../mocks/mock-base.js';
import { replyError } from '../../mocks/mock-store.js';
import type { RedisValue, ScanOptions, ScanPage } from '../../ports/redis.types.js';
import type { SetsPort } from './sets.port.js';
import type { MemberExpireOptions, SetAddExpiryOptions, SetCardOptions, SetUnionCardOptions } from './sets.types.js';

function isMet(options: MemberExpireOptions, current: number, next: number): boolean {
  if (options.nx === true) return current === Number.POSITIVE_INFINITY;
  if (options.xx === true) return current !== Number.POSITIVE_INFINITY;
  if (options.gt === true) return next > current;
  return options.lt !== true || next < current;
}

export function SetsMockMixin<TBase extends MockHost>(Base: TBase): Mixin<TBase, SetsPort> {
  class SetsMockCommands extends Base implements SetsPort {
    async sadd(name: string, ...values: RedisValue[]): Promise<number> {
      if (values.length === 0) return 0;
      const set = this.store.obtain(name, 'set', 'SADD', () => new Set<string>());
      let added = 0;
      for (const value of values) {
        const member = String(value);
        if (!set.has(member)) {
          this.store.deadlinesOf(set).delete(member);
          set.add(member);
          added += 1;
        }
      }
      return added;
    }

    async srem(name: string, ...values: RedisValue[]): Promise<number> {
      const set = this.store.read(name, 'set', 'SREM');
      if (set === undefined) return 0;
      const removed = values.filter((value) => set.delete(String(value))).length;
      this.store.dropIfEmpty(name);
      return removed;
    }

    async scard(name: string): Promise<number> {
      return this.store.read(name, 'set', 'SCARD')?.size ?? 0;
    }

    async sismember(name: string, value: RedisValue): Promise<boolean> {
      return this.store.read(name, 'set', 'SISMEMBER')?.has(String(value)) ?? false;
    }

    async smembers(name: string): Promise<Set<string>> {
      return new Set(this.store.read(name, 'set', 'SMEMBERS') ?? []);
    }

    async spop(name: string): Promise<string | null>;
    async spop(name: string, count: number): Promise<string[]>;
    async spop(name: string, count?: number): Promise<string | string[] | null> {
      const set = this.store.read(name, 'set', 'SPOP');
      const members = set === undefined ? [] : [...set];
      const popped: string[] = [];
      const wanted = Math.min(count ?? 1, members.length);
      for (let taken = 0; taken < wanted; taken += 1) {
        const index = Math.floor(Math.random() * members.length);
        const [member] = members.splice(index, 1) as [string];
        set?.delete(member);
        popped.push(member);
      }
      this.store.dropIfEmpty(name);
      return count === undefined ? (popped[0] ?? null) : popped;
    }

    async sunion(...keys: string[]): Promise<Set<string>> {
      const union = new Set<string>();
      for (const key of keys) for (const member of this.store.read(key, 'set', 'SUNION') ?? []) union.add(member);
      return union;
    }

    async sscan(name: string, cursor = '0', options: ScanOptions = {}): Promise<ScanPage> {
      return this.store.page([...(this.store.read(name, 'set', 'SSCAN') ?? [])], cursor, options);
    }

    async *sscanIter(name: string, options: ScanOptions = {}): AsyncIterable<string> {
      let cursor = '0';
      do {
        const page = await this.sscan(name, cursor, options);
        yield* page.items;
        cursor = page.cursor;
      } while (cursor !== '0');
    }

    private deadlineFor(options: SetAddExpiryOptions): number | undefined {
      if (options.ex !== undefined) return this.store.now() + options.ex * 1000;
      if (options.px !== undefined) return this.store.now() + options.px;
      if (options.exat !== undefined) return options.exat * 1000;
      return options.pxat;
    }

    private checkSaddex(options: SetAddExpiryOptions): void {
      const given = [options.ex, options.px, options.exat, options.pxat].filter((value) => value !== undefined);
      if (given.length + (options.keepTtl === true ? 1 : 0) > 1) {
        throw replyError('SADDEX', 'ERR Only one of EX, PX, EXAT, PXAT or KEEPTTL arguments can be specified');
      }
      if (options.mnx === true && options.mxx === true) throw replyError('SADDEX', 'ERR syntax error');
      if (given.some((value) => value < 0)) throw replyError('SADDEX', 'ERR invalid expire time');
    }

    async saddex(name: string, members: RedisValue[], options: SetAddExpiryOptions = {}): Promise<boolean> {
      if (members.length === 0) return false;
      this.checkSaddex(options);
      const existing = this.store.read(name, 'set', 'SADDEX');
      const names = members.map(String);
      if (options.mnx === true && names.some((member) => existing?.has(member))) return false;
      if (options.mxx === true && !names.every((member) => existing?.has(member))) return false;
      const deadline = this.deadlineFor(options);
      if (deadline !== undefined && deadline <= this.store.now()) return (await this.srem(name, ...names)) > 0;
      const set = this.store.obtain(name, 'set', 'SADDEX', () => new Set<string>());
      const deadlines = this.store.deadlinesOf(set);
      let changed = false;
      for (const member of names) {
        const isNew = !set.has(member);
        const previous = isNew ? undefined : deadlines.get(member);
        const next = options.keepTtl === true ? previous : deadline;
        changed = changed || isNew || next !== previous;
        set.add(member);
        if (next === undefined) deadlines.delete(member);
        else deadlines.set(member, next);
      }
      return changed;
    }

    private expireAt(
      command: string,
      name: string,
      deadline: number,
      members: RedisValue[],
      options: MemberExpireOptions,
    ): number[] {
      const set = this.store.read(name, 'set', command);
      const flags = [options.nx, options.xx, options.gt, options.lt].filter((flag) => flag === true);
      if (flags.length > 1) throw replyError(command, 'ERR NX, XX, GT and LT are mutually exclusive');
      const codes = members.map((value) => {
        const member = String(value);
        if (set === undefined || !set.has(member)) return -2;
        const deadlines = this.store.deadlinesOf(set);
        if (!isMet(options, deadlines.get(member) ?? Number.POSITIVE_INFINITY, deadline)) return 0;
        if (deadline <= this.store.now()) {
          set.delete(member);
          return 2;
        }
        deadlines.set(member, deadline);
        return 1;
      });
      this.store.dropIfEmpty(name);
      return codes;
    }

    private relative(command: string, milliseconds: number): number {
      if (milliseconds < 0) throw replyError(command, 'ERR invalid expire time');
      return this.store.now() + milliseconds;
    }

    async sexpire(name: string, seconds: number, members: RedisValue[], options: MemberExpireOptions = {}): Promise<number[]> {
      return this.expireAt('SEXPIRE', name, this.relative('SEXPIRE', seconds * 1000), members, options);
    }

    async spexpire(
      name: string,
      milliseconds: number,
      members: RedisValue[],
      options: MemberExpireOptions = {},
    ): Promise<number[]> {
      return this.expireAt('SPEXPIRE', name, this.relative('SPEXPIRE', milliseconds), members, options);
    }

    async sexpireat(
      name: string,
      unixSeconds: number,
      members: RedisValue[],
      options: MemberExpireOptions = {},
    ): Promise<number[]> {
      return this.expireAt('SEXPIREAT', name, unixSeconds * 1000, members, options);
    }

    async spexpireat(
      name: string,
      unixMilliseconds: number,
      members: RedisValue[],
      options: MemberExpireOptions = {},
    ): Promise<number[]> {
      return this.expireAt('SPEXPIREAT', name, unixMilliseconds, members, options);
    }

    private deadlineCodes(
      command: string,
      name: string,
      members: RedisValue[],
      reply: (deadline: number) => number,
    ): number[] {
      const set = this.store.read(name, 'set', command);
      return members.map((value) => {
        const member = String(value);
        if (set === undefined || !set.has(member)) return -2;
        const deadline = this.store.deadlinesOf(set).get(member);
        return deadline === undefined ? -1 : reply(deadline);
      });
    }

    async sttl(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.deadlineCodes('STTL', name, members, (deadline) => Math.ceil((deadline - this.store.now()) / 1000));
    }

    async spttl(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.deadlineCodes('SPTTL', name, members, (deadline) => deadline - this.store.now());
    }

    async sexpiretime(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.deadlineCodes('SEXPIRETIME', name, members, (deadline) => Math.ceil(deadline / 1000));
    }

    async spexpiretime(name: string, ...members: RedisValue[]): Promise<number[]> {
      return this.deadlineCodes('SPEXPIRETIME', name, members, (deadline) => deadline);
    }

    async spersist(name: string, ...members: RedisValue[]): Promise<number[]> {
      const set = this.store.read(name, 'set', 'SPERSIST');
      return members.map((value) => {
        const member = String(value);
        if (set === undefined || !set.has(member)) return -2;
        return this.store.deadlinesOf(set).delete(member) ? 1 : -1;
      });
    }

    private limited(size: number, limit = 0): number {
      if (limit < 0) throw replyError('SCARD', "ERR LIMIT can't be negative");
      return limit === 0 ? size : Math.min(size, limit);
    }

    async sdiffcard(keys: string[], options: SetCardOptions = {}): Promise<number> {
      const [first, ...others] = keys.map((key) => this.store.read(key, 'set', 'SDIFFCARD'));
      const difference = [...(first ?? [])].filter((member) => !others.some((other) => other?.has(member)));
      return this.limited(difference.length, options.limit);
    }

    async sunioncard(keys: string[], options: SetUnionCardOptions = {}): Promise<number> {
      return this.limited((await this.sunion(...keys)).size, options.limit);
    }
  }
  return SetsMockCommands;
}

import { EventEmitter } from 'node:events';
import { Command } from 'ioredis';
import type { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';
import { ClientSideCache } from './client-cache.js';
import { ReplyCache } from './reply-cache.js';

class Subscriber extends EventEmitter {
  connect = async (): Promise<void> => undefined;
  client = async (): Promise<number> => 7;
  subscribe = async (): Promise<void> => undefined;
  disconnect = (): void => undefined;
}

class FakeClient extends EventEmitter {
  readonly sent: string[] = [];
  readonly subscriber = new Subscriber();
  value = 'first';

  duplicate(): Subscriber {
    return this.subscriber;
  }

  sendCommand(command: Command): Promise<unknown> {
    this.sent.push([command.name, ...command.args.map(String)].join(' '));
    return Promise.resolve(command.name === 'get' ? this.value : 'OK');
  }

  read(key: string): Promise<unknown> {
    return this.sendCommand(new Command('get', [key], { replyEncoding: 'utf8' }));
  }
}

function setup(predicate?: (command: string, keys: string[]) => boolean): FakeClient {
  const client = new FakeClient();
  new ClientSideCache(client as unknown as Redis, { ...(predicate && { cachePredicate: predicate }) }, () => undefined);
  return client;
}

const reads = (client: FakeClient): number => client.sent.filter((line) => line.startsWith('get')).length;

describe('ClientSideCache', () => {
  it('turns tracking on and serves a repeated read from memory', async () => {
    const client = setup();
    expect([await client.read('a'), await client.read('a')]).toEqual(['first', 'first']);
    expect(client.sent).toEqual(['client TRACKING ON REDIRECT 7 OPTIN', 'client CACHING YES', 'get a']);
  });

  it('drops an entry when the server invalidates its key', async () => {
    const client = setup();
    await client.read('a');
    client.value = 'second';
    client.subscriber.emit('messageBuffer', Buffer.from('__redis__:invalidate'), [Buffer.from('a')]);
    expect(await client.read('a')).toBe('second');
  });

  it('drops an entry as soon as the same client writes the key', async () => {
    const client = setup();
    await client.read('a');
    await client.sendCommand(new Command('set', ['a', 'second'], { replyEncoding: 'utf8' }));
    client.value = 'second';
    expect(await client.read('a')).toBe('second');
  });

  it('sends reads the predicate refuses to the server every time', async () => {
    const client = setup((_command, keys) => keys[0] === 'a');
    await client.read('b');
    await client.read('b');
    expect(reads(client)).toBe(2);
  });
});

describe('ReplyCache', () => {
  it('does not keep a reply invalidated while it was in flight', () => {
    const cache = new ReplyCache(10);
    const read = cache.begin(['a']);
    cache.invalidate(['a']);
    cache.complete(read, 'id', 'old');
    expect(cache.get('id')).toBeUndefined();
  });

  it('evicts the least recently used entry', () => {
    const cache = new ReplyCache(2);
    for (const id of ['1', '2']) cache.complete(cache.begin([id]), id, id);
    cache.get('1');
    cache.complete(cache.begin(['3']), '3', '3');
    expect([cache.get('1'), cache.get('2'), cache.get('3')]).toEqual([{ value: '1' }, undefined, { value: '3' }]);
  });
});

import { lookup } from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import tls from 'node:tls';
import type { Duplex } from 'node:stream';

type Connected = (error: Error | null, socket?: Duplex) => void;
type Reader = (size: number) => Promise<Buffer>;

const ADDRESS_LENGTHS: Readonly<Record<number, number>> = { 1: 4, 4: 16 };

function readerOf(socket: net.Socket): Reader {
  return (size) =>
    new Promise((resolve, reject) => {
      const stop = (): void => {
        socket.off('readable', attempt).off('error', fail).off('close', closed);
      };
      const fail = (error: Error): void => {
        stop();
        reject(error);
      };
      const closed = (): void => fail(new Error('the proxy closed the connection'));
      const attempt = (): void => {
        const chunk = size === 0 ? Buffer.alloc(0) : (socket.read(size) as Buffer | null);
        if (chunk === null) return;
        stop();
        if (chunk.length === size) resolve(chunk);
        else reject(new Error('the proxy reply is incomplete'));
      };
      socket.on('readable', attempt).once('error', fail).once('close', closed);
      attempt();
    });
}

function ipv6Bytes(address: string): number[] {
  const [head = '', tail] = new URL(`http://[${address}]`).hostname.slice(1, -1).split('::');
  const groups = (part: string): number[] => (part === '' ? [] : part.split(':').map((group) => Number.parseInt(group, 16)));
  const before = groups(head);
  const after = tail === undefined ? [] : groups(tail);
  const all = [...before, ...new Array<number>(8 - before.length - after.length).fill(0), ...after];
  return all.flatMap((group) => [group >> 8, group & 0xff]);
}

async function addressBytes(proxy: URL, host: string): Promise<number[]> {
  const target = net.isIP(host) === 0 && proxy.protocol === 'socks5:' ? (await lookup(host)).address : host;
  if (net.isIPv4(target)) return [1, ...target.split('.').map(Number)];
  if (net.isIPv6(target)) return [4, ...ipv6Bytes(target)];
  const name = Buffer.from(target);
  return [3, name.length, ...name];
}

async function authenticate(proxy: URL, socket: net.Socket, read: Reader): Promise<void> {
  const methods = proxy.username === '' ? [0] : [0, 2];
  socket.write(Buffer.from([5, methods.length, ...methods]));
  const [, method] = await read(2);
  if (method === 0) return;
  if (method !== 2 || proxy.username === '') throw new Error('the proxy refused the authentication methods');
  const user = Buffer.from(decodeURIComponent(proxy.username));
  const password = Buffer.from(decodeURIComponent(proxy.password));
  socket.write(Buffer.from([1, user.length, ...user, password.length, ...password]));
  const [, result] = await read(2);
  if (result !== 0) throw new Error('the proxy refused the user name or password');
}

async function handshake(proxy: URL, socket: net.Socket, host: string, port: number): Promise<void> {
  const read = readerOf(socket);
  await authenticate(proxy, socket, read);
  socket.write(Buffer.from([5, 1, 0, ...(await addressBytes(proxy, host)), port >> 8, port & 0xff]));
  const [, reply, , type = 0] = await read(4);
  if (reply !== 0) throw new Error(`the proxy answered ${String(reply)}`);
  const length = type === 3 ? (await read(1))[0] : ADDRESS_LENGTHS[type];
  if (length === undefined) throw new Error('the proxy reply is not valid');
  await read(length + 2);
}

function openThrough(proxy: URL, host: string, port: number, timeoutMs: number): Promise<net.Socket> {
  const socket = net.connect(proxy.port === '' ? 1080 : Number(proxy.port), proxy.hostname.replace(/^\[|\]$/g, ''));
  socket.setTimeout(timeoutMs, () => socket.destroy(new Error('the proxy did not answer in time')));
  return new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.once('connect', () => {
      handshake(proxy, socket, host, port).then(
        () => {
          socket.setTimeout(0);
          socket.off('error', reject);
          resolve(socket);
        },
        (error: unknown) => {
          socket.destroy();
          reject(error);
        },
      );
    });
  });
}

class SocksHttpAgent extends http.Agent {
  constructor(
    private readonly proxy: URL,
    private readonly timeoutMs: number,
  ) {
    super();
  }

  override createConnection(options: http.ClientRequestArgs, callback?: (error: Error | null, socket: Duplex) => void): undefined {
    const connected = callback as Connected;
    openThrough(this.proxy, String(options.host), Number(options.port), this.timeoutMs).then(
      (socket) => connected(null, socket),
      (error: unknown) => connected(error as Error),
    );
    return undefined;
  }
}

class SocksHttpsAgent extends https.Agent {
  constructor(
    private readonly proxy: URL,
    private readonly timeoutMs: number,
  ) {
    super();
  }

  override createConnection(options: http.ClientRequestArgs, callback?: (error: Error | null, socket: Duplex) => void): undefined {
    const connected = callback as Connected;
    openThrough(this.proxy, String(options.host), Number(options.port), this.timeoutMs).then(
      (socket) => connected(null, tls.connect({ ...(options as tls.ConnectionOptions), path: undefined, socket })),
      (error: unknown) => connected(error as Error),
    );
    return undefined;
  }
}

export function socksAgent(proxy: URL, secure: boolean, timeoutMs: number): http.Agent {
  return secure ? new SocksHttpsAgent(proxy, timeoutMs) : new SocksHttpAgent(proxy, timeoutMs);
}

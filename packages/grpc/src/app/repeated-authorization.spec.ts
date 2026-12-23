import { connect } from 'node:net';
import { promisify } from 'node:util';
import { Server, ServerCredentials } from '@grpc/grpc-js';
import type { Metadata, sendUnaryData, ServerUnaryCall } from '@grpc/grpc-js';
import { afterEach, describe, expect, it } from 'vitest';
import { keepRepeatedAuthorization } from './repeated-authorization.js';

const PATH = '/test.Echo/Unary';
const bytes = (value: Buffer): Buffer => value;

function frame(type: number, flags: number, stream: number, payload: Buffer): Buffer {
  const head = Buffer.alloc(9);
  head.writeUIntBE(payload.length, 0, 3);
  head.writeUInt8(type, 3);
  head.writeUInt8(flags, 4);
  head.writeUInt32BE(stream, 5);
  return Buffer.concat([head, payload]);
}

function literal(name: string, value: string): Buffer {
  return Buffer.concat([Buffer.from([0, name.length]), Buffer.from(name), Buffer.from([value.length]), Buffer.from(value)]);
}

function request(authorization: readonly string[]): Buffer {
  const headers: [string, string][] = [
    [':method', 'POST'],
    [':scheme', 'http'],
    [':path', PATH],
    [':authority', 'localhost'],
    ['content-type', 'application/grpc'],
    ['te', 'trailers'],
    ...authorization.map((value): [string, string] => ['authorization', value]),
  ];
  return Buffer.concat([
    Buffer.from('PRI * HTTP/2.0\r\n\r\nSM\r\n\r\n'),
    frame(4, 0, 0, Buffer.alloc(0)),
    frame(1, 4, 1, Buffer.concat(headers.map(([name, value]) => literal(name, value)))),
    frame(0, 1, 1, Buffer.alloc(5)),
  ]);
}

describe('keepRepeatedAuthorization', () => {
  let server: Server;

  afterEach(() => server?.forceShutdown());

  async function received(authorization: readonly string[]): Promise<unknown[]> {
    server = new Server();
    let seen: (metadata: Metadata) => void;
    const metadata = new Promise<Metadata>((resolve) => (seen = resolve));
    server.addService(
      {
        unary: {
          path: PATH,
          requestStream: false,
          responseStream: false,
          requestSerialize: bytes,
          requestDeserialize: bytes,
          responseSerialize: bytes,
          responseDeserialize: bytes,
        },
      },
      {
        unary: (call: ServerUnaryCall<Buffer, Buffer>, callback: sendUnaryData<Buffer>) => {
          seen(call.metadata);
          callback(null, Buffer.alloc(0));
        },
      },
    );
    const port = await promisify(server.bindAsync.bind(server))('127.0.0.1:0', ServerCredentials.createInsecure());
    keepRepeatedAuthorization(server);
    const socket = connect(port, '127.0.0.1', () => socket.write(request(authorization)));
    const values = (await metadata).get('authorization');
    socket.destroy();
    return values;
  }

  it('shows every value of a repeated authorization header to the handler', async () => {
    await expect(received(['Bearer a', 'Bearer b'])).resolves.toEqual(['Bearer a', 'Bearer b']);
  });

  it('leaves a single authorization header as it arrived', async () => {
    await expect(received(['Bearer a'])).resolves.toEqual(['Bearer a']);
  });

  it('refuses a server whose listeners cannot be reached', () => {
    expect(() => keepRepeatedAuthorization({})).toThrow();
  });
});

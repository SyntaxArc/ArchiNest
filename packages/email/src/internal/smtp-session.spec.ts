import { createServer } from 'node:net';
import type { AddressInfo, Server, Socket } from 'node:net';
import { BaseConfig } from '@archinest/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { freePort } from '../../../../test-support/free-port.js';
import { SmtpSession } from './smtp-session.js';

function reply(socket: Socket): void {
  socket.write('220 mail\r\n');
  socket.on('data', (chunk) => {
    if (chunk.toString().startsWith('QUIT')) socket.end('221 bye\r\n');
    else socket.write('250 ok\r\n');
  });
}

describe('SMTP source port', () => {
  const ports: number[] = [];
  let server: Server;

  beforeAll(async () => {
    server = createServer((socket) => {
      ports.push(socket.remotePort ?? 0);
      reply(socket);
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  });
  afterAll(() => {
    server.close();
  });

  it('connects from EMAIL__SOURCE_PORT', async () => {
    const source = await freePort();
    const config = BaseConfig.load({
      env: {
        EMAIL__SMTP_SERVER: '127.0.0.1',
        EMAIL__SMTP_PORT: String((server.address() as AddressInfo).port),
        EMAIL__TLS__MODE: 'none',
        EMAIL__SOURCE_PORT: String(source),
      },
    }).EMAIL;
    const session = await SmtpSession.open(config);
    await session.quit();

    expect(ports).toStrictEqual([source]);
  });
});

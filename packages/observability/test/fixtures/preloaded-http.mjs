import http, { get } from 'node:http';
import { createServer } from 'node:net';
import { httpExchange } from '@archinest/core';

if (process.env.START_WITHOUT_REGISTER) {
  const { loadObservabilityConfig, startObservability } = await import('@archinest/observability');
  startObservability(loadObservabilityConfig(process.env).OTEL);
} else {
  await import('@archinest/observability/register');
}

const seen = [];
const server = createServer((socket) => {
  socket.once('data', (data) => {
    seen.push(/\r\ntraceparent:/i.test(String(data)));
    socket.end('HTTP/1.1 200 OK\r\nconnection: close\r\ncontent-length: 2\r\n\r\n{}');
  });
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const url = `http://127.0.0.1:${server.address().port}/`;
const drain = (send) => new Promise((resolve, reject) => send((response) => response.resume().on('end', resolve)).on('error', reject));

await drain((done) => http.get(url, done));
await drain((done) => get(url, done));
await httpExchange(url, { method: 'GET', timeoutMs: 5000 });
server.close();
console.log(JSON.stringify(seen));
process.exit(0);

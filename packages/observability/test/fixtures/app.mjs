import '@archinest/observability/register';

const { createServer, get } = await import('node:http');
const { shutdownObservability } = await import('@archinest/observability');

function request(url) {
  return new Promise((resolve, reject) => {
    get(url, (response) => {
      response.resume();
      response.on('end', resolve);
    }).on('error', reject);
  });
}

const server = createServer((_request, response) => {
  response.end('ok');
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
await request(`http://127.0.0.1:${port}/orders`);
await request(`http://127.0.0.1:${port}/health/ready`);
await new Promise((resolve) => server.close(resolve));
await shutdownObservability();
console.log('done');
